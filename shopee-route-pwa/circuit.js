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
  /* Balão do modo de navegação (Configurações): ligado = o cartão da parada fica
     visível durante a navegação; desligado = ele recolhe para não cobrir o mapa. */
  const balloon=window.gamaRouteSettings?window.gamaRouteSettings.get().navBalloon!==false:true;
  const card=$("routeCurrentCard");if(card){card.classList.toggle("is-collapsed",!balloon);$("routeSheetHandle")?.setAttribute("aria-expanded",String(balloon));}
  $("routeStartNavigation").disabled=true;$("routeStopNavigation").disabled=false;
  const gl=$("routeGuidanceLabel");if(gl)gl.textContent="CALCULANDO ROTA";const gi=$("routeInstruction");if(gi)gi.textContent="Calculando caminho pelas ruas...";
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
 google.onclick=()=>{const s=routeCurrentStop();if(!s)return;const dest=destinationFor(s);const url="https://www.google.com/maps/dir/?api=1&destination="+encodeURIComponent(dest)+"&travelmode=driving&dir_action=navigate";routeOpenExternalNavigationUrl(url);};
 const waze=document.createElement("button");waze.type="button";waze.className="secondary route-app-choice";waze.textContent="↗ Waze";
 waze.onclick=()=>{const s=routeCurrentStop();if(!s)return;const hasPin=s.lat!==null&&s.lat!==undefined&&s.lng!==null&&s.lng!==undefined&&Number.isFinite(Number(s.lat))&&Number.isFinite(Number(s.lng));const dest=hasPin?Number(s.lat)+","+Number(s.lng):(s.address||"");const url=hasPin?"https://waze.com/ul?ll="+encodeURIComponent(dest)+"&navigate=yes":"https://waze.com/ul?q="+encodeURIComponent(dest)+"&navigate=yes";routeOpenExternalNavigationUrl(url);};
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
 const stop={id:"m"+Date.now(),stopNumber:num,address:addr,neighborhood:d.neighborhood||"",city:d.city||"Anápolis",zipcode:d.postal||"",observation:"",packages:1,lat,lng,status:"pending",sourceIndexes:[],originalIndex:null};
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
/* Compartilhar rota (texto com a lista de endereços; o compartilhamento em
   tempo real precisaria de um servidor e não existe nesta versão). */
window.shopeeShareRoute=async()=>{
 if(!activeRoute)return;
 const text="Rota Gama Route — "+routePending().length+" paradas pendentes\n"+routePending().map((s,i)=>(i+1)+". "+s.address+(s.neighborhood?" — "+s.neighborhood:"")).join("\n");
 try{if(navigator.share)await navigator.share({title:"Rota Gama Route",text});else{await navigator.clipboard.writeText(text);alert("Rota copiada.");}}catch(_){}
};
const shareBtn=$("routeShareLive");
if(shareBtn)shareBtn.onclick=()=>window.shopeeShareRoute();
/* Carregar veículo: checklist na ordem inversa da entrega — a última parada
   entra primeiro no veículo. O progresso fica salvo na rota ativa. */
const loadBtn=$("routeLoadVehicle");
if(loadBtn)loadBtn.onclick=()=>{
 if(!activeRoute)return;
 const items=[...activeRoute.stops].reverse();
 sheet("Carregar veículo",(sh,close)=>{
  const info=document.createElement("p");info.className="hint";info.textContent="Carregue na ordem inversa da entrega: a última parada entra primeiro no veículo.";
  sh.append(info);
  const state=activeRoute.loadCheck||(activeRoute.loadCheck={});
  const list=document.createElement("div");list.className="load-check-list";
  const update=()=>{const done=items.filter(s=>state[s.id]).length;loadBtn.textContent=done===items.length&&items.length?"✓ Veículo carregado":"▣ Carregar veículo"+(done?" ("+done+"/"+items.length+")":"");};
  items.forEach((s,i)=>{
   const row=document.createElement("label");row.className="load-check-row";
   const cb=document.createElement("input");cb.type="checkbox";cb.checked=!!state[s.id];
   cb.onchange=()=>{state[s.id]=cb.checked;routeSave();update();};
   const tx=document.createElement("span");
   const n=document.createElement("strong");n.textContent=(i+1)+"º a carregar — "+s.address;
   const d=document.createElement("small");d.textContent=(s.neighborhood?s.neighborhood+" • ":"")+s.packages+" pacote(s)";
   tx.append(n,d);row.append(cb,tx);list.append(row);
  });
  sh.append(list);update();
  const done=document.createElement("button");done.type="button";done.className="route-edit-save";done.textContent="Concluir";done.style.marginTop="12px";done.onclick=close;sh.append(done);
 });
};
const lp=document.querySelector(".route-list-panel"),listEl=$("routeStopsList");
/* Barra "Adicione ou busque" da tela inicial: o texto filtra a lista; ＋ abre
   Adicionar (importar ou manual); ⋮ abre o menu de atalhos da rota. */
const filterEl=$("routeFilter");
if(filterEl)filterEl.addEventListener("input",applyFilter);
const searchAddBtn=$("routeSearchAdd");
if(searchAddBtn)searchAddBtn.onclick=()=>{if(typeof window.gamaRouteShowAddScreen==="function")window.gamaRouteShowAddScreen("manual");};
const searchMenuBtn=$("routeSearchMenu");
if(searchMenuBtn)searchMenuBtn.onclick=openRouteSearchMenu;
function openRouteSearchMenu(){
 sheet("Opções da rota",(sh,close)=>{
  const mk=(label,fn)=>{const b=document.createElement("button");b.type="button";b.className="route-edit-option";b.textContent=label;b.onclick=()=>{close();fn();};sh.append(b);};
  mk("Importar planilha",()=>{if(typeof window.gamaRouteShowAddScreen==="function")window.gamaRouteShowAddScreen("import");});
  mk("Adicionar pacote",()=>{if(typeof window.gamaRouteShowAddScreen==="function")window.gamaRouteShowAddScreen("manual");});
  mk("Adicionar parada à rota",()=>{if(typeof activeRoute!=="undefined"&&activeRoute)addStopSheet();else if(typeof window.gamaRouteShowAddScreen==="function")window.gamaRouteShowAddScreen("manual");});
  mk("Ver rota inteira no mapa",()=>{if(typeof window.gamaRouteFitRoute==="function")window.gamaRouteFitRoute();});
  mk("Endereços no mapa: "+(routeAddressLabelsVisible?"ligados":"desligados"),()=>{routeAddressLabelsVisible=!routeAddressLabelsVisible;localStorage.setItem("shopeeRouteAddressLabels",String(routeAddressLabelsVisible));if(typeof routeDraw==="function")routeDraw();});
  mk("Texto dos endereços: "+(routeAddressBold?"negrito":"normal"),()=>{routeAddressBold=!routeAddressBold;localStorage.setItem("shopeeRouteAddressBold",String(routeAddressBold));if(typeof routeDraw==="function")routeDraw();});
  mk("Configurações",()=>{if(typeof window.gamaRouteOpenSettings==="function")window.gamaRouteOpenSettings();});
  mk("Histórico de rotas",()=>{if(typeof window.gamaRouteOpenDrawer==="function")window.gamaRouteOpenDrawer(true);else $("openRouteHistory")?.click();});
 });
}
function applyFilter(){const q=($("routeFilter")?.value||"").trim().toLowerCase();[...listEl.children].forEach(r=>r.style.display=q&&!r.textContent.toLowerCase().includes(q)?"none":"");}
/* Estado vazio da tela inicial: sem rota ativa, mostra os atalhos para criar
   uma; com pacotes aguardando, oferece preparar a rota direto daqui. */
function refreshRouteHomeState(){
 const box=$("routeEmptyState");if(!box)return;
 if(typeof activeRoute!=="undefined"&&activeRoute&&!activeRoute.finishedAt){box.hidden=true;return;}
 box.hidden=false;
 const draft=(typeof stops!=="undefined"&&Array.isArray(stops))?stops:[];
 const text=$("routeEmptyText"),prep=$("routeEmptyPrepare");
 if(draft.length){
  if(text)text.textContent="Você tem "+draft.length+" pacote(s) aguardando. Prepare a rota para ver o mapa e a lista de paradas.";
  if(prep)prep.hidden=false;
 }else{
  if(text)text.textContent="Nenhuma rota por aqui ainda. Importe a planilha da Shopee ou adicione os pacotes.";
  if(prep)prep.hidden=true;
 }
 const startRow=$("routeStartRow");if(startRow)startRow.hidden=true;
}
window.refreshRouteHomeState=refreshRouteHomeState;
(function wireEmptyState(){
 const imp=$("routeEmptyImport"),add=$("routeEmptyAdd"),prep=$("routeEmptyPrepare");
 if(imp&&!imp.dataset.bound){imp.dataset.bound="true";imp.onclick=()=>{if(typeof window.gamaRouteShowAddScreen==="function")window.gamaRouteShowAddScreen("import");};}
 if(add&&!add.dataset.bound){add.dataset.bound="true";add.onclick=()=>{if(typeof window.gamaRouteShowAddScreen==="function")window.gamaRouteShowAddScreen("manual");};}
 if(prep&&!prep.dataset.bound){prep.dataset.bound="true";prep.onclick=async()=>{try{await routePrepare();}catch(_){}if(typeof activeRoute==="undefined"||!activeRoute){if(typeof window.gamaRouteShowAddScreen==="function")window.gamaRouteShowAddScreen("import");}};}
})();
const fmt=t=>new Date(t).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"});
function dur(ms){const m=Math.round(ms/60000);return m<60?m+" min":Math.floor(m/60)+"h"+String(m%60).padStart(2,"0");}
function eta(){
 /* Velocidade média e tempo na parada seguem as Configurações (tipo de veículo
    e tempo médio na parada); o fator 1,35 corrige a distância em linha reta. */
 const speed=(typeof window.gamaRouteVehicleSpeed==="function"?window.gamaRouteVehicleSpeed():6.9)||6.9;
 const stopMs=(typeof window.gamaRouteStopMinutes==="function"?window.gamaRouteStopMinutes():2)*60000;
 let p=routeCurrentPosition||activeRoute.start,t=Date.now(),m=0;const map={};
 routePending().forEach(s=>{const d=routeDistance(p,s)*1.35;m+=d;t+=d/speed*1000+stopMs;map[s.id]=t;p={lat:s.lat,lng:s.lng};});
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
 refreshRouteHomeState();
 if(!activeRoute)return;
 const e=eta(),rows=listEl.children;
 activeRoute.stops.forEach((s,i)=>{
  const etaEl=rows[i]?.querySelector(".route-stop-eta");
  if(etaEl)etaEl.textContent=e.map[s.id]?fmt(e.map[s.id]):"";
 });
 if(routePending().length){
  $("routeSummary").textContent="Término: "+fmt(e.end)+" • "+activeRoute.stops.length+" paradas • "+e.km.toFixed(1).replace(".",",")+" km";
  const pill=$("routeFinishPill");
  if(pill){pill.hidden=false;pill.textContent="⚑ "+fmt(e.end);}
 }else{
  const pill=$("routeFinishPill");if(pill)pill.hidden=true;
 }
 const loadBtn2=$("routeLoadVehicle");
 if(loadBtn2){const st=activeRoute.loadCheck||{};const done=activeRoute.stops.filter(s=>st[s.id]).length;loadBtn2.textContent=done&&done===activeRoute.stops.length?"✓ Veículo carregado":"▣ Carregar veículo"+(done?" ("+done+"/"+activeRoute.stops.length+")":"");}
 const cur=routeCurrentStop();if(cur)$("routeStopPosition").textContent="Parada "+(cur.stopNumber||"—");
 applyFilter();drag();
};
if(activeRoute&&!$("routeScreen").classList.contains("hidden"))routeRender();
window.shopeeSheet=sheet;window.shopeeNextStopNumber=nextNumber;window.shopeeEta=eta;
})();