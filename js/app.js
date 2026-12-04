(() => {
const $=id=>document.getElementById(id);let db=null,watch=null,wake=null,eventData=null,participant=null,channel=null;
function msg(t,error=false){$('message').textContent=t;$('message').classList.toggle('error',error)}
function init(){
 const c=window.RALLY_CONFIG||{};
 if(!window.supabase||!c.SUPABASE_URL||!c.SUPABASE_PUBLISHABLE_KEY||c.SUPABASE_URL.includes('TUO-PROGETTO')){
  $('join-btn').disabled=true;msg('Configurazione Supabase da completare: prima prepariamo il database.',true);return;
 }
 db=window.supabase.createClient(c.SUPABASE_URL,c.SUPABASE_PUBLISHABLE_KEY);$('connection').textContent='Servizio pronto';
 $('join-btn').addEventListener('click',join);$('gps-btn').addEventListener('click',startGps);$('stop-btn').addEventListener('click',stopGps);
}
async function join(){
 const code=$('event-code').value.trim().toUpperCase(),car=$('car-number').value.trim(),crew=$('crew-name').value.trim();
 if(!code||!car)return msg('Inserisci codice evento e numero vettura.',true);
 $('join-btn').disabled=true;msg('Ricerca evento…');
 try{
  const {data:e,error}=await db.from('events').select('id,name,code,status').eq('code',code).eq('status','active').maybeSingle();if(error)throw error;if(!e)throw Error('Evento non trovato o non attivo.');
  const {data:p,error:pe}=await db.rpc('join_rally_event',{p_event_id:e.id,p_car_number:car,p_crew_name:crew||null});if(pe)throw pe;
  eventData=e;participant=p;$('registration').classList.add('hidden');$('run-panel').classList.remove('hidden');$('run-car').textContent=car;$('run-event').textContent=e.name;$('leaderboard-caption').textContent='Classifica: '+e.name;
  await leaderboard();channel=db.channel('results-'+e.id).on('postgres_changes',{event:'*',schema:'public',table:'timing_results'},leaderboard).subscribe();
 }catch(e){msg(e.message||'Errore di accesso.',true);$('join-btn').disabled=false}
}
async function leaderboard(){
 if(!eventData)return;const {data,error}=await db.from('leaderboard').select('car_number,crew_name,elapsed_ms,status').eq('event_id',eventData.id).order('elapsed_ms',{ascending:true,nullsFirst:false});if(error){console.warn(error);return}
 const root=$('leaderboard');root.replaceChildren();if(!data?.length){root.textContent='In attesa dei primi risultati.';return}
 const table=document.createElement('table'),head=document.createElement('tr');['#','Vettura','Equipaggio','Tempo'].forEach(x=>{const th=document.createElement('th');th.textContent=x;head.append(th)});table.append(head);
 data.forEach((r,i)=>{const tr=document.createElement('tr');[i+1,r.car_number,r.crew_name||'—',r.elapsed_ms==null?'—':fmt(r.elapsed_ms)].forEach(x=>{const td=document.createElement('td');td.textContent=x;tr.append(td)});table.append(tr)});root.append(table)
}
function fmt(ms){return String(Math.floor(ms/60000)).padStart(2,'0')+':'+String(Math.floor(ms%60000/1000)).padStart(2,'0')+'.'+Math.floor(ms%1000/100)}
async function startGps(){
 if(!navigator.geolocation){gpsError('Geolocalizzazione non supportata.');return}
 $('gps-btn').disabled=true;$('gps-status').textContent='Ricerca segnale GPS';
 try{if('wakeLock'in navigator)wake=await navigator.wakeLock.request('screen')}catch(_){}
 watch=navigator.geolocation.watchPosition(pos=>{const a=Math.round(pos.coords.accuracy);$('gps-dot').classList.add('good');$('gps-status').textContent=a<=15?'GPS disponibile':'GPS con precisione limitata';$('gps-detail').textContent='Precisione dichiarata ±'+a+' m · '+new Date(pos.timestamp).toLocaleTimeString()},err=>gpsError(err.message),{enableHighAccuracy:true,maximumAge:0,timeout:15000});
 $('stop-btn').disabled=false;$('run-status').textContent='GPS attivo · rilevamento linee non ancora configurato';
}
function gpsError(t){$('gps-dot').classList.remove('good');$('gps-status').textContent='GPS non disponibile';$('gps-detail').textContent=t;$('gps-btn').disabled=false}
async function stopGps(){if(watch!==null)navigator.geolocation.clearWatch(watch);watch=null;if(wake){try{await wake.release()}catch(_){}wake=null}$('gps-btn').disabled=false;$('stop-btn').disabled=true;$('gps-status').textContent='GPS fermato'}
document.addEventListener('DOMContentLoaded',init);
})();