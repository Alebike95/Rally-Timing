(() => {
const $ = id => document.getElementById(id);
const cfg = window.RALLY_CONFIG || {};
let db = null, map = null, markers = new Map(), firstFit = true, refreshBusy = false;
const fmtAge = seconds => seconds < 10 ? 'ora' : seconds < 60 ? seconds + ' sec fa' : Math.floor(seconds/60) + ' min fa';
function markerIcon(car) {
  return L.divIcon({className:'',html:'<div class="vehicle-marker">'+String(car).replace(/[&<>"]/g,'')+'</div>',iconSize:[34,34],iconAnchor:[17,17]});
}
function ageState(seconds){return seconds<=20?'':' stale';}
function renderList(rows, now) {
  const root=$('cars'); root.replaceChildren();
  $('car-count').textContent=String(rows.length);
  if(!rows.length){const p=document.createElement('p');p.className='empty';p.textContent='Nessuna vettura sta trasmettendo una posizione.';root.append(p);return;}
  rows.forEach(r=>{
    const age=Math.max(0,Math.floor((now-Date.parse(r.recorded_at))/1000));
    const el=document.createElement('div');el.className='car';
    const badge=document.createElement('div');badge.className='car-badge';badge.textContent=r.car_number;
    const info=document.createElement('div');info.className='car-info';
    const name=document.createElement('strong');name.textContent='Vettura '+r.car_number;
    const detail=document.createElement('small');detail.textContent=(r.crew_name||r.event_name)+' · '+fmtAge(age);
    const dot=document.createElement('i');dot.className='status'+(age>60?' old':age>20?' stale':'');
    info.append(name,detail);el.append(badge,info,dot);
    el.addEventListener('click',()=>map.setView([r.latitude,r.longitude],Math.max(map.getZoom(),16)));
    root.append(el);
  });
}
async function refresh(){
 if(refreshBusy||!db)return;refreshBusy=true;
 try{
  const {data,error}=await db.from('live_tracking').select('event_id,event_name,event_code,participant_id,car_number,crew_name,latitude,longitude,accuracy,heading,speed,recorded_at').order('recorded_at',{ascending:false});
  if(error)throw error;
  const rows=data||[],now=Date.now();
  $('summary').textContent=rows.length+' vettur'+(rows.length===1?'a':'e')+' con posizione registrata';
  $('updated').textContent='Ultimo aggiornamento mappa: '+new Date().toLocaleTimeString();
  renderList(rows,now);
  const seen=new Set();
  rows.forEach(r=>{
   if(!Number.isFinite(Number(r.latitude))||!Number.isFinite(Number(r.longitude)))return;
   const key=r.participant_id;seen.add(key);
   const age=Math.max(0,Math.floor((now-Date.parse(r.recorded_at))/1000));
   const popup='<div class="popup-title">Vettura '+String(r.car_number).replace(/[&<>"]/g,'')+'</div><div class="popup-sub">'+String(r.crew_name||r.event_name||'').replace(/[&<>"]/g,'')+'<br>Ultimo segnale: '+fmtAge(age)+'<br>Precisione GPS: ±'+Math.round(r.accuracy||0)+' m'+(r.speed!=null?' · '+Math.round(r.speed*3.6)+' km/h':'')+'</div>';
   if(markers.has(key)){markers.get(key).setLatLng([r.latitude,r.longitude]).setIcon(markerIcon(r.car_number)).setPopupContent(popup);}
   else{markers.set(key,L.marker([r.latitude,r.longitude],{icon:markerIcon(r.car_number)}).addTo(map).bindPopup(popup));}
  });
  for(const [key,marker] of markers){if(!seen.has(key)){map.removeLayer(marker);markers.delete(key);}}
  if(firstFit&&markers.size){const group=L.featureGroup([...markers.values()]);map.fitBounds(group.getBounds().pad(.15),{maxZoom:14});firstFit=false;}
 }catch(e){$('summary').textContent='Errore nel caricamento delle posizioni';console.error(e)}
 finally{refreshBusy=false;}
}
function init(){
 if(!window.supabase||!cfg.SUPABASE_URL||!cfg.SUPABASE_PUBLISHABLE_KEY){$('summary').textContent='Configurazione del servizio non disponibile';return;}
 db=window.supabase.createClient(cfg.SUPABASE_URL,cfg.SUPABASE_PUBLISHABLE_KEY);
 map=L.map('map',{zoomControl:true}).setView([45.8,10.5],7);
 L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; OpenStreetMap'}).addTo(map);
 $('refresh').addEventListener('click',refresh);
 refresh();setInterval(refresh,5000);
}
document.addEventListener('DOMContentLoaded',init);
})();