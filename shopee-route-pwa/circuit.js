/* Gama Route — camada "estilo Circuit". Carregar DEPOIS de app.js e sync.js. Sem Google Maps. */
(()=>{
"use strict";
const $=id=>document.getElementById(id);
const css=document.createElement("style");
css.textContent=`.route-nav-controls.route-app-choices{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.route-nav-controls .route-app-choice{grid-column:auto;min-height:42px;font-weight:800}
.route-eta{color:#1676d2!important;font-weight:700}.route-stop-row.dragging{opacity:.5}.route-stop-row.drop-target{outline:2px dashed #1676d2}
.route-stop-number{cursor:grab;touch-action:none}.route-filter{margin:0 0 10px}.route-wide{grid-column:1/-1}
.route-edit-sheet .route-edit-option{margin-top:6px;font-weight:700}#toggleManualForm{width:auto;margin:0;min-height:38px}`;
document.head.append(css);
// Mapbox é o provedor integrado de endereços, mapas e rotas; Google Maps permanece como opção externa.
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
  routeSyncSheetNavButtons();
  /* Faixa de navegação curva a curva (estilo Circuit): entra em tela cheia com
     "Procurando trajeto..." e depois mostra a instrução atual, a próxima e o
     tempo/distância restantes na barra inferior. */
  gamaRouteNavShow();
  const gl=$("routeGuidanceLabel");if(gl)gl.textContent="NAVEGAÇÃO";const gi=$("routeInstruction");if(gi)gi.textContent="Procurando trajeto...";
  const gd=$("routeInstructionDistance");if(gd)gd.textContent="";
  routeStartGPS();
  if(routeMap){routeMap.setView([routeCurrentPosition.lat,routeCurrentPosition.lng],17,{animate:false});if(routeUserMarker)routeUserMarker.setLatLng([routeCurrentPosition.lat,routeCurrentPosition.lng]);}
  await routeFetchNavigationLeg(stop);routeLastInstruction=-1;routeUpdateGuidance();
 }catch(e){routePauseNavigation();alert(e.message||String(e));}
};
/* Mostra/esconde a faixa de navegação (tela cheia com o mapa) e a linha de
   tempo/chegada/distância dentro do cartão da parada (v183: a barra
   flutuante sobre o mapa não existe mais). */
function gamaRouteNavShow(){
 const screen=$("routeScreen"),banner=$("routeGuidance"),navLine=$("routeNavLine");
 if(screen)screen.classList.add("navigation-fullscreen");
 if(banner)banner.hidden=false;
 if(navLine)navLine.hidden=false;
 /* (v178) Ao entrar na navegação, redesenha os azulejos (a troca de modo pode
    deixar um canto cinza sem azulejo, como no print da v177). */
 if(typeof window.gamaRouteInvalidateMap==="function")[150,500,1200].forEach(d=>setTimeout(()=>window.gamaRouteInvalidateMap(),d));
}
function gamaRouteNavHide(){
 const screen=$("routeScreen"),banner=$("routeGuidance"),navLine=$("routeNavLine");
 if(screen)screen.classList.remove("navigation-fullscreen");
 if(banner)banner.hidden=true;
 if(navLine)navLine.hidden=true;
}
window.gamaRouteNavShow=gamaRouteNavShow;window.gamaRouteNavHide=gamaRouteNavHide;
const rebind=(id,fn)=>{const o=$(id);if(!o)return null;const n=o.cloneNode(true);o.replaceWith(n);n.addEventListener("click",fn);return n;};
rebind("routeStartNavigation",()=>routeStartNavigation());
/* Pausar (ou sair da tela cheia pelo Voltar) também fecha a faixa de navegação. */
const basePauseNavigation=window.routePauseNavigation;
window.routePauseNavigation=function(){if(typeof basePauseNavigation==="function")basePauseNavigation();gamaRouteNavHide();if(typeof routeSyncSheetNavButtons==="function")routeSyncSheetNavButtons();};
rebind("routeStopNavigation",()=>routePauseNavigation());
const baseExitFullscreen=window.routeExitFullscreen;
window.routeExitFullscreen=function(){if(typeof baseExitFullscreen==="function")baseExitFullscreen();if(typeof routeNavigating!=="undefined"&&routeNavigating)routePauseNavigation();};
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
/* Aviso flutuante (estilo Circuit), ex.: "Economizou 0,6 km, 1 min". */
function showRouteToast(text){
 let toast=document.querySelector(".route-toast");
 if(!toast){toast=document.createElement("div");toast.className="route-toast";document.body.append(toast);}
 toast.textContent=text;toast.classList.add("show");
 clearTimeout(showRouteToast._t);showRouteToast._t=setTimeout(()=>toast.classList.remove("show"),4200);
}
window.shopeeRouteToast=showRouteToast;
function addStopSheet(){
 sheet("Adicionar parada",(sh,close)=>{
  const imp=document.createElement("button");imp.type="button";imp.className="route-edit-option";imp.textContent="Importar arquivo — selecionar planilha";
  imp.onclick=()=>{close();if(typeof window.gamaRouteShowAddScreen==="function")window.gamaRouteShowAddScreen("import");};
  const mapBtn=document.createElement("button");mapBtn.type="button";mapBtn.className="route-edit-option";mapBtn.textContent="Escolher no mapa";
  mapBtn.onclick=()=>{close();if(typeof window.gamaRouteShowAddScreen==="function")window.gamaRouteShowAddScreen("manual");setTimeout(()=>$("openMapMapbox")?.click(),200);};
  const searchRow=document.createElement("div");searchRow.className="route-add-search-row";
  const inp=document.createElement("input");inp.type="search";inp.id="routeAddStopSearch";inp.className="route-edit-input";inp.placeholder="Rua, número, bairro ou CEP";
  const mic=document.createElement("button");mic.type="button";mic.id="routeAddStopVoice";mic.className="mic";mic.textContent="🎙";mic.setAttribute("aria-label","Falar endereço para pesquisar");
  mic.onclick=()=>{if(typeof startVoice==="function")startVoice("routeAddStopSearch","routeAddStopVoice","endereço");};
  searchRow.append(inp,mic);
  const num=document.createElement("input");num.className="route-edit-input";num.inputMode="numeric";num.placeholder="Nº da parada (vazio = próximo número livre)";num.style.marginBottom="8px";
  const res=document.createElement("div");res.className="route-edit-results";
  /* Formulário da parada (estilo Circuit): aparece ao escolher o endereço. */
  const form=document.createElement("div");form.hidden=true;
  const addr=document.createElement("p");addr.className="route-add-chosen";
  const kindLabel=document.createElement("label");kindLabel.textContent="Tipo";
  const kindRow=document.createElement("div");kindRow.className="route-seg";
  let kind="delivery";
  const kd=document.createElement("button");kd.type="button";kd.className="route-seg-btn chosen";kd.textContent="Entrega";
  const kp=document.createElement("button");kp.type="button";kp.className="route-seg-btn";kp.textContent="Coleta";
  kd.onclick=()=>{kind="delivery";kd.classList.add("chosen");kp.classList.remove("chosen");};
  kp.onclick=()=>{kind="pickup";kp.classList.add("chosen");kd.classList.remove("chosen");};
  kindRow.append(kd,kp);
  const locLabel=document.createElement("label");locLabel.textContent="Localizador de pacotes (opcional)";
  const loc=document.createElement("input");loc.className="route-edit-input";loc.placeholder="Ex.: SPX123456";
  const pkgLabel=document.createElement("label");pkgLabel.textContent="Pacotes";
  const stepper=document.createElement("div");stepper.className="route-stepper";
  const minus=document.createElement("button");minus.type="button";minus.className="route-stepper-btn";minus.textContent="−";
  const pkgVal=document.createElement("strong");pkgVal.className="route-stepper-value";pkgVal.textContent="1";
  let pkgCount=1;
  const plus=document.createElement("button");plus.type="button";plus.className="route-stepper-btn";plus.textContent="+";
  minus.onclick=()=>{pkgCount=Math.max(1,pkgCount-1);pkgVal.textContent=String(pkgCount);};
  plus.onclick=()=>{pkgCount=Math.min(99,pkgCount+1);pkgVal.textContent=String(pkgCount);};
  stepper.append(minus,pkgVal,plus);
  const orderLabel=document.createElement("label");orderLabel.textContent="Ordem";
  const orderRow=document.createElement("div");orderRow.className="route-seg route-seg-3";
  let order="auto";
  const orderBtns=[["first","Primeira"],["auto","Automática"],["last","Última"]].map(([v,t])=>{const b=document.createElement("button");b.type="button";b.className="route-seg-btn"+(v==="auto"?" chosen":"");b.textContent=t;b.onclick=()=>{order=v;orderBtns.forEach(x=>x.classList.toggle("chosen",x===b));};orderRow.append(b);return b;});
  const addBtn=document.createElement("button");addBtn.type="button";addBtn.className="route-edit-save";addBtn.textContent="Adicionar parada";addBtn.style.marginTop="14px";
  form.append(addr,kindLabel,kindRow,locLabel,loc,pkgLabel,stepper,orderLabel,orderRow,addBtn);
  sh.append(imp,mapBtn,searchRow,num,res,form);
  let t=null,chosen=null;
  addBtn.onclick=()=>{if(!chosen)return;insertStop(chosen,num.value.trim(),{kind,packageLocator:loc.value.trim(),packages:pkgCount,order});close();};
  inp.oninput=()=>{clearTimeout(t);res.replaceChildren();const q=inp.value.trim();if(q.length<3)return;
   t=setTimeout(async()=>{try{
    const items=await mapboxGeocode(q,{limit:6});
    res.replaceChildren();
    items.forEach(it=>{const b=document.createElement("button");b.type="button";b.className="route-edit-option";b.textContent=mapboxFeatureData(it).formatted;
     b.onclick=()=>{chosen=it;addr.textContent=it.formatted||it.address_line1;res.replaceChildren();form.hidden=false;};res.append(b);});
    if(!items.length)res.textContent="Nenhum endereço encontrado.";
   }catch(e){res.textContent="Sem conexão para pesquisar.";}},250);};
  setTimeout(()=>inp.focus(),50);
 });
}
function insertStop(it,number,opts){
 if(!activeRoute)return;
 const o=opts||{};
 const d=mapboxFeatureData(it),lat=d.lat,lng=d.lng,addr=d.formatted;
 const num=number||nextNumber();
 const packages=Math.max(1,Math.min(99,Number(o.packages)||1));
 const stop={id:"m"+Date.now(),stopNumber:num,address:addr,neighborhood:d.neighborhood||"",city:d.city||"Anápolis",zipcode:d.postal||"",observation:"",kind:o.kind==="pickup"?"pickup":"delivery",packageLocator:String(o.packageLocator||"").trim(),packages,lat,lng,status:"pending",sourceIndexes:[],originalIndex:null,priority:o.order==="first"?"first":o.order==="last"?"last":"normal"};
 const pend=routePending();
 let at;
 if(o.order==="first"){at=activeRoute.stops.findIndex(s=>s.status==="pending");if(at<0)at=activeRoute.stops.length;}
 else if(o.order==="last"){at=activeRoute.stops.length;}
 else{let from=routeCurrentPosition||activeRoute.start,best=0,bestCost=Infinity;
  for(let i=0;i<=pend.length;i++){
   const a=i===0?from:{lat:pend[i-1].lat,lng:pend[i-1].lng},n=pend[i];
   const cost=routeDistance(a,stop)+(n?routeDistance(stop,n)-routeDistance(a,n):0);
   if(cost<bestCost){bestCost=cost;best=i;}
  }
  at=pend[best]?activeRoute.stops.indexOf(pend[best]):activeRoute.stops.length;}
 activeRoute.stops.splice(at,0,stop);
 activeRoute.geometry=[];activeRoute.currentLeg=null;activeRoute.currentLegFor=null;activeRoute.currentLegGeometry=null;activeRoute.instructions=[];
 for(let k=0;k<packages;k++)stops.push({stop:num,address:addr,neighborhood:d.neighborhood||"",city:d.city||"Anápolis",observation:"",values:["","",num,"",addr,d.neighborhood||"",d.city||"Anápolis",d.postal||"",lat,lng],_lat:lat,_lng:lng});
 routeSave();save();routeRender();routeDraw();
}
const foot=document.querySelector(".route-footer-actions");
if(foot){const b=document.createElement("button");b.type="button";b.className="secondary route-wide";b.textContent="+ Adicionar parada à rota";b.onclick=addStopSheet;foot.prepend(b);}
if($("rebuildRoute"))$("rebuildRoute").textContent="Otimizar paradas pendentes";
rebind("rebuildRoute",openOptimizeModal);
/* Otimizar rota com progresso e economia (estilo Circuit): mostra as etapas,
   calcula a economia e só então aplica a nova ordem; Refinar abre a
   configuração da rota, Confirmar mantém o resultado. */
async function openOptimizeModal(){
 if(!activeRoute||!routePending().length){alert("Não há paradas pendentes para otimizar.");return;}
 const before=eta(),fmtKm=v=>v.toFixed(1).replace(".",",");
 let panel=null,closePanel=null,bar=null,stepLabel=null;
 const close=sheet("Otimizando a rota",(sh,closeFn)=>{
  panel=sh;closePanel=closeFn;
  const prog=document.createElement("div");prog.className="route-opt-progress";bar=document.createElement("span");prog.append(bar);
  stepLabel=document.createElement("p");stepLabel.className="hint route-opt-step";stepLabel.textContent="Analisando suas paradas...";
  sh.append(prog,stepLabel);bar.style.width="8%";
 });
 let i=0;
 const steps=["Analisando suas paradas...","Consultando a melhor sequência...","Calculando distâncias e tempos...","Preparando sua rota..."];
 const timer=setInterval(()=>{
  if(!panel||!document.body.contains(panel)){clearInterval(timer);return;}
  i=Math.min(i+1,steps.length-1);stepLabel.textContent=mapboxToken()?"Mapbox: "+steps[i]:steps[i];bar.style.width=Math.min(90,8+(i+1)*20)+"%";
 },500);
 try{
  const computed=typeof routeComputeOptimizedOrder==="function"?await routeComputeOptimizedOrder():null;
  clearInterval(timer);
  if(!panel||!document.body.contains(panel))return;
  if(!computed||!computed.ordered.length){closePanel?.();alert("Não foi possível otimizar agora.");return;}
  const after=etaForOrder(computed.ordered),kmSaved=before.km-after.km,minSaved=Math.round((before.end-after.end)/60000);
  const improved=computed.source==="Mapbox Optimization"||kmSaved>0.05||minSaved>0;
  bar.style.width="100%";
  if(improved){
   if(typeof routeApplyOptimizedOrder==="function")routeApplyOptimizedOrder(computed.ordered);
   showRouteToast(computed.source==="Mapbox Optimization"?"Sequência otimizada pelo Mapbox":"Economizou "+fmtKm(kmSaved)+" km, "+Math.max(0,minSaved)+" min");
  }else showRouteToast("A ordem já estava otimizada");
  panel.replaceChildren();
  const summary=document.createElement("p");summary.className="route-opt-summary";
  summary.textContent=dur(Math.max(0,after.end-Date.now()))+" • "+computed.ordered.length+(computed.ordered.length===1?" parada":" paradas")+" • "+fmtKm(after.km)+" km • "+computed.source;
  const foot=document.createElement("div");foot.className="route-edit-footer";
  const refine=document.createElement("button");refine.type="button";refine.className="route-edit-cancel";refine.textContent="Refinar";
  const confirm=document.createElement("button");confirm.type="button";confirm.className="route-edit-save";confirm.textContent="Confirmar";
  refine.onclick=()=>{closePanel();openRouteConfigSheet();};confirm.onclick=closePanel;
  foot.append(refine,confirm);panel.append(summary,foot);
 }catch(error){
  clearInterval(timer);
  if(panel&&document.body.contains(panel)){panel.replaceChildren();const message=document.createElement("p");message.className="hint";message.textContent=error.message||"Não foi possível otimizar a rota.";const done=document.createElement("button");done.type="button";done.className="route-edit-save";done.textContent="Fechar";done.onclick=closePanel;panel.append(message,done);}
 }
}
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
   const stopNo=document.createElement("strong");stopNo.className="load-stop-number";stopNo.textContent="PARADA "+(String(s.stopNumber||"").trim()||"SEM NÚMERO");
   const n=document.createElement("strong");n.textContent=(i+1)+"º a carregar — "+s.address;
   const d=document.createElement("small");d.textContent=(s.neighborhood?s.neighborhood+" • ":"")+s.packages+" pacote(s)";
   tx.append(stopNo,n,d);row.append(cb,tx);list.append(row);
  });
  sh.append(list);update();
  const done=document.createElement("button");done.type="button";done.className="route-edit-save";done.textContent="Concluir";done.style.marginTop="12px";done.onclick=close;sh.append(done);
 });
};
/* ---------- Criar rota (nome, data, reutilizar paradas) ---------- */
function historyRouteItems(){
 try{return JSON.parse(localStorage.getItem("shopeeRouteHistory")||"[]")||[]}catch(_){return[]}
}
function openReuseStopsPicker(onPick){
 const items=historyRouteItems();
 sheet("Copiar paradas de uma rota anterior",(sh,close)=>{
  if(!items.length){const p=document.createElement("p");p.className="hint";p.textContent="Nenhuma rota no histórico ainda.";sh.append(p);return;}
  items.forEach(item=>{
   const stops=(item.routeSnapshot?.stops||[]).filter(s=>Number.isFinite(Number(s.lat))&&Number.isFinite(Number(s.lng)));
   const b=document.createElement("button");b.type="button";b.className="route-edit-option";
   const d=new Date(item.createdAt||item.finishedAt);
   b.textContent=(item.name||d.toLocaleDateString("pt-BR",{weekday:"long"}))+" • "+(Number.isNaN(d.getTime())?"":d.toLocaleDateString("pt-BR",{day:"2-digit",month:"short"}))+" • "+stops.length+" paradas";
   b.disabled=!stops.length;
   b.onclick=()=>{close();onPick(stops,item);};
   sh.append(b);
  });
 });
}
/* Copia as paradas de uma rota anterior para a lista de pacotes aguardando
   (mesmo formato usado ao adicionar uma parada manualmente). */
function copyStopsIntoDraft(snapshotStops){
 let added=0;
 (snapshotStops||[]).forEach(s=>{
  const num=String(s.stopNumber||window.shopeeNextStopNumber());
  const count=Math.max(1,Number(s.packages)||1);
  for(let k=0;k<count;k++)stops.push({stop:num,address:s.address||"",neighborhood:s.neighborhood||"",city:s.city||"Anápolis",observation:s.observation||"",values:["","",num,"",s.address||"",s.neighborhood||"",s.city||"Anápolis",s.zipcode||"",s.lat,s.lng],_lat:s.lat,_lng:s.lng});
  added+=count;
 });
 save();
 return added;
}
function openCreateRouteSheet(){
 sheet("Criar rota",(sh,close)=>{
  const nameLabel=document.createElement("label");nameLabel.textContent="Nome da rota (opcional)";
  const nameInput=document.createElement("input");nameInput.className="route-edit-input";nameInput.placeholder="Ex.: domingo";
  const dateLabel=document.createElement("label");dateLabel.textContent="Selecione a data";
  const dateRow=document.createElement("div");dateRow.className="route-seg route-seg-3";
  const dateInput=document.createElement("input");dateInput.type="date";dateInput.className="route-edit-input";dateInput.hidden=true;
  let dateChoice="today";
  const dateBtns=[["today","Hoje"],["tomorrow","Amanhã"],["custom","Escolher data"]].map(([v,t])=>{const b=document.createElement("button");b.type="button";b.className="route-seg-btn"+(v==="today"?" chosen":"");b.textContent=t;b.onclick=()=>{dateChoice=v;dateBtns.forEach(x=>x.classList.toggle("chosen",x===b));dateInput.hidden=v!=="custom";};dateRow.append(b);return b;});
  const reuseLabel=document.createElement("label");reuseLabel.textContent="Opções de início rápido";
  const reuseBtn=document.createElement("button");reuseBtn.type="button";reuseBtn.className="route-edit-option";reuseBtn.textContent="Reutilizar paradas anteriores";
  const reuseInfo=document.createElement("p");reuseInfo.className="hint";reuseInfo.hidden=true;
  let reuseStops=null,reuseName="";
  reuseBtn.onclick=()=>{openReuseStopsPicker((snapshotStops,item)=>{reuseStops=snapshotStops;reuseName=item.name||"";reuseInfo.hidden=false;reuseInfo.textContent=snapshotStops.length+" parada(s) da rota "+(item.name||"anterior")+" serão copiadas.";});};
  const foot=document.createElement("div");foot.className="route-edit-footer";
  const cancel=document.createElement("button");cancel.type="button";cancel.className="route-edit-cancel";cancel.textContent="Cancelar";
  const confirm=document.createElement("button");confirm.type="button";confirm.className="route-edit-save";confirm.textContent="Confirmar";
  cancel.onclick=close;
  confirm.onclick=()=>{
   const name=nameInput.value.trim();
   const d=new Date();let routeDate;
   if(dateChoice==="tomorrow"){d.setDate(d.getDate()+1);routeDate=d.toISOString().slice(0,10);}
   else if(dateChoice==="custom"&&dateInput.value){routeDate=dateInput.value;}
   else{routeDate=d.toISOString().slice(0,10);}
   try{localStorage.setItem("gamaRouteDraft",JSON.stringify({name:name||"",routeDate}));}catch(_){}
   close();
   if(typeof window.gamaRouteBeginNewRoute==="function")window.gamaRouteBeginNewRoute();
   if(reuseStops?.length){const added=copyStopsIntoDraft(reuseStops);showRouteToast(added+" parada(s) copiada(s)"+(reuseName?" da rota "+reuseName:""));if(typeof render==="function")render();}
   if(typeof window.gamaRouteShowAddScreen==="function")window.gamaRouteShowAddScreen("manual");
  };
  foot.append(cancel,confirm);
  sh.append(nameLabel,nameInput,dateLabel,dateRow,dateInput,reuseLabel,reuseBtn,reuseInfo,foot);
 });
}
window.gamaRouteOpenCreateRoute=openCreateRouteSheet;
/* ---------- Configurar rota (início, destino, pausa) ---------- */
function refreshRouteConfig(){
 const box=$("routeConfig");if(!box)return;
 if(!activeRoute){box.hidden=true;return;}
 box.hidden=false;
 const startVal=$("routeConfigStartValue"),endTitle=$("routeConfigEndTitle"),endVal=$("routeConfigEndValue"),pauseTitle=$("routeConfigPauseTitle"),pauseVal=$("routeConfigPauseValue");
 const startStop=activeRoute.startStopId?activeRoute.stops.find(s=>s.id===activeRoute.startStopId):null;
 if(startVal)startVal.textContent=startStop?("Começar por: "+startStop.address):"Use a posição do GPS ao otimizar";
 const endStop=activeRoute.endStopId?activeRoute.stops.find(s=>s.id===activeRoute.endStopId):null;
 if(endTitle)endTitle.textContent=endStop?("Destino: "+endStop.address):"Nenhum destino";
 if(endVal)endVal.textContent=endStop?(activeRoute.endTime?("Terminar até "+activeRoute.endTime):"Última parada da rota"):"Toque para definir o destino e horário de término";
 const pause=activeRoute.pause;
 if(pauseTitle)pauseTitle.textContent=pause?("Pausa de "+pause.minutes+" min"):"Sem pausa";
 if(pauseVal)pauseVal.textContent=pause?("Agendada para "+pause.time):"Toque para agendar uma pausa";
}
window.refreshRouteConfig=refreshRouteConfig;
function openRouteConfigSheet(){
 if(!activeRoute)return;
 const pend=routePending();
 sheet("Configurar rota",(sh,close)=>{
  const startLabel=document.createElement("label");startLabel.textContent="Iniciar no local atual";
  const startRow=document.createElement("div");startRow.className="route-seg";
  let startMode=activeRoute.startMode||"gps";
  const sg=document.createElement("button");sg.type="button";sg.className="route-seg-btn"+(startMode==="gps"?" chosen":"");sg.textContent="Local atual (GPS)";
  const ss=document.createElement("button");ss.type="button";ss.className="route-seg-btn"+(startMode==="stop"?" chosen":"");ss.textContent="Escolher parada";
  const startSelect=document.createElement("select");startSelect.className="route-edit-input";startSelect.hidden=startMode!=="stop";
  sg.onclick=()=>{startMode="gps";sg.classList.add("chosen");ss.classList.remove("chosen");startSelect.hidden=true;};
  ss.onclick=()=>{startMode="stop";ss.classList.add("chosen");sg.classList.remove("chosen");startSelect.hidden=false;};
  startRow.append(sg,ss);
  pend.forEach(s=>{const o=document.createElement("option");o.value=s.id;o.textContent=(s.stopNumber||"")+" — "+s.address;startSelect.append(o);});
  if(activeRoute.startStopId)startSelect.value=activeRoute.startStopId;
  const endLabel=document.createElement("label");endLabel.textContent="Destino (parada final)";
  const endSelect=document.createElement("select");endSelect.className="route-edit-input";
  const endEmpty=document.createElement("option");endEmpty.value="";endEmpty.textContent="Sem destino definido";endSelect.append(endEmpty);
  pend.forEach(s=>{const o=document.createElement("option");o.value=s.id;o.textContent=(s.stopNumber||"")+" — "+s.address;endSelect.append(o);});
  if(activeRoute.endStopId)endSelect.value=activeRoute.endStopId;
  const endTimeLabel=document.createElement("label");endTimeLabel.textContent="Horário de término (opcional)";
  const endTime=document.createElement("input");endTime.type="time";endTime.className="route-edit-input";endTime.value=activeRoute.endTime||"";
  const pauseLabel=document.createElement("label");pauseLabel.textContent="Pausa";
  const pauseRow=document.createElement("div");pauseRow.className="route-seg";
  const pauseTime=document.createElement("input");pauseTime.type="time";pauseTime.className="route-edit-input";pauseTime.value=activeRoute.pause?.time||"";
  const pauseMin=document.createElement("select");pauseMin.className="route-edit-input";
  [15,30,45,60].forEach(m=>{const o=document.createElement("option");o.value=String(m);o.textContent=m+" min";pauseMin.append(o);});
  pauseMin.value=String(activeRoute.pause?.minutes||30);
  pauseRow.append(pauseTime,pauseMin);
  const noPause=document.createElement("button");noPause.type="button";noPause.className="route-edit-option";noPause.textContent="Sem pausa";
  noPause.onclick=()=>{pauseTime.value="";};
  const foot=document.createElement("div");foot.className="route-edit-footer";
  const cancel=document.createElement("button");cancel.type="button";cancel.className="route-edit-cancel";cancel.textContent="Cancelar";
  const apply=document.createElement("button");apply.type="button";apply.className="route-edit-save";apply.textContent="Aplicar";
  cancel.onclick=close;
  apply.onclick=()=>{
   const pause=pauseTime.value?{time:pauseTime.value,minutes:Number(pauseMin.value)||30}:null;
   if(typeof window.routeApplyRouteConfig==="function")window.routeApplyRouteConfig({startMode,startStopId:startMode==="stop"?startSelect.value:"",endStopId:endSelect.value,endTime:endTime.value,pause});
   close();
  };
  foot.append(cancel,apply);
  sh.append(startLabel,startRow,startSelect,endLabel,endSelect,endTimeLabel,endTime,pauseLabel,pauseRow,noPause,foot);
 });
}
window.gamaRouteOpenConfig=openRouteConfigSheet;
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
  mk("＋ Criar rota",()=>{if(typeof window.gamaRouteOpenCreateRoute==="function")window.gamaRouteOpenCreateRoute();});
  mk("Importar planilha",()=>{if(typeof window.gamaRouteShowAddScreen==="function")window.gamaRouteShowAddScreen("import");});
  mk("Adicionar pacote",()=>{if(typeof window.gamaRouteShowAddScreen==="function")window.gamaRouteShowAddScreen("manual");});
  mk("Adicionar parada à rota",()=>{if(typeof activeRoute!=="undefined"&&activeRoute)addStopSheet();else if(typeof window.gamaRouteShowAddScreen==="function")window.gamaRouteShowAddScreen("manual");});
  if(typeof activeRoute!=="undefined"&&activeRoute)mk("Configurar rota",()=>{openRouteConfigSheet();});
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
 const imp=$("routeEmptyImport"),add=$("routeEmptyAdd"),prep=$("routeEmptyPrepare"),copy=$("routeEmptyCopy");
 if(imp&&!imp.dataset.bound){imp.dataset.bound="true";imp.onclick=()=>{if(typeof window.gamaRouteShowAddScreen==="function")window.gamaRouteShowAddScreen("import");};}
 if(add&&!add.dataset.bound){add.dataset.bound="true";add.onclick=()=>{if(typeof window.gamaRouteShowAddScreen==="function")window.gamaRouteShowAddScreen("manual");};}
 if(prep&&!prep.dataset.bound){prep.dataset.bound="true";prep.onclick=async()=>{try{await routePrepare();}catch(_){}if(typeof activeRoute==="undefined"||!activeRoute){if(typeof window.gamaRouteShowAddScreen==="function")window.gamaRouteShowAddScreen("import");}};}
 if(copy&&!copy.dataset.bound){copy.dataset.bound="true";copy.onclick=()=>{openReuseStopsPicker((snapshotStops,item)=>{const added=copyStopsIntoDraft(snapshotStops);showRouteToast(added+" parada(s) copiada(s)"+(item?.name?" da rota "+item.name:""));if(typeof render==="function")render();if(typeof window.refreshRouteHomeState==="function")window.refreshRouteHomeState();});};}
})();
const fmt=t=>new Date(t).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"});
function dur(ms){const m=Math.round(ms/60000);return m<60?m+" min":Math.floor(m/60)+"h"+String(m%60).padStart(2,"0");}
function etaForOrder(list){
 /* Velocidade média e tempo na parada seguem as Configurações (tipo de veículo
    e tempo médio na parada); o fator 1,35 corrige a distância em linha reta. */
 const speed=(typeof window.gamaRouteVehicleSpeed==="function"?window.gamaRouteVehicleSpeed():6.9)||6.9;
 const stopMs=(typeof window.gamaRouteStopMinutes==="function"?window.gamaRouteStopMinutes():2)*60000;
 let p=routeCurrentPosition||activeRoute.start,t=Date.now(),m=0;const map={};
 /* Pausa agendada (Configurar rota): soma a duração uma vez, quando o horário
    previsto passa do horário da pausa. */
 let pauseAt=null,pauseMs=0,pauseApplied=false;
 if(activeRoute.pause&&activeRoute.pause.time&&activeRoute.pause.minutes){
  const parts=String(activeRoute.pause.time).split(":");const h=Number(parts[0]),mi=Number(parts[1]);
  if(Number.isFinite(h)&&Number.isFinite(mi)){const d=new Date(t);d.setHours(h,mi,0,0);pauseAt=d.getTime();pauseMs=Number(activeRoute.pause.minutes)*60000;}
 }
 (list||[]).forEach(s=>{const d=routeDistance(p,s)*1.35;m+=d;t+=d/speed*1000+stopMs;if(pauseAt!==null&&!pauseApplied&&t>=pauseAt){t+=pauseMs;pauseApplied=true;}map[s.id]=t;p={lat:s.lat,lng:s.lng};});
 return {map,km:m/1000,end:t};
}
function eta(){return etaForOrder(routePending());}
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
 refreshRouteConfig();
 if(!activeRoute)return;
 const e=eta(),rows=listEl.children;
 activeRoute.stops.forEach((s,i)=>{
  const etaEl=rows[i]?.querySelector(".route-stop-eta");
  if(etaEl)etaEl.textContent=e.map[s.id]?fmt(e.map[s.id]):"";
 });
 /* (v182) Linha abaixo do título como na referência: "🚩 {término} • N
    paradas • X km", com o mesmo cálculo de ETA/distância da lista. Sem
    paradas pendentes, sem inventar horário: só "N paradas • X km" (distância
    total da rota). */
 if(routePending().length){
  $("routeSummary").textContent="🚩 "+fmt(e.end)+" • "+activeRoute.stops.length+" paradas • "+e.km.toFixed(1).replace(".",",")+" km";
  const pill=$("routeFinishPill");
  if(pill){pill.hidden=false;pill.textContent="⚑ "+fmt(e.end);}
 }else if(activeRoute.stops.length){
  const all=etaForOrder(activeRoute.stops);
  $("routeSummary").textContent=activeRoute.stops.length+" paradas • "+all.km.toFixed(1).replace(".",",")+" km";
  const pill=$("routeFinishPill");if(pill)pill.hidden=true;
 }else{
  const pill=$("routeFinishPill");if(pill)pill.hidden=true;
 }
 const loadBtn2=$("routeLoadVehicle");
 if(loadBtn2){const st=activeRoute.loadCheck||{};const done=activeRoute.stops.filter(s=>st[s.id]).length;loadBtn2.textContent=done&&done===activeRoute.stops.length?"✓ Veículo carregado":"▣ Carregar veículo"+(done?" ("+done+"/"+activeRoute.stops.length+")":"");}
 /* (v184) Cabeçalho do cartão: "PARADA {stopNumber} • CHEGADA HH:MM" à
    esquerda e "ordem {pos} de {total}" à direita (routeSetStopHeader, em
    app.js; sem ETA, só "PARADA {n}"). */
 const cur=routeCurrentStop();if(cur){const curPos=activeRoute.stops.findIndex(s=>s.id===cur.id)+1;const curEta=e.map[cur.id];const mainTxt="PARADA "+(cur.stopNumber||curPos)+(curEta?" • CHEGADA "+fmt(curEta):"");const ordTxt="ordem "+curPos+" de "+activeRoute.stops.length;if(typeof window.gamaRouteSetStopHeader==="function")window.gamaRouteSetStopHeader(mainTxt,ordTxt);else{const el=$("routeStopPosition");if(el){const m=el.querySelector(".route-stop-main"),o=el.querySelector(".route-stop-order");if(m&&o){m.textContent=mainTxt;o.textContent=ordTxt;}else el.textContent=mainTxt+"  •  "+ordTxt;}}}
 else if(!window.historyView){const screen=$("routeScreen");if(screen&&!screen.classList.contains("navigation-fullscreen"))screen.classList.remove("route-show-stop");}
 routeSyncSheetNavButtons();
 applyFilter();drag();
};
/* Folha inferior da lista (v173, mini na v174): estados mini/peek/half/full.
   Toque na alça recolhe tudo (mini: só alça e busca) ou volta ao estado
   anterior; arrastar encaixa no estado mais próximo. O estado é lembrado; o
   padrão é half (metade da tela). */
const SHEET_STATES=["mini","peek","half","full"];
const SHEET_KEY="gamaRouteSheetState";
let sheetLastOpen="half";
function routeSheetState(){
 const screen=$("routeScreen");
 if(!screen)return "half";
 return SHEET_STATES.find(s=>screen.classList.contains("sheet-"+s))||"half";
}
function routeSetSheetState(state,persist){
 const screen=$("routeScreen"),sheet=$("routeSheet");
 if(!screen||!sheet)return;
 const next=SHEET_STATES.includes(state)?state:"half";
 SHEET_STATES.forEach(s=>screen.classList.toggle("sheet-"+s,s===next));
 sheet.style.height="";sheet.style.transition="";
 const handle=$("routeListSheetHandle");
 if(handle)handle.setAttribute("aria-expanded",String(next!=="mini"));
 if(next!=="mini")sheetLastOpen=next;
 if(persist!==false){try{localStorage.setItem(SHEET_KEY,next);}catch(_){}}
 /* O mapa cresce/diminui com a folha: avisa o Leaflet depois da transição
    (250ms) para os tiles cobrirem a área nova em vez de ficar cinza — era o
    retângulo cinza no meio do mapa no print da v173. */
 setTimeout(()=>{try{if(typeof window!=="undefined"&&typeof window.gamaRouteInvalidateMap==="function")window.gamaRouteInvalidateMap();}catch(_){}},280);
}
window.gamaRouteSheetSetState=routeSetSheetState;
window.gamaRouteSheetState=routeSheetState;
/* Botões Iniciar/Pausar da folha inferior (v173): espelham os do cartão. */
function routeSyncSheetNavButtons(){
 const start=$("routeSheetStartNavigation"),pause=$("routeSheetPauseNavigation");
 if(!start||!pause)return;
 const cur=typeof routeCurrentStop==="function"?routeCurrentStop():null;
 const navigating=typeof routeNavigating!=="undefined"&&routeNavigating;
 start.disabled=!cur||navigating;
 pause.disabled=!navigating;
}
window.gamaRouteSyncSheetNavButtons=routeSyncSheetNavButtons;
function routeInstallRouteSheet(){
 const screen=$("routeScreen"),sheet=$("routeSheet"),handle=$("routeListSheetHandle");
 if(!screen||!sheet)return;
 let saved="half";
 try{saved=localStorage.getItem(SHEET_KEY)||"half";}catch(_){}
 routeSetSheetState(saved,false);
 if(handle&&!handle.dataset.bound){
  handle.dataset.bound="true";
  let startY=0,moved=0,dragging=false,startH=0;
  const viewH=()=>(typeof window!=="undefined"&&window.innerHeight)||800;
  const snap=()=>{
   const current=routeSheetState();
   const order=SHEET_STATES.indexOf(current);
   let next=current;
   if(moved>40)next=SHEET_STATES[Math.max(0,order-1)];
   else if(moved<-40)next=SHEET_STATES[Math.min(SHEET_STATES.length-1,order+1)];
   routeSetSheetState(next);
  };
  handle.addEventListener("pointerdown",event=>{startY=event.clientY;moved=0;dragging=true;startH=sheet.getBoundingClientRect?sheet.getBoundingClientRect().height:0;if(startH>0)sheet.style.transition="none";handle.setPointerCapture?.(event.pointerId);});
  handle.addEventListener("pointermove",event=>{if(!dragging||startH<=0)return;moved=event.clientY-startY;sheet.style.height=Math.max(116,Math.min(viewH()-100,startH-moved))+"px";});
  const finish=()=>{if(!dragging)return;dragging=false;sheet.style.height="";sheet.style.transition="";snap();};
  handle.addEventListener("pointerup",finish);
  handle.addEventListener("pointercancel",finish);
  handle.addEventListener("click",()=>{if(Math.abs(moved)<12){const cur=routeSheetState();routeSetSheetState(cur==="mini"?sheetLastOpen:"mini");}});
 }
 const startBtn=$("routeSheetStartNavigation");
 if(startBtn&&!startBtn.dataset.bound){startBtn.dataset.bound="true";startBtn.addEventListener("click",()=>routeStartNavigation());}
 const pauseBtn=$("routeSheetPauseNavigation");
 if(pauseBtn&&!pauseBtn.dataset.bound){pauseBtn.dataset.bound="true";pauseBtn.addEventListener("click",()=>routePauseNavigation());}
 routeSyncSheetNavButtons();
 /* Girar a tela ou redimensionar muda a área visível do mapa: recalcula os
    tiles (v174). Ligado uma só vez. */
 if(typeof window!=="undefined"&&!window.__gamaRouteSheetResizeBound){
  window.__gamaRouteSheetResizeBound=true;
  let resizeTimer=null;
  const onResize=()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>{try{const sc=$("routeScreen");if(sc&&!sc.classList.contains("hidden")&&typeof window.gamaRouteInvalidateMap==="function")window.gamaRouteInvalidateMap();}catch(_){}},200);};
  window.addEventListener("resize",onResize);
  window.addEventListener("orientationchange",onResize);
 }
}
routeInstallRouteSheet();
if(activeRoute&&!$("routeScreen").classList.contains("hidden"))routeRender();
["routeConfigStart","routeConfigEnd","routeConfigPause"].forEach(id=>{const b=$(id);if(b&&!b.dataset.bound){b.dataset.bound="true";b.onclick=()=>openRouteConfigSheet();}});
window.shopeeSheet=sheet;window.shopeeNextStopNumber=nextNumber;window.shopeeEta=eta;window.shopeeEtaForOrder=etaForOrder;window.shopeeInsertStop=insertStop;window.shopeeOpenOptimize=openOptimizeModal;
})();
