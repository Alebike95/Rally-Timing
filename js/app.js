(() => {
const $ = id => document.getElementById(id);
let db=null,watch=null,wake=null,eventData=null,participant=null,stageData=null,channel=null,publicChannel=null,publicEventId=null;
let previousFix=null,crossingBusy=false,startedAt=null,currentLapNumber=0,displayTimer=null,allRows=[],gpsLocked=false,unlockTimer=null,unlockJustCompleted=false,lastPositionSentAt=0,positionSendBusy=false;

function msg(t,error=false){$('message').textContent=t;$('message').classList.toggle('error',error)}
async function fingerprint(value){const bytes=new TextEncoder().encode(value);const digest=await crypto.subtle.digest('SHA-256',bytes);return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')}
function showPage(name){
  $('page-registration').classList.toggle('hidden',name!=='registration');
  $('page-classification').classList.toggle('hidden',name!=='classification');
  $('nav-registration').classList.toggle('active',name==='registration');
  $('nav-classification').classList.toggle('active',name==='classification');
}
function init(){
 const c=window.RALLY_CONFIG||{};
 if(!window.supabase||!c.SUPABASE_URL||!c.SUPABASE_PUBLISHABLE_KEY||c.SUPABASE_URL.includes('TUO-PROGETTO')){
  $('join-btn').disabled=true;msg('Configurazione Supabase da completare.',true);return;
 }
 db=window.supabase.createClient(c.SUPABASE_URL,c.SUPABASE_PUBLISHABLE_KEY);
 $('connection').textContent='Servizio pronto';
 $('join-btn').addEventListener('click',join);
 $('gps-btn').addEventListener('click',startGps);
 $('stop-btn').addEventListener('pointerdown',beginUnlock);$('stop-btn').addEventListener('pointerup',cancelUnlock);$('stop-btn').addEventListener('pointerleave',cancelUnlock);$('stop-btn').addEventListener('pointercancel',cancelUnlock);$('stop-btn').addEventListener('click',()=>{if(unlockJustCompleted){unlockJustCompleted=false;return}if(!gpsLocked)stopGps()});
 $('nav-registration').addEventListener('click',()=>showPage('registration'));
 $('nav-classification').addEventListener('click',()=>{showPage('classification');loadPublicEvents();});
 $('public-event-select').addEventListener('change',()=>selectPublicEvent($('public-event-select').value));
 $('car-filter').addEventListener('change',renderLeaderboard);
 $('lap-filter').addEventListener('change',renderLeaderboard);
 $('all-times').addEventListener('change',renderLeaderboard);
}
async function join(){
 const code=$('event-code').value.trim().toUpperCase(),inviteCode=$('invite-code').value.trim().toUpperCase();
 if(!code||!inviteCode)return msg('Inserisci il codice evento e il codice individuale.',true);
 $('join-btn').disabled=true;msg('Ricerca evento e configurazione della prova…');
 try{
  const {data:e,error:ee}=await db.from('events').select('id,name,code,status').eq('code',code).eq('status','active').maybeSingle();if(ee)throw ee;if(!e)throw Error('Evento non trovato o non attivato.');
  const {data:s,error:se}=await db.from('stages').select('id,event_id,name,start_lat,start_lng,start_lat2,start_lng2,finish_lat,finish_lng,finish_lat2,finish_lng2,line_half_width_m,active').eq('event_id',e.id).eq('active',true).maybeSingle();if(se)throw se;if(!s)throw Error('La fase GPS non è attiva.');
  const inviteFingerprint=await fingerprint(inviteCode);
  let p=null;const savedRaw=localStorage.getItem('rallyTimingSession');
  if(savedRaw){try{const saved=JSON.parse(savedRaw);if(saved.eventId===e.id&&saved.inviteFingerprint===inviteFingerprint&&saved.participant?.access_token)p=saved.participant;}catch(_){localStorage.removeItem('rallyTimingSession')}}
  if(!p){const {data,error}=await db.rpc('redeem_event_invite',{p_event_code:code,p_invite_code:inviteCode});if(error)throw error;p=Array.isArray(data)?data[0]:data;if(!p?.id||!p?.access_token||!p?.car_number)throw Error('Invito non valido o già utilizzato. Contatta l’organizzatore.');localStorage.setItem('rallyTimingSession',JSON.stringify({eventId:e.id,inviteFingerprint,participant:p}));}
  const car=p.car_number;
  eventData=e;stageData=s;participant=p;
  $('registration').classList.add('hidden');$('run-panel').classList.remove('hidden');
  $('run-car').textContent=car;$('run-event').textContent=e.name;$('leaderboard-caption').textContent='Classifica · '+e.name;
  $('classification-controls').classList.remove('hidden');
  await leaderboard();
  const activeKey='rallyTimingActiveLap';
  try{const a=JSON.parse(localStorage.getItem(activeKey)||'null');if(a&&a.participantId===p.id){startedAt=a.startedAt;currentLapNumber=a.lapNumber;startDisplayTimer();$('lap-status').textContent='Giro '+currentLapNumber+' in corso';$('run-status').textContent='Giro in corso · attendi la linea di arrivo';}}catch(_){}
  if(channel)await db.removeChannel(channel);
  channel=db.channel('laps-'+e.id).on('postgres_changes',{event:'*',schema:'public',table:'timing_laps'},leaderboard).subscribe();
 }catch(e){msg(e.message||'Errore di accesso.',true);$('join-btn').disabled=false}
}
async function loadPublicEvents(){
 if(!db)return;
 const select=$('public-event-select');
 select.disabled=true;
 const {data,error}=await db.from('events').select('id,name,code').eq('status','active').order('created_at',{ascending:false});
 select.replaceChildren();
 if(error){select.add(new Option('Errore nel caricamento eventi',''));$('leaderboard-caption').textContent='Impossibile caricare gli eventi.';select.disabled=false;return}
 if(!data?.length){select.add(new Option('Nessun evento attivo',''));$('leaderboard-caption').textContent='Al momento non ci sono eventi attivi.';select.disabled=false;$('leaderboard').textContent='Nessuna classifica disponibile.';return}
 select.add(new Option('Seleziona un evento',''));
 data.forEach(e=>select.add(new Option(e.name+' ('+e.code+')',e.id)));
 const preferred=(eventData?.id&&data.some(e=>e.id===eventData.id))?eventData.id:(publicEventId&&data.some(e=>e.id===publicEventId)?publicEventId:data[0].id);
 select.value=preferred;
 select.disabled=false;
 await selectPublicEvent(preferred);
}
async function selectPublicEvent(eventId){
 if(!eventId)return;
 publicEventId=eventId;
 const option=$('public-event-select').selectedOptions[0];
 $('leaderboard-caption').textContent='Classifica pubblica · '+(option?.textContent||'evento selezionato');
 $('classification-controls').classList.remove('hidden');
 await leaderboard(eventId);
 if(publicChannel)await db.removeChannel(publicChannel);
 publicChannel=db.channel('public-laps-'+eventId).on('postgres_changes',{event:'*',schema:'public',table:'timing_laps',filter:'event_id=eq.'+eventId},()=>leaderboard(eventId)).subscribe();
}
async function leaderboard(eventId=eventData?.id){
 if(!eventId)return;
 const {data,error}=await db.from('leaderboard').select('car_number,crew_name,lap_number,elapsed_ms,status,start_at,finish_at').eq('event_id',eventId).order('elapsed_ms',{ascending:true,nullsFirst:false});
 if(error){console.warn(error);return}
 allRows=data||[];
 const cars=[...new Set(allRows.map(r=>r.car_number))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
 const selected=$('car-filter').value;$('car-filter').replaceChildren(new Option('Tutte le vetture',''));
 cars.forEach(c=>$('car-filter').add(new Option('Vettura '+c,c)));$('car-filter').value=cars.includes(selected)?selected:'';
 const laps=[...new Set(allRows.map(r=>String(r.lap_number)))].sort((a,b)=>Number(a)-Number(b));
 const selectedLap=$('lap-filter').value;$('lap-filter').replaceChildren(new Option('Tutti i giri',''));
 laps.forEach(n=>$('lap-filter').add(new Option('Giro '+n,n)));$('lap-filter').value=laps.includes(selectedLap)?selectedLap:'';
 renderLeaderboard();
}
function renderLeaderboard(){
 const car=$('car-filter').value,lap=$('lap-filter').value,showAll=$('all-times').checked;
 let rows=allRows.filter(r=>r.status==='finished'&&r.elapsed_ms!=null);
 if(car)rows=rows.filter(r=>r.car_number===car);
 if(lap)rows=rows.filter(r=>String(r.lap_number)===lap);
 rows.sort((a,b)=>a.elapsed_ms-b.elapsed_ms);
 if(!showAll){const best=new Set();rows=rows.filter(r=>{if(best.has(r.car_number))return false;best.add(r.car_number);return true;});}
 const root=$('leaderboard');root.replaceChildren();
 if(!rows.length){root.textContent='Nessun tempo disponibile per i filtri selezionati.';return}
 const table=document.createElement('table'),head=document.createElement('tr');
 ['Pos.','Vettura','Equipaggio','Giro','Tempo'].forEach(x=>{const th=document.createElement('th');th.textContent=x;head.append(th)});table.append(head);
 rows.forEach((r,i)=>{const tr=document.createElement('tr');[i+1,r.car_number,r.crew_name||'—',r.lap_number,fmt(r.elapsed_ms)].forEach(x=>{const td=document.createElement('td');td.textContent=x;tr.append(td)});table.append(tr)});
 root.append(table);
}
function fmt(ms){return String(Math.floor(ms/60000)).padStart(2,'0')+':'+String(Math.floor(ms%60000/1000)).padStart(2,'0')+'.'+Math.floor(ms%1000/100)}
function toLocalMeters(lat,lng,olat,olng){const rad=Math.PI/180;return{x:(lng-olng)*111320*Math.cos(olat*rad),y:(lat-olat)*110540}}
function detectCrossing(a,b,line){
 const olat=(line.lat1+line.lat2)/2,olng=(line.lng1+line.lng2)/2,p1=toLocalMeters(a.lat,a.lng,olat,olng),p2=toLocalMeters(b.lat,b.lng,olat,olng),l1=toLocalMeters(line.lat1,line.lng1,olat,olng),l2=toLocalMeters(line.lat2,line.lng2,olat,olng),vx=l2.x-l1.x,vy=l2.y-l1.y,len2=vx*vx+vy*vy;
 if(len2<1)return null;const s1=vx*(p1.y-l1.y)-vy*(p1.x-l1.x),s2=vx*(p2.y-l1.y)-vy*(p2.x-l1.x);if(s1===0||s2===0||s1*s2>=0)return null;
 const f=s1/(s1-s2);if(f<0||f>1)return null;const ix=p1.x+(p2.x-p1.x)*f,iy=p1.y+(p2.y-p1.y)*f,along=((ix-l1.x)*vx+(iy-l1.y)*vy)/len2,margin=Math.max(0,Math.min(.15,(line.width||15)/Math.sqrt(len2)));
 if(along < -margin||along>1+margin)return null;return new Date(a.timestamp+(b.timestamp-a.timestamp)*f).toISOString();
}
function fixToSample(pos){return{lat:pos.coords.latitude,lng:pos.coords.longitude,accuracy:pos.coords.accuracy,heading:pos.coords.heading,speed:pos.coords.speed,timestamp:pos.timestamp}}
async function sendTrackingPosition(sample){
 if(!participant?.id||!participant?.access_token||positionSendBusy)return;
 const now=Date.now();if(now-lastPositionSentAt<5000)return;
 lastPositionSentAt=now;positionSendBusy=true;
 try{
  const {error}=await db.rpc('update_vehicle_position',{
   p_participant_id:participant.id,p_access_token:participant.access_token,
   p_latitude:sample.lat,p_longitude:sample.lng,
   p_accuracy:Math.min(10000,Math.max(0,sample.accuracy||0)),
   p_heading:Number.isFinite(sample.heading)?sample.heading:null,
   p_speed:Number.isFinite(sample.speed)?sample.speed:null,
   p_recorded_at:new Date(sample.timestamp).toISOString()
  });
  if(error)console.warn('Invio posizione tracking non riuscito:',error.message);
 }catch(e){console.warn('Tracking non disponibile:',e)}
 finally{positionSendBusy=false}
}
function lineFromStage(prefix){return{lat1:stageData[prefix+'_lat'],lng1:stageData[prefix+'_lng'],lat2:stageData[prefix+'_lat2'],lng2:stageData[prefix+'_lng2'],width:stageData.line_half_width_m}}
async function submitCrossing(kind,isoTime){
 if(crossingBusy||!participant||!stageData)return;crossingBusy=true;
 try{
  const {data,error}=await db.rpc('record_rally_crossing',{p_participant_id:participant.id,p_access_token:participant.access_token,p_stage_id:stageData.id,p_crossing:kind,p_crossed_at:isoTime});if(error)throw error;
  const result=Array.isArray(data)?data[0]:data;
  if(kind==='start'){
   startedAt=Date.parse(isoTime);currentLapNumber=result?.lap_number||currentLapNumber+1;
   localStorage.setItem('rallyTimingActiveLap',JSON.stringify({participantId:participant.id,startedAt,lapNumber:currentLapNumber}));
   $('run-status').textContent='PARTENZA RILEVATA · giro '+currentLapNumber;
   $('lap-status').textContent='Giro '+currentLapNumber+' in corso';startDisplayTimer();
  }else{
   if(displayTimer)clearInterval(displayTimer);displayTimer=null;
   $('timer').textContent=fmt(Date.parse(isoTime)-startedAt);
   $('run-status').textContent='GIRO '+currentLapNumber+' COMPLETATO · tempo trasmesso';
   $('lap-status').textContent='In attesa della partenza del giro '+(currentLapNumber+1);
   startedAt=null;localStorage.removeItem('rallyTimingActiveLap');
  }
  await leaderboard(eventData?.id);
 }catch(e){$('run-status').textContent='Errore invio passaggio: '+(e.message||'riprova');console.error(e)}
 finally{crossingBusy=false}
}
function startDisplayTimer(){if(displayTimer)clearInterval(displayTimer);displayTimer=setInterval(()=>{if(startedAt!==null)$('timer').textContent=fmt(Date.now()-startedAt)},100)}
async function startGps(){
 if(!navigator.geolocation){gpsError('Geolocalizzazione non supportata.');return}
 $('gps-btn').disabled=true;$('gps-status').textContent='Ricerca segnale GPS';
 try{if('wakeLock'in navigator)wake=await navigator.wakeLock.request('screen')}catch(_){}
 watch=navigator.geolocation.watchPosition(pos=>{
  const sample=fixToSample(pos),accuracy=Math.round(sample.accuracy);sendTrackingPosition(sample);
  $('gps-dot').classList.toggle('good',accuracy<=30);$('gps-status').textContent=accuracy<=15?'GPS disponibile':'GPS con precisione limitata';
  $('gps-detail').textContent='Precisione dichiarata ±'+accuracy+' m · '+new Date(sample.timestamp).toLocaleTimeString();
  if(accuracy>30){previousFix=null;$('run-status').textContent='Segnale GPS troppo impreciso per rilevare il passaggio';return}
  if($('run-status').textContent==='Segnale GPS troppo impreciso per rilevare il passaggio'){$('run-status').textContent=startedAt===null?'GPS attivo · in attesa della linea di partenza':'GPS attivo · giro '+currentLapNumber+' in corso'}
  if(previousFix&&!crossingBusy){
   const kind=startedAt===null?'start':'finish',crossing=detectCrossing(previousFix,sample,lineFromStage(kind));
   if(crossing)submitCrossing(kind,crossing);
  }
  previousFix=sample;
 },err=>gpsError(err.message),{enableHighAccuracy:true,maximumAge:0,timeout:15000});
 gpsLocked=true;$('gps-lock').classList.remove('hidden');$('stop-btn').disabled=false;$('stop-btn').textContent='Tieni premuto 2 secondi per sbloccare';$('stop-btn').classList.remove('unlocked');$('lock-hint').textContent='Comandi protetti durante la prova';$('gps-btn').classList.add('hidden');$('run-status').textContent=startedAt===null?'GPS attivo · in attesa della linea di partenza':'GPS attivo · giro '+currentLapNumber+' in corso';
}
function gpsError(t){gpsLocked=false;$('gps-lock').classList.add('hidden');$('gps-btn').classList.remove('hidden');$('gps-dot').classList.remove('good');$('gps-status').textContent='GPS non disponibile';$('gps-detail').textContent=t;$('gps-btn').disabled=false}
function beginUnlock(e){if(!gpsLocked)return;e.preventDefault();unlockTimer=setTimeout(()=>{gpsLocked=false;unlockJustCompleted=true;$('stop-btn').textContent='Ferma GPS';$('stop-btn').classList.add('unlocked');$('lock-hint').textContent='Controlli sbloccati · premi Ferma GPS';},2000)}
function cancelUnlock(){if(unlockTimer){clearTimeout(unlockTimer);unlockTimer=null}}
async function stopGps(){
 if(gpsLocked)return;
 if(watch!==null)navigator.geolocation.clearWatch(watch);watch=null;previousFix=null;
 if(wake){try{await wake.release()}catch(_){}wake=null}
 $('gps-btn').disabled=false;$('gps-btn').classList.remove('hidden');$('gps-lock').classList.add('hidden');$('stop-btn').disabled=true;$('gps-status').textContent='GPS fermato';
 $('run-status').textContent=startedAt===null?'GPS fermato · in attesa del prossimo giro':'GPS fermato · giro '+currentLapNumber+' non completato';
}
document.addEventListener('DOMContentLoaded',init);
})();