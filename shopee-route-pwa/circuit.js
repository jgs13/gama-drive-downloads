/* Shopee Route — camada "estilo Circuit". Carregar DEPOIS de app.js e sync.js. Sem Google Maps. */
(()=>{
"use strict";
const $=id=>document.getElementById(id);
const css=document.createElement("style");
css.textContent=`.route-nav-controls.route-app-choices{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.route-nav-controls .route-app-choice{grid-column:auto;min-height:42px;font-weight:800}
.route-eta{color:#1676d2!important;font-weight:700}.route-stop-row.dragging{opacity:.5}.route-stop-row.drop-target{outline:2px dashed #1676d2}
.route-stop-number{cursor:grab;touch-action:none}.route-filter{margin:0 0 10px}.route-wide{grid-column:1/-1}
.route-edit-sheet .route-edit-option{margin-top:6px;font-weight:700}#toggleManualForm{width:auto;margin:0;min-height:38px}`;
document.head.append(css);
// Google Maps permanece como provedor opcional e independente; Geoapify não é alterada.
// Botão do Google Maps permanece disponível como alternativa independente.
(()=>{
 const form=$("stopForm");if(!form)return;
 const head=form.closest("section")?.querySelector(".section-head");
 form.classList.add("hidden");
 const b=document.createElement("button");b.id="toggleManualForm";b.type="button";b.className="secondary";b.textContent="+ Adicionar";
 b.onclick=()=>{const h=form.classList.toggle("hidden");b.textContent=h?"+ Adicionar":"Fechar";};
 head?.append(b);
 const sync=$("syncPanel"),footer=document.querySelector("footer");
 if(sync&&footer)footer.before(sync);
})();
window.routeStartNavigation=async function(){
 if(!activeRoute)return;
 try{
  const stop=routeCurrentStop();if(!stop)throw new Error("Não há paradas pendentes.");
  routeCurrentPosition=await routeGetPosition();
  routeNavigating=true;routeFollowMap=true;
  $("routeStartNavigation").disabled=true;$("routeStopNavigation").disabled=false;
  $("routeGuidanceLabel").textContent="CALCULANDO ROTA";$("routeInstruction").textContent="Calculando caminho pelas ruas...";
  routeStartGPS();
  if(routeMap){routeMap.setView([routeCurrentPosition.lat,routeCurrentPosition.lng],17,{animate:false});if(routeUserMarker)routeUserMarker.setLatLng([routeCurrentPosition.lat,routeCurrentPosition.lng]);}
  await routeFetchNavigationLeg(stop);routeLastInstruction=-1;routeUpdateGuidance();
 }catch(e){routePauseNavigation();alert(e.message||String(e));}
};
const rebind=(id,fn)=>{const o=$(id);if(!o)return null;const n=o.cloneNode(true);o.replaceWith(n);n.addEventListener("click",fn);return n;};
rebind("routeStartNavigation",()=>routeStartNavigation());
const nav=document.querySelector(".route-nav-controls");
if(nav){
 nav.classList.add("route-app-choices");
 const destinationFor=s=>Number.isFinite(Number(s?.lat))&&Number.isFinite(Number(s?.lng))&&s.lat!==null&&s.lng!==null?Number(s.lat)+","+Number(s.lng):(s?.address||"");
 const google=document.createElement("button");google.type="button";google.className="secondary route-app-choice";google.textContent="↗ Google Maps";
 google.onclick=()=>{const s=routeCurrentStop();if(!s)return;const dest=destinationFor(s);const web="https://www.google.com/maps/dir/?api=1&destination="+encodeURIComponent(dest)+"&travelmode=driving&dir_action=navigate";const intent="intent://navigation?q="+encodeURIComponent(dest)+"&mode=d#Intent;scheme=google.navigation;package=com.google.android.apps.maps;S.browser_fallback_url="+encodeURIComponent(web)+";end";window.location.href=intent;};
 const waze=document.createElement("button");waze.type="button";waze.className="secondary route-app-choice";waze.textContent="↗ Waze";
 waze.onclick=()=>{const s=routeCurrentStop();if(!s)return;const hasPin=s.lat!==null&&s.lat!==undefined&&s.lng!==null&&s.lng!==undefined&&Number.isFinite(Number(s.lat))&&Number.isFinite(Number(s.lng));const web=hasPin?"https://waze.com/ul?ll="+encodeURIComponent(Number(s.lat)+","+Number(s.lng))+"&navigate=yes":"https://waze.com/ul?q="+encodeURIComponent(s.address||"")+"&navigate=yes";const path=hasPin?"?ll="+encodeURIComponent(Number(s.lat)+","+Number(s.lng))+"&navigate=yes":"?q="+encodeURIComponent(s.address||"")+"&navigate=yes";const intent="intent://"+path+"#Intent;scheme=waze;package=com.waze;S.browser_fallback_url="+encodeURIComponent(web)+";end";window.location.href=intent;};
 nav.append(google,waze);
}
function sheet(title,build){
 const ov=document.createElement("div");ov.className="route-edit-overlay";
 const sh=document.createElement("div");sh.className="route-edit-sheet";
 const h=document.createElement("h2");h.textContent=title;sh.append(h);
 const close=()=>ov.remove();ov.onclick=e=>{if(e.target===ov)close();};
 build(sh,close);ov.append(sh);document.body.append(ov);return close;
}
rebind("routeFailed",async()=>{
 const orig=window.prompt;window.prompt=()=>"";
 try{await routeMark("failed");}finally{window.prompt=orig;}
});
function nextNumber(){
 let m=0;const vals=[...stops.map(x=>x.stop),...(activeRoute?activeRoute.stops.flatMap(x=>String(x.stopNumber||"").split(/[,\/]/)):[])];
 vals.forEach(v=>{const n=parseInt(String(v).trim(),10);if(n>m)m=n;});return String(m+1);
}
function addStopSheet(){
 sheet("Adicionar parada",(sh,close)=>{
  const inp=document.createElement("input");inp.type="search";inp.className="route-edit-input";inp.placeholder="Rua, número, bairro ou CEP";
  const num=document.createElement("input");num.className="route-edit-input";num.inputMode="numeric";num.placeholder="Nº da parada (vazio = próximo número livre)";num.style.marginBottom="8px";
  const res=document.createElement("div");res.className="route-edit-results";sh.append(num,inp,res);
  let t=null;
  inp.oninput=()=>{clearTimeout(t);res.replaceChildren();const q=inp.value.trim();if(q.length<3)return;
   t=setTimeout(async()=>{try{
    const items=await fetchGeoapifySuggestions(q,geoapifyKey(),new AbortController().signal);
    res.replaceChildren();
    items.forEach(it=>{const b=document.createElement("button");b.type="button";b.className="route-edit-option";b.textContent=it.formatted||it.address_line1;
     b.onclick=()=>{insertStop(it,num.value.trim());close();};res.append(b);});
    if(!items.length)res.textContent="Nenhum endereço encontrado.";
   }catch(e){res.textContent="Sem conexão para pesquisar.";}},250);};
  setTimeout(()=>inp.focus(),50);
 });
}
function insertStop(it,number){
 if(!activeRoute)return;
 const d=geoapifyAddressData(it),lat=Number(it.lat),lng=Number(it.lon),addr=it.formatted||it.address_line1;
 const num=number||nextNumber();
 const stop={id:"m"+Date.now(),stopNumber:num,address:addr,neighborhood:d.neighborhood||"",observation:"",packages:1,lat,lng,status:"pending",sourceIndexes:[]};
 const pend=routePending();let from=routeCurrentPosition||activeRoute.start,best=0,bestCost=Infinity;
 for(let i=0;i<=pend.length;i++){
  const a=i===0?from:{lat:pend[i-1].lat,lng:pend[i-1].lng},n=pend[i];
  const cost=routeDistance(a,stop)+(n?routeDistance(stop,n)-routeDistance(a,n):0);
  if(cost<bestCost){bestCost=cost;best=i;}
 }
 const at=pend[best]?activeRoute.stops.indexOf(pend[best]):activeRoute.stops.length;
 activeRoute.stops.splice(at,0,stop);
 activeRoute.geometry=[];activeRoute.currentLeg=null;activeRoute.currentLegFor=null;activeRoute.currentLegGeometry=null;activeRoute.instructions=[];
 stops.push({stop:num,address:addr,neighborhood:d.neighborhood||"",city:d.city||"Anápolis",observation:"",values:["","",num,"",addr,d.neighborhood||"",d.city||"Anápolis",d.postal||"",lat,lng],_lat:lat,_lng:lng});
 routeSave();save();routeRender();routeDraw();
}
const foot=document.querySelector(".route-footer-actions");
if(foot){const b=document.createElement("button");b.type="button";b.className="secondary route-wide";b.textContent="+ Adicionar parada à rota";b.onclick=addStopSheet;foot.prepend(b);}
if($("rebuildRoute"))$("rebuildRoute").textContent="Otimizar paradas pendentes";
const lp=document.querySelector(".route-list-panel"),listEl=$("routeStopsList");
if(lp&&listEl){const f=document.createElement("input");f.id="routeFilter";f.type="search";f.className="route-filter";f.placeholder="Buscar parada (rua, bairro, número)";f.oninput=applyFilter;listEl.before(f);}
function applyFilter(){const q=($("routeFilter")?.value||"").trim().toLowerCase();[...listEl.children].forEach(r=>r.style.display=q&&!r.textContent.toLowerCase().includes(q)?"none":"");}
const fmt=t=>new Date(t).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"});
function dur(ms){const m=Math.round(ms/60000);return m<60?m+" min":Math.floor(m/60)+"h"+String(m%60).padStart(2,"0");}
function eta(){
 let p=routeCurrentPosition||activeRoute.start,t=Date.now(),m=0;const map={};
 routePending().forEach(s=>{const d=routeDistance(p,s)*1.35;m+=d;t+=d/6.9*1000+120000;map[s.id]=t;p={lat:s.lat,lng:s.lng};});
 return {map,km:m/1000,end:t};
}
function drag(){
 const rows=[...listEl.children];
 rows.forEach((row,i)=>{
  const badge=row.querySelector(".route-stop-number");if(!badge)return;
  badge.onpointerdown=e=>{
   e.preventDefault();badge.setPointerCapture(e.pointerId);row.classList.add("dragging");let target=i;
   badge.onpointermove=ev=>{
    const el=document.elementFromPoint(ev.clientX,ev.clientY)?.closest(".route-stop-row"),idx=rows.indexOf(el);
    rows.forEach(r=>r.classList.remove("drop-target"));
    if(idx>=0&&idx!==i){el.classList.add("drop-target");target=idx;}else target=i;
   };
   badge.onpointerup=badge.onpointercancel=()=>{
    badge.onpointermove=badge.onpointerup=badge.onpointercancel=null;
    if(target===i){routeRender();return;}
    const [it]=activeRoute.stops.splice(i,1);activeRoute.stops.splice(target,0,it);
    routeSelectedId=it.id;activeRoute.geometry=[];activeRoute.currentLeg=null;activeRoute.currentLegGeometry=null;activeRoute.instructions=[];
    routeSave();routeRender();routeDraw();
   };
  };
 });
}
const baseRender=window.routeRender;
window.routeRender=function(){
 baseRender();
 if(!activeRoute)return;
 const e=eta(),rows=listEl.children;
 activeRoute.stops.forEach((s,i)=>{
  const info=rows[i]?.querySelector(".route-stop-info");
  if(info&&e.map[s.id]){const p=document.createElement("p");p.className="route-eta";p.textContent="Chegada prevista ~"+fmt(e.map[s.id]);info.append(p);}
 });
 if(routePending().length)$("routeSummary").textContent+=" • ≈ "+e.km.toFixed(1).replace(".",",")+" km • ~"+dur(e.end-Date.now())+" restantes";
 const cur=routeCurrentStop();if(cur)$("routeStopPosition").textContent="Parada "+(cur.stopNumber||"—");
 applyFilter();drag();
};
if(activeRoute&&!$("routeScreen").classList.contains("hidden"))routeRender();
window.shopeeSheet=sheet;window.shopeeNextStopNumber=nextNumber;window.shopeeEta=eta;
})();