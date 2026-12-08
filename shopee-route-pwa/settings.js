/* Gama Route — tela de Configurações e preferências (estilo Circuit).
   Carregar DEPOIS de circuit.js (usa window.shopeeSheet) e de extras.js.
   As preferências ficam em localStorage ("gamaRouteSettings") e são lidas
   por app.js/circuit.js no momento do uso. */
(()=>{
"use strict";
const $=id=>document.getElementById(id);
const KEY="gamaRouteSettings";
const MAPBOX_TOKEN_KEY="gamaRouteMapboxPublicToken";
const DEFAULTS={navApp:"ask",stopSide:"any",stopMinutes:2,vehicle:"scooter",avoidTolls:false,stopIdMode:"both",navBalloon:true,theme:"light"};
let cache=null;
function load(){
 if(cache)return cache;
 try{cache={...DEFAULTS,...(JSON.parse(localStorage.getItem(KEY)||"null")||{})};}catch(_){cache={...DEFAULTS};}
 return cache;
}
function save(){
 try{localStorage.setItem(KEY,JSON.stringify(cache));}catch(_){}
}
window.gamaRouteSettings={
 get(){return {...load()};},
 set(patch){Object.assign(load(),patch||{});save();refreshSettingsUI();return {...cache};}
};
const NAV_APP_LABELS={ask:"Perguntar sempre",google:"Google Maps",waze:"Waze",internal:"Navegação do Gama Route"};
const STOP_SIDE_LABELS={any:"Qualquer lado do veículo",right:"Lado direito",left:"Lado esquerdo"};
const VEHICLE_LABELS={scooter:"Scooter",car:"Carro",motorcycle:"Moto",bicycle:"Bicicleta",walk:"A pé"};
const STOP_ID_LABELS={both:"Clássico e Por ordem de rota",classic:"Clássico",order:"Por ordem de rota"};
function applyTheme(){
 const theme=load().theme==="dark"?"dark":"light";
 document.documentElement.dataset.theme=theme;
 const meta=document.querySelector('meta[name="theme-color"]');
 if(meta)meta.setAttribute("content",theme==="dark"?"#0b1220":"#1874ff");
}
function refreshSettingsUI(){
 const s=load();
 const set=(id,text)=>{const el=$(id);if(el)el.textContent=text;};
 set("setNavAppValue",NAV_APP_LABELS[s.navApp]||NAV_APP_LABELS.ask);
 set("setStopSideValue",STOP_SIDE_LABELS[s.stopSide]||STOP_SIDE_LABELS.any);
 set("setStopMinutesValue",s.stopMinutes+" min");
 set("setVehicleValue",VEHICLE_LABELS[s.vehicle]||VEHICLE_LABELS.scooter);
 set("setStopIdValue",STOP_ID_LABELS[s.stopIdMode]||STOP_ID_LABELS.both);
 set("setThemeValue",s.theme==="dark"?"Escuro":"Claro");
 const tollsOk=s.vehicle==="car"||s.vehicle==="motorcycle";
 const tollsBtn=$("setAvoidTolls");
 if(tollsBtn){
  tollsBtn.disabled=!tollsOk;
  tollsBtn.setAttribute("aria-checked",String(!!s.avoidTolls&&tollsOk));
  tollsBtn.classList.toggle("on",!!s.avoidTolls&&tollsOk);
 }
 set("setAvoidTollsValue",tollsOk?(s.avoidTolls?"Evitar pedágios no cálculo da rota":"Pedágios permitidos"):"Indisponível para este tipo de veículo");
 const title=$("setAvoidTollsTitle");if(title)title.style.opacity=tollsOk?"1":".45";
 const balloon=$("setNavBalloon");
 if(balloon){balloon.setAttribute("aria-checked",String(s.navBalloon!==false));balloon.classList.toggle("on",s.navBalloon!==false);}
 const tokenInput=$("mapboxPublicToken"),token=localStorage.getItem(MAPBOX_TOKEN_KEY)||"";
 if(tokenInput&&document.activeElement!==tokenInput)tokenInput.value=token;
 const mapboxStatus=$("mapboxTokenStatus");
 if(mapboxStatus)mapboxStatus.textContent=token?"Token público Mapbox salvo neste aparelho. O mapa usa Mapbox Streets.":"Cole um token público pk... para ativar o mapa Mapbox gratuito de teste.";
 applyTheme();
}
function optionSheet(title,options,current,onPick,note){
 if(typeof window.shopeeSheet!=="function")return;
 window.shopeeSheet(title,(sh,close)=>{
  if(note){const p=document.createElement("p");p.className="hint";p.textContent=note;sh.append(p);}
  options.forEach(([value,label])=>{
   const b=document.createElement("button");b.type="button";b.className="route-edit-option"+(value===current?" chosen":"");b.textContent=label;
   b.onclick=()=>{onPick(value);close();};
   sh.append(b);
  });
 });
}
function infoSheet(title,lines){
 if(typeof window.shopeeSheet!=="function")return;
 window.shopeeSheet(title,(sh,close)=>{
  lines.forEach(text=>{const p=document.createElement("p");p.className="hint";p.textContent=text;sh.append(p);});
  const b=document.createElement("button");b.type="button";b.className="route-edit-save";b.textContent="Fechar";b.onclick=close;sh.append(b);
 });
}
let settingsReturnTo="main";
window.gamaRouteOpenSettings=function(){
 const screen=$("settingsScreen");if(!screen)return;
 settingsReturnTo=($("routeScreen")&&!$("routeScreen").classList.contains("hidden"))?"route":"main";
 document.querySelector("main")?.classList.add("hidden");
 $("routeScreen")?.classList.add("hidden");
 refreshSettingsUI();
 screen.classList.remove("hidden");
 window.scrollTo(0,0);
 try{if(!history.state||history.state.shopeeRoute!=="settings")history.pushState({shopeeRoute:"settings"},"","#settings");}catch(_){}
};
window.gamaRouteCloseSettings=function(useHistory=true){
 const screen=$("settingsScreen");if(!screen||screen.classList.contains("hidden"))return;
 screen.classList.add("hidden");
 if(settingsReturnTo==="route"){
  $("routeScreen")?.classList.remove("hidden");
  document.querySelector("main")?.classList.add("hidden");
  document.body.classList.add("route-home");
  if(typeof window.refreshRouteHomeState==="function")window.refreshRouteHomeState();
  if(typeof window.gamaRouteEnsureRouteMap==="function")window.gamaRouteEnsureRouteMap();
 }else{
  document.querySelector("main")?.classList.remove("hidden");
  document.body.classList.remove("route-home");
 }
 if(useHistory&&history.state&&history.state.shopeeRoute==="settings"){
  window.__gamaRouteSettingsClosingFromBack=true;
  try{history.back();}catch(_){}
 }
};
$("closeSettings")?.addEventListener("click",()=>window.gamaRouteCloseSettings(true));
$("saveMapboxToken")?.addEventListener("click",async()=>{
 const input=$("mapboxPublicToken"),status=$("mapboxTokenStatus"),button=$("saveMapboxToken"),value=String(input?.value||"").trim();
 if(!value.startsWith("pk.")){if(status){status.textContent="Token inválido. Use o token público que começa com pk.";status.classList.add("bad");}return;}
 button.disabled=true;button.textContent="Testando...";
 if(status){status.textContent="Validando o token com o Mapbox...";status.classList.remove("bad");}
 try{
  const response=await fetch("https://api.mapbox.com/styles/v1/mapbox/streets-v12?access_token="+encodeURIComponent(value));
  if(!response.ok)throw new Error(response.status===401||response.status===403?"O Mapbox recusou o token. Confira se ele é público e está ativo.":"Mapbox respondeu HTTP "+response.status+".");
  localStorage.setItem(MAPBOX_TOKEN_KEY,value);
  window.dispatchEvent(new Event("gama-route-map-token-updated"));
  if(status)status.textContent="Mapbox conectado! O mapa de ruas será usado no Gama Route. Token salvo somente neste aparelho.";
 }catch(error){
  if(status){status.textContent=error.message||"Não foi possível validar o token.";status.classList.add("bad");}
 }finally{button.disabled=false;button.textContent="Salvar e testar";}
});
$("setNavApp")?.addEventListener("click",()=>{
 const s=load();
 optionSheet("App de navegação",[["ask","Perguntar sempre"],["google","Google Maps"],["waze","Waze"],["internal","Navegação do Gama Route"]],s.navApp,v=>window.gamaRouteSettings.set({navApp:v}),"Usado pelo botão Navegar da parada atual e pelo Navegar da lista.");
});
$("setStopSide")?.addEventListener("click",()=>{
 const s=load();
 optionSheet("Lado da parada",[["any","Qualquer lado do veículo"],["right","Lado direito"],["left","Lado esquerdo"]],s.stopSide,v=>window.gamaRouteSettings.set({stopSide:v}),"A preferência fica salva. O cálculo de rota atual não usa o lado da parada.");
});
$("setStopMinutes")?.addEventListener("click",()=>{
 const s=load();
 optionSheet("Tempo médio na parada",[[1,"1 min"],[2,"2 min"],[3,"3 min"],[5,"5 min"]],s.stopMinutes,v=>{window.gamaRouteSettings.set({stopMinutes:v});if(typeof routeRender==="function"&&typeof activeRoute!=="undefined"&&activeRoute)routeRender();},"Usado no cálculo do horário de chegada de cada parada.");
});
$("setVehicle")?.addEventListener("click",()=>{
 const s=load();
 optionSheet("Tipo de veículo",[["scooter","Scooter"],["car","Carro"],["motorcycle","Moto"],["bicycle","Bicicleta"],["walk","A pé"]],s.vehicle,v=>{window.gamaRouteSettings.set({vehicle:v});if(typeof activeRoute!=="undefined"&&activeRoute){activeRoute.geometry=[];if(typeof routeSave==="function")routeSave();if(typeof routeDraw==="function"&&typeof routeMap!=="undefined"&&routeMap)routeDraw();}},"Muda o modo da rota (carro/moto/scooter, bicicleta ou a pé) e a velocidade usada nas estimativas.");
});
$("setAvoidTolls")?.addEventListener("click",()=>{
 const s=load();
 if(s.vehicle!=="car"&&s.vehicle!=="motorcycle")return;
 window.gamaRouteSettings.set({avoidTolls:!s.avoidTolls});
 if(typeof activeRoute!=="undefined"&&activeRoute){activeRoute.geometry=[];if(typeof routeSave==="function")routeSave();if(typeof routeDraw==="function"&&typeof routeMap!=="undefined"&&routeMap)routeDraw();}
});
$("setStopId")?.addEventListener("click",()=>{
 const s=load();
 optionSheet("Parada",[["both","Clássico e Por ordem de rota"],["classic","Clássico"],["order","Por ordem de rota"]],s.stopIdMode,v=>{window.gamaRouteSettings.set({stopIdMode:v});if(typeof routeRender==="function"&&typeof activeRoute!=="undefined"&&activeRoute)routeRender();},"Clássico é o número da parada da Shopee; por ordem é a posição na rota.");
});
$("setNavBalloon")?.addEventListener("click",()=>{
 const s=load();
 window.gamaRouteSettings.set({navBalloon:s.navBalloon===false});
});
$("setTheme")?.addEventListener("click",()=>{
 const s=load();
 optionSheet("Tema",[["light","Claro"],["dark","Escuro"]],s.theme,v=>window.gamaRouteSettings.set({theme:v}));
});
$("setPlan")?.addEventListener("click",()=>{
 infoSheet("Comparar planos",["O Gama Route está incluído na licença do Gama Drive. Não há planos pagos, cobrança ou renovação dentro do aplicativo."]);
});
$("setLicenses")?.addEventListener("click",()=>{
 infoSheet("Licenças",["Leaflet 1.9.4 (BSD-2-Clause) — controles e marcadores do mapa.","Mapbox — mapas, geocodificação e rotas, conforme limites do plano da conta.","ExcelJS 4.4.0 (MIT) — exportação da planilha.","OpenStreetMap — dados cartográficos, © contribuidores do OpenStreetMap.","Geoapify — provedor de reserva quando o Mapbox não estiver configurado."]);
});
refreshSettingsUI();
})();
