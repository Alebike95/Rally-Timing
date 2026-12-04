(() => {
const $ = id => document.getElementById(id);
let db = null, watch = null, wake = null, eventData = null, participant = null, stageData = null, channel = null;
let previousFix = null, crossingBusy = false, startedAt = null, finished = false, displayTimer = null;

function msg(t, error = false) {
  $('message').textContent = t;
  $('message').classList.toggle('error', error);
}
function init() {
  const c = window.RALLY_CONFIG || {};
  if (!window.supabase || !c.SUPABASE_URL || !c.SUPABASE_PUBLISHABLE_KEY || c.SUPABASE_URL.includes('TUO-PROGETTO')) {
    $('join-btn').disabled = true;
    msg('Configurazione Supabase da completare.', true);
    return;
  }
  db = window.supabase.createClient(c.SUPABASE_URL, c.SUPABASE_PUBLISHABLE_KEY);
  $('connection').textContent = 'Servizio pronto';
  $('join-btn').addEventListener('click', join);
  $('gps-btn').addEventListener('click', startGps);
  $('stop-btn').addEventListener('click', stopGps);
}

async function join() {
  const code = $('event-code').value.trim().toUpperCase();
  const car = $('car-number').value.trim();
  const crew = $('crew-name').value.trim();
  if (!code || !car) return msg('Inserisci codice evento e numero vettura.', true);
  $('join-btn').disabled = true;
  msg('Ricerca evento e configurazione della prova…');
  try {
    const { data: e, error: ee } = await db.from('events')
      .select('id,name,code,status').eq('code', code).eq('status', 'active').maybeSingle();
    if (ee) throw ee;
    if (!e) throw Error('Evento non trovato o non ancora attivato dall’organizzazione.');

    const { data: s, error: se } = await db.from('stages')
      .select('id,event_id,name,start_lat,start_lng,start_lat2,start_lng2,finish_lat,finish_lng,finish_lat2,finish_lng2,line_half_width_m,active')
      .eq('event_id', e.id).eq('active', true).maybeSingle();
    if (se) throw se;
    if (!s) throw Error('La fase GPS non è ancora stata attivata dall’organizzazione.');

    let p = null;
    const savedRaw = localStorage.getItem('rallyTimingSession');
    if (savedRaw) {
      try {
        const saved = JSON.parse(savedRaw);
        if (saved.eventId === e.id && saved.carNumber === car && saved.participant && saved.participant.access_token) {
          p = saved.participant;
        }
      } catch (_) { localStorage.removeItem('rallyTimingSession'); }
    }
    if (!p) {
      const { data, error: pe } = await db.rpc('join_rally_event', {
        p_event_id: e.id, p_car_number: car, p_crew_name: crew || null
      });
      if (pe) throw pe;
      p = data;
      if (!p || !p.id || !p.access_token) throw Error('Registrazione incompleta: token equipaggio non ricevuto.');
      localStorage.setItem('rallyTimingSession', JSON.stringify({
        eventId: e.id, carNumber: car, participant: p
      }));
    }

    eventData = e; stageData = s; participant = p;
    $('registration').classList.add('hidden');
    $('run-panel').classList.remove('hidden');
    $('run-car').textContent = car;
    $('run-event').textContent = e.name;
    $('leaderboard-caption').textContent = 'Classifica: ' + e.name;
    $('run-status').textContent = 'Pronto · attendi il passaggio sulla linea di partenza';
    await leaderboard();
    channel = db.channel('results-' + e.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'timing_results' }, leaderboard)
      .subscribe();
  } catch (e) {
    msg(e.message || 'Errore di accesso.', true);
    $('join-btn').disabled = false;
  }
}

async function leaderboard() {
  if (!eventData) return;
  const { data, error } = await db.from('leaderboard')
    .select('car_number,crew_name,elapsed_ms,status')
    .eq('event_id', eventData.id)
    .order('elapsed_ms', { ascending: true, nullsFirst: false });
  if (error) { console.warn(error); return; }
  const root = $('leaderboard');
  root.replaceChildren();
  if (!data || !data.length) { root.textContent = 'In attesa dei primi risultati.'; return; }
  const table = document.createElement('table');
  const head = document.createElement('tr');
  ['#', 'Vettura', 'Equipaggio', 'Tempo'].forEach(x => {
    const th = document.createElement('th'); th.textContent = x; head.append(th);
  });
  table.append(head);
  data.forEach((r, i) => {
    const tr = document.createElement('tr');
    [i + 1, r.car_number, r.crew_name || '—', r.elapsed_ms == null ? '—' : fmt(r.elapsed_ms)]
      .forEach(x => { const td = document.createElement('td'); td.textContent = x; tr.append(td); });
    table.append(tr);
  });
  root.append(table);
}

function fmt(ms) {
  return String(Math.floor(ms / 60000)).padStart(2, '0') + ':' +
    String(Math.floor(ms % 60000 / 1000)).padStart(2, '0') + '.' +
    Math.floor(ms % 1000 / 100);
}

function toLocalMeters(lat, lng, originLat, originLng) {
  const rad = Math.PI / 180;
  return {
    x: (lng - originLng) * 111320 * Math.cos(originLat * rad),
    y: (lat - originLat) * 110540
  };
}

function detectCrossing(a, b, line) {
  const originLat = (line.lat1 + line.lat2) / 2;
  const originLng = (line.lng1 + line.lng2) / 2;
  const p1 = toLocalMeters(a.lat, a.lng, originLat, originLng);
  const p2 = toLocalMeters(b.lat, b.lng, originLat, originLng);
  const l1 = toLocalMeters(line.lat1, line.lng1, originLat, originLng);
  const l2 = toLocalMeters(line.lat2, line.lng2, originLat, originLng);
  const vx = l2.x - l1.x, vy = l2.y - l1.y;
  const len2 = vx * vx + vy * vy;
  if (len2 < 1) return null;
  const side1 = vx * (p1.y - l1.y) - vy * (p1.x - l1.x);
  const side2 = vx * (p2.y - l1.y) - vy * (p2.x - l1.x);
  if (side1 === 0 || side2 === 0 || side1 * side2 >= 0) return null;
  const f = side1 / (side1 - side2);
  if (f < 0 || f > 1) return null;
  const ix = p1.x + (p2.x - p1.x) * f;
  const iy = p1.y + (p2.y - p1.y) * f;
  const along = ((ix - l1.x) * vx + (iy - l1.y) * vy) / len2;
  const margin = Math.max(0, Math.min(0.15, (line.width || 15) / Math.sqrt(len2)));
  if (along < -margin || along > 1 + margin) return null;
  const t = a.timestamp + (b.timestamp - a.timestamp) * f;
  return new Date(t).toISOString();
}

function fixToSample(pos) {
  return {
    lat: pos.coords.latitude,
    lng: pos.coords.longitude,
    accuracy: pos.coords.accuracy,
    timestamp: pos.timestamp
  };
}

function lineFromStage(prefix) {
  return {
    lat1: stageData[prefix + '_lat'],
    lng1: stageData[prefix + '_lng'],
    lat2: stageData[prefix + '_lat2'],
    lng2: stageData[prefix + '_lng2'],
    width: stageData.line_half_width_m
  };
}

async function submitCrossing(kind, isoTime) {
  if (crossingBusy || !participant || !stageData) return;
  crossingBusy = true;
  try {
    const { error } = await db.rpc('record_rally_crossing', {
      p_participant_id: participant.id,
      p_access_token: participant.access_token,
      p_stage_id: stageData.id,
      p_crossing: kind,
      p_crossed_at: isoTime
    });
    if (error) throw error;
    if (kind === 'start') {
      startedAt = Date.parse(isoTime);
      $('run-status').textContent = 'PARTENZA RILEVATA · cronometro avviato';
      startDisplayTimer();
    } else {
      finished = true;
      if (displayTimer) clearInterval(displayTimer);
      $('timer').textContent = fmt(Date.parse(isoTime) - startedAt);
      $('run-status').textContent = 'ARRIVO RILEVATO · tempo trasmesso';
    }
    await leaderboard();
  } catch (e) {
    $('run-status').textContent = 'Errore invio passaggio: ' + (e.message || 'riprova');
    console.error(e);
  } finally {
    crossingBusy = false;
  }
}

function startDisplayTimer() {
  if (displayTimer) clearInterval(displayTimer);
  displayTimer = setInterval(() => {
    if (startedAt !== null && !finished) $('timer').textContent = fmt(Date.now() - startedAt);
  }, 100);
}

async function startGps() {
  if (!navigator.geolocation) { gpsError('Geolocalizzazione non supportata.'); return; }
  $('gps-btn').disabled = true;
  $('gps-status').textContent = 'Ricerca segnale GPS';
  try { if ('wakeLock' in navigator) wake = await navigator.wakeLock.request('screen'); } catch (_) {}
  watch = navigator.geolocation.watchPosition(pos => {
    const sample = fixToSample(pos);
    const accuracy = Math.round(sample.accuracy);
    $('gps-dot').classList.toggle('good', accuracy <= 30);
    $('gps-status').textContent = accuracy <= 15 ? 'GPS disponibile' : 'GPS con precisione limitata';
    $('gps-detail').textContent = 'Precisione dichiarata ±' + accuracy + ' m · ' + new Date(sample.timestamp).toLocaleTimeString();

    if (accuracy > 30) { previousFix = null; $('run-status').textContent = 'Segnale GPS troppo impreciso per rilevare il passaggio'; return; }
    if (previousFix && !crossingBusy && !finished) {
      if (startedAt === null) {
        const crossing = detectCrossing(previousFix, sample, lineFromStage('start'));
        if (crossing) submitCrossing('start', crossing);
      } else {
        const crossing = detectCrossing(previousFix, sample, lineFromStage('finish'));
        if (crossing) submitCrossing('finish', crossing);
      }
    }
    previousFix = sample;
  }, err => gpsError(err.message), { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
  $('stop-btn').disabled = false;
  $('run-status').textContent = 'GPS attivo · in attesa della linea di partenza';
}

function gpsError(t) {
  $('gps-dot').classList.remove('good');
  $('gps-status').textContent = 'GPS non disponibile';
  $('gps-detail').textContent = t;
  $('gps-btn').disabled = false;
}
async function stopGps() {
  if (watch !== null) navigator.geolocation.clearWatch(watch);
  watch = null; previousFix = null;
  if (wake) { try { await wake.release(); } catch (_) {} wake = null; }
  $('gps-btn').disabled = false;
  $('stop-btn').disabled = true;
  $('gps-status').textContent = 'GPS fermato';
  if (!finished) $('run-status').textContent = startedAt === null ? 'GPS fermato · partenza non rilevata' : 'GPS fermato · prova non completata';
}
document.addEventListener('DOMContentLoaded', init);
})();