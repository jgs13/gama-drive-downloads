const HEADERS = ["AT ID","Sequence","Stop","SPX TN","Destination Address","Bairro","City","Zipcode/Postal code","Latitude","Longitude"];
const $ = id => document.getElementById(id);
/* Escreve no cartão de instrução de navegação, se ele existir (o cartão foi removido da tela; as chamadas continuam seguras). */
function setGuidanceText(id,text){const el=$(id);if(el)el.textContent=text;}
/* Preferências do Gama Route (tela de Configurações, settings.js). Leitura
   defensiva: se o settings.js ainda não carregou, valem os padrões. */
function gamaSettings(){try{return window.gamaRouteSettings?window.gamaRouteSettings.get():{}}catch(_){return{}}}
function gamaVehicleMode(){const v=gamaSettings().vehicle||"scooter";return v==="bicycle"?"bicycle":v==="walk"?"walk":"drive";}
function gamaVehicleSpeed(){const v=gamaSettings().vehicle||"scooter";return v==="walk"?1.4:v==="bicycle"?4.5:v==="car"?8.5:v==="motorcycle"?9.5:6.9;}
function gamaStopMinutes(){const m=Number(gamaSettings().stopMinutes);return Number.isFinite(m)&&m>0?m:2;}
function gamaAvoidTolls(){const s=gamaSettings();return !!s.avoidTolls&&(s.vehicle==="car"||s.vehicle==="motorcycle");}
function gamaStopIdMode(){return gamaSettings().stopIdMode||"both";}
window.gamaRouteVehicleMode=gamaVehicleMode;window.gamaRouteVehicleSpeed=gamaVehicleSpeed;window.gamaRouteStopMinutes=gamaStopMinutes;window.gamaRouteStopIdMode=gamaStopIdMode;
let stops = JSON.parse(localStorage.getItem("shopeeRouteStops") || "[]");
let pendingCandidate = null;
let selectedAddressCandidate = null;
let editingRouteStopOnMap = null;
let editingItems = null;
const MAPBOX_TOKEN_STORAGE="gamaRouteMapboxPublicToken";
let MAPBOX_PUBLIC_TOKEN="";
const mapboxTokenReady=(async()=>{
 try{
  const response=await fetch("/api/mapbox-token",{cache:"no-store"});
  if(!response.ok)throw new Error("Mapbox indisponível neste ambiente (HTTP "+response.status+").");
  const data=await response.json();
  if(!String(data.token||"").startsWith("pk."))throw new Error("Token público Mapbox não configurado.");
  MAPBOX_PUBLIC_TOKEN=data.token;
  window.__GAMA_ROUTE_MAPBOX_TOKEN=data.token;
  window.dispatchEvent(new Event("gama-route-map-token-updated"));
  setMapboxAddressStatus("Mapbox conectado automaticamente. Pesquise o endereço abaixo.");
  return data.token;
 }catch(error){
  console.warn("Mapbox não inicializou:",error);
  setMapboxAddressStatus(error.message||"Mapbox indisponível.",true);
  return "";
 }
})();
function mapboxToken(){return MAPBOX_PUBLIC_TOKEN||window.__GAMA_ROUTE_MAPBOX_TOKEN||localStorage.getItem(MAPBOX_TOKEN_STORAGE)||"";}
function mapboxProfile(){
 const mode=gamaVehicleMode();
 return mode==="walk"?"walking":mode==="bicycle"?"cycling":"driving-traffic";
}
async function mapboxDirections(points,options={}){
 await mapboxTokenReady;
 const token=mapboxToken();
 if(!token)throw new Error("Mapbox não está disponível. Confira a conexão e tente novamente.");
 if(!Array.isArray(points)||points.length<2||points.length>25)throw new Error("O Mapbox aceita de 2 a 25 coordenadas por trecho.");
 const profile=mapboxProfile();
 const coordinates=points.map(p=>Number(p.lng)+","+Number(p.lat)).join(";");
 const params=new URLSearchParams({alternatives:"false",geometries:"geojson",overview:"full",steps:String(!!options.steps),language:"pt",access_token:token});
 if(profile==="driving-traffic")params.set("annotations","duration,distance,congestion");
 if(gamaAvoidTolls()&&profile.startsWith("driving"))params.set("exclude","toll");
 const response=await fetch("https://api.mapbox.com/directions/v5/mapbox/"+profile+"/"+coordinates+"?"+params.toString());
 const data=await response.json().catch(()=>({}));
 if(!response.ok||data.code!=="Ok"||!data.routes?.length)throw new Error("Mapbox não conseguiu calcular a rota: "+(data.message||data.code||("HTTP "+response.status)));
 return data.routes[0];
}
function setMapboxAddressStatus(message,bad=false){
 const el=$("mapboxAddressStatus")||$("mapboxAddressResultsStatus");
 if(el){el.textContent=message;el.classList.toggle("bad",bad);}
}
function mapboxFeatureData(feature){
 const context=feature?.context||[];
 const part=type=>{const item=context.find(x=>String(x.id||"").startsWith(type+"."));return item?.text||"";};
 return {
  number:feature?.address||"",
  street:feature?.text||"",
  neighborhood:part("neighborhood")||part("locality"),
  city:part("place")||part("district")||part("locality")||"Anápolis",
  state:part("region"),
  country:part("country"),
  postal:part("postcode"),
  formatted:feature?.place_name||feature?.text||"",
  lat:Number(feature?.center?.[1]),
  lng:Number(feature?.center?.[0])
 };
}
async function mapboxGeocode(query,{limit=6,reverse=null}={}){
 await mapboxTokenReady;
 const token=mapboxToken();if(!token)throw new Error("Mapbox não está configurado neste Preview.");
 const base="https://api.mapbox.com/geocoding/v5/mapbox.places/";
 const target=reverse?Number(reverse.lng)+","+Number(reverse.lat):encodeURIComponent(query);
 const params=new URLSearchParams({access_token:token,language:"pt",country:"BR",limit:String(limit),types:"address,poi,place,locality,neighborhood"});
 if(!reverse){params.set("autocomplete","true");params.set("proximity",routeCurrentPosition?Number(routeCurrentPosition.lng)+","+Number(routeCurrentPosition.lat):"-48.9530,-16.3281");}
 const response=await fetch(base+target+".json?"+params.toString());
 const data=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(data.message||("Mapbox respondeu HTTP "+response.status));
 return Array.isArray(data.features)?data.features:[];
}
async function fetchMapboxSuggestions(query){
 if(autocompleteCache.has(query))return autocompleteCache.get(query);
 const items=await mapboxGeocode(query,{limit:6});
 autocompleteCache.set(query,items);
 if(autocompleteCache.size>100)autocompleteCache.delete(autocompleteCache.keys().next().value);
 return items;
}
function hideAddressSuggestions(results){results.replaceChildren();results.classList.remove("visible");}
function initializeMapboxAutocomplete(){
 const input=$("mapboxAddressSearch"),results=$("mapboxAddressResults"),voiceButton=$("voiceMapboxSearch");
 if(!input||!results)return;
 input.disabled=false;if(voiceButton)voiceButton.disabled=false;
 input.placeholder="Digite rua, número, bairro ou CEP em Anápolis";
 if(input.dataset.mapboxBound==="true")return;
 input.dataset.mapboxBound="true";
 input.addEventListener("input",()=>{
  selectedAddressCandidate=null;const query=input.value.trim(),requestId=++autocompleteRequestId;
  clearTimeout(autocompleteTimer);if(autocompleteController)autocompleteController.abort();hideAddressSuggestions(results);
  if(query.length<3){setMapboxAddressStatus("Digite pelo menos 3 caracteres para pesquisar.");return;}
  autocompleteTimer=setTimeout(async()=>{
   autocompleteController=new AbortController();
   try{
    setMapboxAddressStatus("Buscando endereços no Mapbox...");
    const suggestions=await fetchMapboxSuggestions(query);
    if(requestId!==autocompleteRequestId)return;
    if(!suggestions.length){setMapboxAddressStatus("Nenhum endereço encontrado. Tente informar rua, número ou CEP.",true);return;}
    suggestions.forEach(feature=>{
     const option=document.createElement("button");option.type="button";option.className="google-address-option";
     const data=mapboxFeatureData(feature);option.textContent=data.formatted||"Endereço sugerido";
     option.addEventListener("click",()=>{
      const center=feature.center||[];
      if(center.length<2){setMapboxAddressStatus("O Mapbox não retornou coordenadas para este endereço.",true);return;}
      $("address").value=data.formatted;$("neighborhood").value=data.neighborhood||"";
      $("address").dispatchEvent(new Event("change",{bubbles:true}));$("neighborhood").dispatchEvent(new Event("change",{bubbles:true}));
      selectedAddressCandidate={_mapbox:true,display_name:data.formatted,_postal:data.postal,_lat:data.lat,_lng:data.lng,_neighborhood:data.neighborhood,_city:data.city,_houseNumberVerified:!!data.number,_requestedHouseNumber:data.number};
      input.value=data.formatted;hideAddressSuggestions(results);
      setMapboxAddressStatus("Endereço selecionado. Confira os dados e toque em Salvar pacote.");
     });
     results.appendChild(option);
    });
    results.classList.add("visible");setMapboxAddressStatus("Selecione o endereço correto na lista.");
   }catch(error){if(requestId===autocompleteRequestId)setMapboxAddressStatus("Falha na pesquisa Mapbox: "+(error.message||error),true);}
  },180);
 });
 input.addEventListener("keydown",event=>{
  if(event.key==="Escape")hideAddressSuggestions(results);
  if(event.key==="Enter"&&results.classList.contains("visible")){const first=results.querySelector("button");if(first){event.preventDefault();first.click();}}
 });
 document.addEventListener("click",event=>{if(!input.parentElement.contains(event.target))hideAddressSuggestions(results);});
}
initializeMapboxAutocomplete();
window.addEventListener("gama-route-map-token-updated",initializeMapboxAutocomplete);
/* Google Maps Places: provedor independente, sem substituir a Geoapify. */
const GOOGLE_KEY_STORAGE="shopeeRouteGoogleMapsKey";
const GOOGLE_MAPS_ENABLED=true; // Integração pronta para receber a chave própria do usuário.
let googlePlacesPromise=null, googleSessionToken=null, googleRequestId=0, googleTimer=null;
function googleMapsKey(){return GOOGLE_MAPS_ENABLED?(localStorage.getItem(GOOGLE_KEY_STORAGE)||""):"";}
function setGoogleMapsStatus(message,bad=false){
 const el=$("googleMapsKeyStatus");if(!el)return;
 el.textContent=message;el.classList.toggle("bad",bad);
}
let googleMapsScriptPromise=null,googleMapsAuthError=null;
window.gm_authFailure=()=>{googleMapsAuthError=new Error("O Google recusou a chave. Confira se a restrição de site inclui "+location.origin+"/*, se o faturamento está ativo e se as APIs necessárias estão autorizadas.");};
function loadGoogleLibrary(library){
 const key=googleMapsKey();
 if(!key)return Promise.reject(new Error("Salve sua chave do Google Maps antes de pesquisar."));
 if(!googleMapsScriptPromise){
  googleMapsScriptPromise=new Promise((resolve,reject)=>{
   if(window.google?.maps?.importLibrary){resolve();return;}
   const script=document.createElement("script");
   const timeout=setTimeout(()=>reject(new Error("O Google Maps demorou demais para responder. Verifique internet, chave e faturamento.")),15000);
   script.src="https://maps.googleapis.com/maps/api/js?key="+encodeURIComponent(key)+"&v=weekly&loading=async";
   script.async=true;script.defer=true;
   script.onload=()=>{clearTimeout(timeout);if(window.google?.maps?.importLibrary)resolve();else reject(new Error("A biblioteca do Google Maps não inicializou."));};
   script.onerror=()=>{clearTimeout(timeout);reject(new Error("Falha ao carregar Google Maps. Confira a chave, as restrições e o faturamento."));};
   document.head.appendChild(script);
  }).catch(error=>{googleMapsScriptPromise=null;throw error;});
 }
 return googleMapsScriptPromise.then(async()=>{
  if(googleMapsAuthError)throw googleMapsAuthError;
  const lib=await Promise.race([
   window.google.maps.importLibrary(library),
   new Promise((_,reject)=>setTimeout(()=>reject(new Error("O Google Maps não liberou a biblioteca "+library+" a tempo. Verifique APIs habilitadas e faturamento.")),15000))
  ]);
  if(googleMapsAuthError)throw googleMapsAuthError;
  return lib;
 });
}
function loadGooglePlaces(){
 if(!googlePlacesPromise)googlePlacesPromise=loadGoogleLibrary("places").catch(error=>{googlePlacesPromise=null;throw error;});
 return googlePlacesPromise;
}
function googleComponent(components,type){
 const item=(components||[]).find(c=>(c.types||[]).includes(type));
 return item?.longText||item?.shortText||"";
}
function initializeGoogleMapsAutocomplete(){
 const input=$("googleMapsAddressSearch"),results=$("googleMapsAddressResults");
 if(!input||!results)return;
 const key=googleMapsKey();
 input.disabled=!key;
 input.placeholder=key?"Digite rua, número, bairro ou CEP em Anápolis":"Salve primeiro sua chave do Google Maps acima";
 if(!key){setGoogleMapsStatus("Cole a chave do Google Maps e toque em Salvar. Ela ficará somente neste aparelho.");return;}
 if(input.dataset.googleBound==="true"){setGoogleMapsStatus("Google Maps configurado. Digite pelo menos 3 caracteres.");return;}
 input.dataset.googleBound="true";
 input.addEventListener("input",()=>{
  selectedAddressCandidate=null;
  const query=input.value.trim(),requestId=++googleRequestId;
  clearTimeout(googleTimer);results.replaceChildren();results.classList.remove("visible");
  if(query.length<3){setGoogleMapsStatus("Digite pelo menos 3 caracteres para pesquisar.");return;}
  googleTimer=setTimeout(async()=>{
   try{
    setGoogleMapsStatus("Buscando no Google Maps...");
    const places=await loadGooglePlaces();
    if(requestId!==googleRequestId)return;
    if(!googleSessionToken)googleSessionToken=new places.AutocompleteSessionToken();
    const response=await places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
     input:query,sessionToken:googleSessionToken,includedRegionCodes:["br"],
     locationBias:{center:{latitude:-16.3281,longitude:-48.9530},radius:30000}
    });
    if(requestId!==googleRequestId)return;
    const predictions=(response.suggestions||[]).map(s=>s.placePrediction).filter(Boolean);
    if(!predictions.length){setGoogleMapsStatus("Nenhuma sugestão encontrada. Tente informar rua, número ou bairro.",true);return;}
    predictions.forEach(prediction=>{
     const option=document.createElement("button");option.type="button";option.className="google-address-option";
     option.textContent=prediction.text?.toString()||"Endereço sugerido";
     option.addEventListener("click",async()=>{
      option.disabled=true;setGoogleMapsStatus("Carregando os detalhes do endereço...");
      try{
       const place=prediction.toPlace();
       await place.fetchFields({fields:["formattedAddress","addressComponents","location","displayName"]});
       const components=place.addressComponents||[];
       const street=[googleComponent(components,"route"),googleComponent(components,"street_number")].filter(Boolean).join(", ");
       const neighborhood=googleComponent(components,"sublocality_level_1")||googleComponent(components,"neighborhood")||googleComponent(components,"sublocality")||"";
       const city=googleComponent(components,"locality")||googleComponent(components,"administrative_area_level_2")||"";
       const state=googleComponent(components,"administrative_area_level_1");
       const country=googleComponent(components,"country");
       const postal=googleComponent(components,"postal_code");
       const lat=place.location?.lat?.(),lng=place.location?.lng?.();
       const formatted=place.formattedAddress||prediction.text?.toString()||option.textContent;
       $("address").value=formatted;$("neighborhood").value=neighborhood;
       $("address").dispatchEvent(new Event("change",{bubbles:true}));
       $("neighborhood").dispatchEvent(new Event("change",{bubbles:true}));
       selectedAddressCandidate={_googleMaps:true,display_name:formatted,_postal:postal,_lat:lat??"",_lng:lng??"",_neighborhood:neighborhood,_city:city,_houseNumberVerified:!!googleComponent(components,"street_number"),_requestedHouseNumber:googleComponent(components,"street_number")};
       input.value=formatted;results.replaceChildren();results.classList.remove("visible");
       googleSessionToken=null;
       setGoogleMapsStatus("Endereço selecionado. Confira os dados e toque em Salvar pacote.");
      }catch(error){setGoogleMapsStatus("Não foi possível carregar os detalhes: "+(error.message||error),true);}
     });
     results.appendChild(option);
    });
    results.classList.add("visible");setGoogleMapsStatus("Selecione uma sugestão do Google Maps.");
   }catch(error){
    if(requestId===googleRequestId)setGoogleMapsStatus("Falha na pesquisa Google Maps: "+(error.message||error),true);
   }
  },160);
 });
 input.addEventListener("keydown",event=>{
  if(event.key==="Escape"){results.replaceChildren();results.classList.remove("visible");}
  if(event.key==="Enter"&&results.classList.contains("visible")){const first=results.querySelector("button");if(first){event.preventDefault();first.click();}}
 });
 document.addEventListener("click",event=>{if(!input.parentElement.contains(event.target)){results.replaceChildren();results.classList.remove("visible");}});
 setGoogleMapsStatus("Google Maps configurado. Digite pelo menos 3 caracteres.");
}
$("saveGoogleMapsKey")?.addEventListener("click",()=>{
 const value=$("googleMapsApiKey").value.trim();
 if(!value){setGoogleMapsStatus("Cole sua chave do Google Maps antes de salvar.",true);return;}
 localStorage.setItem(GOOGLE_KEY_STORAGE,value);googlePlacesPromise=null;googleSessionToken=null;
 initializeGoogleMapsAutocomplete();
});
if($("googleMapsApiKey"))$("googleMapsApiKey").value=googleMapsKey();
initializeGoogleMapsAutocomplete();


/* Seletor de ponto no mapa: Mapbox é o provedor padrão; Google Maps permanece opcional. */
let addressMap=null,mapMarker=null,mapGeocoder=null,mapboxLeafletMap=null,mapboxMapSource=false,mapSource="mapbox",mapStartCenter={lat:-16.3281,lng:-48.9530},mapSelectedPoint=null,mapAddressTimer=null,mapAddressRequest=0;
function setMapAddressPreview(value){const el=$("mapAddressPreviewText");if(el)el.textContent=value;}
async function mapboxReverse(point){
 const features=await mapboxGeocode("",{limit:5,reverse:point});
 const feature=features.find(f=>f.place_type?.includes("address"))||features[0];
 if(!feature)throw new Error("Nenhum endereço encontrado neste ponto.");
 const d=mapboxFeatureData(feature);
 return {address:d.formatted,neighborhood:d.neighborhood,city:d.city||"Anápolis",postal:d.postal,houseNumber:d.number};
}
function updateMapAddressPreview(point){
 const request=++mapAddressRequest;clearTimeout(mapAddressTimer);setMapAddressPreview("Atualizando endereço...");
 mapAddressTimer=setTimeout(async()=>{try{const result=await reverseGeocodeMapPoint(point);if(request!==mapAddressRequest)return;setMapAddressPreview([result.address,result.neighborhood,result.city].filter(Boolean).join(" • ")||"Endereço não identificado neste ponto");}catch(error){if(request===mapAddressRequest)setMapAddressPreview("Não foi possível identificar este ponto: "+(error.message||error));}},550);
}
function setMapStatus(message,bad=false){const el=$("mapSelectionStatus");if(el){el.textContent=message;el.classList.toggle("bad",bad);}}
function loadLeaflet(){
 if(window.L&&window.L.Map?.prototype?.setBearing)return Promise.resolve(window.L);
 if(window.__shopeeLeafletPromise)return window.__shopeeLeafletPromise;
 window.__shopeeLeafletPromise=new Promise((resolve,reject)=>{const finish=()=>{if(!window.L){reject(new Error("Leaflet não carregou."));return;}if(window.L.Map?.prototype?.setBearing){resolve(window.L);return;}const plugin=document.createElement("script");plugin.src="https://unpkg.com/leaflet-rotate@0.6.2/dist/leaflet-rotate.js";plugin.onload=()=>resolve(window.L);plugin.onerror=()=>{console.warn("Plugin de rotação indisponível; mapa seguirá no modo norte fixo.");resolve(window.L);};document.head.appendChild(plugin);};if(window.L){finish();return;}const script=document.createElement("script");script.src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";script.onload=finish;script.onerror=()=>reject(new Error("Não foi possível carregar o mapa."));document.head.appendChild(script);});
 return window.__shopeeLeafletPromise;
}
async function openMapboxMap(){
 if(addressMap){addressMap=null;mapMarker=null;$("addressMapCanvas").innerHTML="";}
 await mapboxTokenReady;if(!mapboxToken()){setMapStatus("Mapbox não está disponível neste Preview.",true);return;}
 mapboxMapSource=true;showAddressMap();setMapStatus("Carregando mapa Mapbox...");
 const candidate=selectedAddressCandidate,lat=Number(candidate?._lat),lng=Number(candidate?._lng);
 mapStartCenter=Number.isFinite(lat)&&Number.isFinite(lng)&&lat!==0&&lng!==0?{lat,lng}:{lat:-16.3281,lng:-48.9530};mapSelectedPoint={...mapStartCenter};
 try{
  const L=await loadLeaflet(),token=mapboxToken();
  if(!mapboxLeafletMap){
   mapboxLeafletMap=L.map("addressMapCanvas",{zoomControl:true,scrollWheelZoom:true}).setView([mapStartCenter.lat,mapStartCenter.lng],17);
   mapboxLeafletMap.on("moveend",()=>{const p=mapboxLeafletMap.getCenter();mapSelectedPoint={lat:p.lat,lng:p.lng};updateMapAddressPreview(mapSelectedPoint);});
  }else{
   mapboxLeafletMap.eachLayer(layer=>{if(layer instanceof L.TileLayer)mapboxLeafletMap.removeLayer(layer);});
   mapboxLeafletMap.setView([mapStartCenter.lat,mapStartCenter.lng],17);
  }
  const tileUrl="https://api.mapbox.com/styles/v1/mapbox/streets-v12/tiles/256/{z}/{x}/{y}?access_token="+encodeURIComponent(token);
  L.tileLayer(tileUrl,{attribution:'© <a href="https://www.mapbox.com/">Mapbox</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',maxZoom:20,tileSize:256}).addTo(mapboxLeafletMap);
  setTimeout(()=>mapboxLeafletMap.invalidateSize(),180);
  setMapStatus("Mapa Mapbox carregado. Mova o mapa até o imóvel; o marcador fica no centro.");
  updateMapAddressPreview(mapSelectedPoint);
 }catch(error){setMapStatus("Mapa Mapbox indisponível: "+(error.message||error),true);}
}
function openGoogleAddressMap(){
 if(mapboxLeafletMap){mapboxLeafletMap.remove();mapboxLeafletMap=null;$("addressMapCanvas").innerHTML="";}
 if(!googleMapsKey()){setMapStatus("Google Maps não está configurado neste aparelho.",true);return;}
 mapboxMapSource=false;showAddressMap();const candidate=selectedAddressCandidate,lat=Number(candidate?._lat),lng=Number(candidate?._lng);
 mapStartCenter=Number.isFinite(lat)&&Number.isFinite(lng)&&lat!==0&&lng!==0?{lat,lng}:{lat:-16.3281,lng:-48.9530};mapSelectedPoint={...mapStartCenter};setMapStatus("Carregando Google Maps...");
 loadGoogleLibrary("maps").then(async maps=>{
  if(!mapGeocoder)mapGeocoder=new google.maps.Geocoder();
  if(!addressMap){addressMap=new maps.Map($("addressMapCanvas"),{center:mapStartCenter,zoom:17,mapTypeControl:true,streetViewControl:false,fullscreenControl:true,gestureHandling:"greedy"});mapMarker=new google.maps.Marker({map:addressMap,position:mapStartCenter,title:"Ponto exato da entrega"});
   addressMap.addListener("center_changed",()=>{const p=addressMap.getCenter();if(p)mapSelectedPoint={lat:p.lat(),lng:p.lng()};});
   addressMap.addListener("click",event=>{if(event.latLng){mapSelectedPoint={lat:event.latLng.lat(),lng:event.latLng.lng()};mapMarker.setPosition(event.latLng);updateMapAddressPreview(mapSelectedPoint);}});
   addressMap.addListener("idle",()=>{const p=addressMap.getCenter();if(p){mapSelectedPoint={lat:p.lat(),lng:p.lng()};mapMarker.setPosition(p);updateMapAddressPreview(mapSelectedPoint);}});
  }else{addressMap.setCenter(mapStartCenter);mapMarker.setPosition(mapStartCenter);}
  google.maps.event.trigger(addressMap,"resize");addressMap.setZoom(17);setMapStatus("Google Maps carregado. Mova o mapa até o imóvel.");updateMapAddressPreview(mapSelectedPoint);
 }).catch(error=>setMapStatus("Google Maps indisponível: "+(error.message||error),true));
}
function openAddressMap(source){mapSource=source;if(source==="google"){openGoogleAddressMap();return;}openMapboxMap();}
async function reverseGeocodeMapPoint(point){return mapboxReverse(point);}
/* Voltar do Android: fecha a camada aberta antes de sair da tela.
   history.length na abertura é a base para desfazer, na saída, as entradas
   que o próprio aplicativo empilhou e voltar à página anterior (Gama Drive). */
window.__gamaRouteHistoryBase=history.length;
let mapBackHistoryActive=false,mapClosingFromBack=false;
let routeExitBackArmedUntil=0;
let exitPopupOpen=false,exitConfirmed=false,suppressNextPopstate=false;
function pushBackGuard(){try{history.pushState({shopeeRoute:"home"},"",location.href);}catch(_){}}
function showExitPopup(){
 exitPopupOpen=true;
 $("exitConfirmModal")?.classList.remove("hidden");
 pushBackGuard();
}
function closeExitPopup(){
 exitPopupOpen=false;
 $("exitConfirmModal")?.classList.add("hidden");
}
function exitGamaRoute(){
 exitConfirmed=true;exitPopupOpen=false;
 $("exitConfirmModal")?.classList.add("hidden");
 const base=window.__gamaRouteHistoryBase||0;
 const extra=Math.max(0,history.length-base);
 try{history.go(-(extra+1));}catch(_){}
 setTimeout(()=>{try{window.close();}catch(_){}},400);
}
/* Chamado por quem fecha a tela de rota pelo botão: consome a entrada
   #route-screen empilhada na abertura, para o próximo Voltar não cair
   no pop-up de saída por engano. O popstate seguinte é ignorado. */
window.gamaRouteConsumeRouteScreenEntry=function(){
 if(history.state&&history.state.shopeeRoute==="screen"){suppressNextPopstate=true;try{history.back();}catch(_){}return true;}
 return false;
};
history.replaceState({...history.state,shopeeRoute:"home"},"",location.href);
history.pushState({shopeeRoute:"home"},"",location.href);
function showAddressMap(){
 $("addressMapModal").classList.remove("hidden");
 if(!mapBackHistoryActive){
  history.pushState({...history.state,shopeeRouteMapOpen:true},"","#map-selection");
  mapBackHistoryActive=true;
 }
}
function hideAddressMap(useHistory=true){
 const modal=$("addressMapModal");
 if(!modal||modal.classList.contains("hidden"))return;
 modal.classList.add("hidden");
 if(useHistory&&mapBackHistoryActive){
  mapClosingFromBack=true;
  history.back();
 }else{
  mapBackHistoryActive=false;
 }
}
window.addEventListener("popstate",event=>{
 if(suppressNextPopstate){suppressNextPopstate=false;return;}
 if(exitConfirmed)return;
 // Tela de Configurações aberta: Voltar só a fecha.
 const settingsScreen=$("settingsScreen");
 if(settingsScreen&&!settingsScreen.classList.contains("hidden")){if(typeof window.gamaRouteCloseSettings==="function")window.gamaRouteCloseSettings(false);pushBackGuard();return;}
 // Fechamento das Configurações pelo botão ← já consumiu a entrada dele.
 if(window.__gamaRouteSettingsClosingFromBack){window.__gamaRouteSettingsClosingFromBack=false;return;}
 // Pop-up de saída aberto: segundo Voltar sai de verdade.
 if(exitPopupOpen){exitGamaRoute();return;}
 // Modal de mapa de endereço (já empilha #map-selection na abertura).
 if(mapBackHistoryActive&&!$("addressMapModal")?.classList.contains("hidden")){hideAddressMap(false);mapClosingFromBack=false;return;}
 // Fechamento do mapa pelo botão X já consumiu a entrada dele.
 if(mapClosingFromBack){mapClosingFromBack=false;return;}
 // Painel de histórico dentro da tela de rota.
 const routeHistoryPanel=$("routeHistoryPanel");
 if(routeHistoryPanel){routeHistoryPanel.remove();pushBackGuard();return;}
 // Detalhe de rota do histórico.
 const historyDetail=document.querySelector(".ch-history-detail");
 if(historyDetail){historyDetail.remove();pushBackGuard();return;}
 // Drawer de histórico (menu Minhas rotas).
 const drawer=$("circuitDrawer");
 if(drawer&&!drawer.hidden){drawer.hidden=true;pushBackGuard();return;}
 // Mapa inicial.
 const circuitHome=$("circuitHome");
 if(circuitHome&&!circuitHome.hidden){circuitHome.hidden=true;document.querySelector("main")?.classList.remove("hidden");pushBackGuard();return;}
 // Modal de edição de parada.
 const groupEdit=$("groupEditModal");
 if(groupEdit&&!groupEdit.classList.contains("hidden")){groupEdit.classList.add("hidden");pushBackGuard();return;}
 // Overlays de escolha/edição (ex.: escolher app de navegação).
 const editOverlay=document.querySelector(".route-edit-overlay");
 if(editOverlay){editOverlay.remove();pushBackGuard();return;}
 // Cartão da parada aberto sobre o mapa (v173): Voltar só o fecha.
 const cardScreen=$("routeScreen");
 if(cardScreen&&cardScreen.classList.contains("route-show-stop")){routeHideStopCard();pushBackGuard();return;}
 const screen=$("routeScreen");
 const mainEl=document.querySelector("main");
 if(mainEl&&!mainEl.classList.contains("hidden")){
  // Tela Adicionar aberta: Voltar volta para a visão geral da rota (tela inicial).
  if(typeof window.gamaRouteShowRouteHome==="function")window.gamaRouteShowRouteHome(false);
  else{mainEl.classList.add("hidden");screen?.classList.remove("hidden");}
  pushBackGuard();return;
 }
 if(screen&&!screen.classList.contains("hidden")){
  if(screen.classList.contains("navigation-fullscreen")){
   routeExitFullscreen();routeBackState="screen";
   history.pushState({shopeeRoute:"screen"},"","#route-screen");
  }else{
   // Visão geral da rota é a tela inicial: primeiro Voltar pergunta se quer sair.
   showExitPopup();
  }
  return;
 }
 mapClosingFromBack=false;
 // Tela principal, sem nada aberto: primeiro Voltar pergunta se quer sair.
 showExitPopup();
});
$("exitStayButton")?.addEventListener("click",closeExitPopup);
$("exitLeaveButton")?.addEventListener("click",()=>exitGamaRoute());
$("exitConfirmModal")?.addEventListener("click",event=>{if(event.target===$("exitConfirmModal"))closeExitPopup();});
$("openMapMapbox")?.addEventListener("click",()=>openAddressMap("mapbox"));
function parseGoogleMapsPin(value){
 const raw=String(value||"").trim();
 if(!raw)return null;
 // Aceita coordenadas copiadas no padrão brasileiro: -16,3306606, -48,9590726.
 // A vírgula decimal e a vírgula entre latitude/longitude são tratadas separadamente.
 const brazilian=raw.match(/^\\s*(-?\\d{1,2})\\s*,\\s*(\\d{3,})\\s*,\\s*(-?\\d{1,3})\\s*,\\s*(\\d{3,})\\s*$/);
 if(brazilian){
  const lat=Number(brazilian[1]+"."+brazilian[2]),lng=Number(brazilian[3]+"."+brazilian[4]);
  if(Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180)return {lat,lng,placeName:""};
 }
 let decoded=raw;
 try{decoded=decodeURIComponent(raw.replace(/\+/g,"%20"));}catch(_){}
 const patterns=[
  /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/i,
  /@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/,
  /[?&](?:q|query|destination|ll)=(-?\d{1,2}\.\d+)(?:%2C|,)(-?\d{1,3}\.\d+)/i,
  /(?:^|[^\d])(-?\d{1,2}\.\d{3,})\s*[,;]\s*(-?\d{1,3}\.\d{3,})(?!\d)/
 ];
 let lat=null,lng=null;
 for(const pattern of patterns){const match=decoded.match(pattern);if(match){lat=Number(match[1]);lng=Number(match[2]);break;}}
 if(!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)return null;
 let placeName="";
 const placeMatch=decoded.match(/\/place\/([^/?#]+)/i);
 if(placeMatch){try{placeName=decodeURIComponent(placeMatch[1].replace(/\+/g," ")).replace(/\+/g," ").trim();}catch(_){placeName=placeMatch[1].replace(/\+/g," ").trim();}}
 return {lat,lng,placeName};
}
$("openGoogleMapsSearch")?.addEventListener("click",()=>{
 const input=$("googleMapsWebSearch"),query=input?.value.trim();
 if(!query){showValidation("bad","Digite um endereço para pesquisar no Google Maps.","");input?.focus();return;}
 const searchQuery=query.toLowerCase().includes("anápolis")?query:query+", Anápolis - GO";
 const url="https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(searchQuery);
 const opened=window.open(url,"_blank","noopener,noreferrer");
 if(!opened)showValidation("bad","O navegador bloqueou a abertura do Google Maps","Permita abrir nova guia ou use o menu do navegador.");
 const status=$("googleMapsPinStatus");
 if(status)status.textContent="Google Maps aberto. Marque o imóvel exato, compartilhe o pino e cole o link no campo abaixo.";
});
const GOOGLE_MAPS_PIN_RESOLVER="https://shopee-route-pin-resolver-jardellgama13-7224.vercel.app/api/resolve-maps-link";
async function resolveGoogleMapsSharedLink(value){
 const raw=String(value||"").trim();
 const direct=parseGoogleMapsPin(raw);
 if(direct)return direct;
 let url;
 try{url=new URL(raw);}catch(_){throw new Error("Cole o link compartilhado completo do Google Maps.");}
 const host=url.hostname.toLowerCase();
 const isGoogleMapsHost=host==="maps.app.goo.gl"||(host==="goo.gl"&&url.pathname.startsWith("/maps"))||host==="maps.google.com"||host==="google.com"||host==="www.google.com";
 if(url.protocol!=="https:"||!isGoogleMapsHost)throw new Error("Esse não parece ser um link compartilhado do Google Maps.");
 const response=await fetch(GOOGLE_MAPS_PIN_RESOLVER,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({url:raw})});
 let data={};try{data=await response.json();}catch(_){}
 if(!response.ok)throw new Error(data.error||"O Google não informou os dados desse local.");
 const lat=Number(data.lat),lng=Number(data.lng);
 const hasCoordinates=Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180;
 return {lat:hasCoordinates?lat:null,lng:hasCoordinates?lng:null,needsGeocode:!hasCoordinates,placeName:String(data.placeName||"").trim(),resolvedUrl:String(data.resolvedUrl||"")};
}
async function geocodeGoogleMapsPlaceName(placeNames){
 const candidates=[...new Set((Array.isArray(placeNames)?placeNames:[placeNames]).map(value=>String(value||"").trim()).filter(Boolean))];
 if(!candidates.length)throw new Error("O Google não informou o endereço para localizar as coordenadas.");
 const nearAnapolis=(lat,lng)=>{
  const dLat=(lat+16.3281)*111320,dLng=(lng+48.9530)*107000;
  return Math.hypot(dLat,dLng)<=35000;
 };
 for(const query of candidates){
  // Photon é um geocodificador aberto, sem chave. A busca é priorizada pelo endereço digitado,
  // não pelo nome curto que eventualmente vem no link compartilhado.
  try{
   const photon=new URL("https://photon.komoot.io/api/");
   photon.searchParams.set("q",query+", Anápolis, Goiás, Brasil");
   photon.searchParams.set("lat","-16.3281");photon.searchParams.set("lon","-48.9530");
   photon.searchParams.set("limit","8");photon.searchParams.set("lang","pt");
   const response=await fetch(photon.toString(),{headers:{Accept:"application/json"}});
   if(response.ok){
    const data=await response.json();
    const features=Array.isArray(data.features)?data.features:[];
    const ranked=features.map(feature=>{
     const coords=feature.geometry?.coordinates||[],lng=Number(coords[0]),lat=Number(coords[1]);
     const props=feature.properties||{};
     const locality=String([props.city,props.county,props.state,props.country].filter(Boolean).join(" ")).toLowerCase();
     return {lat,lng,props,locality};
    }).filter(item=>Number.isFinite(item.lat)&&Number.isFinite(item.lng)&&nearAnapolis(item.lat,item.lng))
      .sort((x,y)=>Number(y.locality.includes("anápolis"))-Number(x.locality.includes("anápolis")));
    if(ranked.length)return {lat:ranked[0].lat,lng:ranked[0].lng,formattedAddress:query,approximate:true};
   }
  }catch(_){}
  // Segunda fonte aberta, também sem chave.
  try{
   const search=new URL("https://nominatim.openstreetmap.org/search");
   search.searchParams.set("format","jsonv2");search.searchParams.set("limit","5");
   search.searchParams.set("country","Brazil");search.searchParams.set("q",query+", Anápolis, Goiás, Brasil");
   const response=await fetch(search.toString(),{headers:{Accept:"application/json"}});
   if(response.ok){
    const results=await response.json();
    const best=(Array.isArray(results)?results:[]).map(item=>({lat:Number(item.lat),lng:Number(item.lon)}))
      .find(item=>Number.isFinite(item.lat)&&Number.isFinite(item.lng)&&nearAnapolis(item.lat,item.lng));
    if(best)return {...best,formattedAddress:query,approximate:true};
   }
  }catch(_){}
 }
 throw new Error("Não consegui localizar esse endereço nas bases abertas. Confira se a pesquisa contém rua, número e Anápolis-GO. Se possível, compartilhe o pino do Google Maps como coordenadas (latitude, longitude).");
}
$("useGoogleMapsPin")?.addEventListener("click",async()=>{
 const link=$("googleMapsPinLink"),status=$("googleMapsPinStatus"),button=$("useGoogleMapsPin");
 const raw=link?.value.trim()||"";
 if(!raw){if(status)status.textContent="Cole o link compartilhado do pino do Google Maps ou as coordenadas.";link?.focus();return;}
 button.disabled=true;button.textContent="Localizando...";
 if(status)status.textContent="Lendo o link compartilhado do Google Maps...";
 try{
  let pin=await resolveGoogleMapsSharedLink(raw);
  const searchText=$("googleMapsWebSearch")?.value.trim()||"";
  const existingAddress=$("address")?.value.trim()||"";
  let formatted=searchText||existingAddress||pin.placeName;
  if(pin.needsGeocode){
   if(!formatted)throw new Error("O Google abriu o link, mas não informou o nome do local. Não vou inventar coordenadas.");
   if(status)status.textContent="O link não trouxe coordenadas. Tentando localizar o endereço digitado em bases abertas, sem chave de API...";
   const located=await geocodeGoogleMapsPlaceName([searchText,existingAddress,pin.placeName,formatted]);
   pin={...pin,lat:located.lat,lng:located.lng};
   formatted=located.formattedAddress||formatted;
  }
  if(!formatted)throw new Error("O Google informou as coordenadas, mas não trouxe o nome/endereço do local.");
  const neighborhood=$("neighborhood")?.value.trim()||"";
  $("address").value=formatted;
  $("neighborhood").value=neighborhood;
  $("address").dispatchEvent(new Event("input",{bubbles:true}));
  $("address").dispatchEvent(new Event("change",{bubbles:true}));
  $("neighborhood").dispatchEvent(new Event("input",{bubbles:true}));
  $("neighborhood").dispatchEvent(new Event("change",{bubbles:true}));
  selectedAddressCandidate={
   _googleMapsPin:true,display_name:formatted,
   _postal:"",_lat:pin.lat,_lng:pin.lng,
   _neighborhood:neighborhood,_city:"Anápolis"
  };
  const coords="Latitude: "+pin.lat.toFixed(6)+" | Longitude: "+pin.lng.toFixed(6);
  if(status)status.textContent=(pin.approximate?"Nome localizado sem chave de API; coordenada aproximada (confira no mapa). ":"Pino recebido do Google Maps. ")+"Mapbox não alterou os dados. "+coords+". Confira e toque em Salvar pacote.";
  showValidation("success","Pino do Google Maps vinculado","O endereço e as coordenadas foram preservados. Mapbox será usado para pesquisa e navegação.");
 }catch(error){
  if(status)status.textContent=error.message||"Não foi possível ler esse link do Google Maps.";
  showValidation("bad","Não foi possível localizar o pino",error.message||"Verifique o link e tente novamente.");
  link?.focus();
 }finally{
  button.disabled=false;button.textContent="Usar pino";
 }
});

$("closeAddressMap")?.addEventListener("click",()=>hideAddressMap(true));
$("addressMapModal")?.addEventListener("click",event=>{if(event.target===$("addressMapModal"))hideAddressMap(true);});
$("centerMapOnSearch")?.addEventListener("click",()=>{
 const candidate=selectedAddressCandidate,lat=Number(candidate?._lat),lng=Number(candidate?._lng);
 if(Number.isFinite(lat)&&Number.isFinite(lng)&&lat!==0&&lng!==0){mapSelectedPoint={lat,lng};if(mapboxMapSource)mapboxLeafletMap?.setView([lat,lng],17);else{const p=new google.maps.LatLng(lat,lng);addressMap?.setCenter(p);mapMarker?.setPosition(p);addressMap?.setZoom(17);}updateMapAddressPreview(mapSelectedPoint);setMapStatus("Voltando ao endereço pesquisado.");}
 else setMapStatus("Não há coordenadas na pesquisa selecionada. Mova o mapa manualmente.",true);
});
$("confirmMapAddress")?.addEventListener("click",async()=>{
 if(!mapSelectedPoint)return;
 const button=$("confirmMapAddress");button.disabled=true;button.textContent="Consultando endereço...";
 const point={lat:mapSelectedPoint.lat,lng:mapSelectedPoint.lng};
 try{
  if(editingRouteStopOnMap){
   const stop=editingRouteStopOnMap;
   let result;
   try{result=await reverseGeocodeMapPoint(point);}catch(error){throw new Error("Não foi possível identificar o endereço neste ponto: "+(error.message||error));}
   stop.lat=point.lat;stop.lng=point.lng;
   if(result.address)stop.address=result.address;
   if(result.neighborhood)stop.neighborhood=result.neighborhood;
   activeRoute.geometry=[];activeRoute.currentLeg=null;activeRoute.currentLegFor=null;activeRoute.currentLegGeometry=null;activeRoute.instructions=[];
   editingRouteStopOnMap=null;hideAddressMap(true);routeSave();routeRender();routeDraw();
   alert("Ponto da parada atualizado. Vou reotimizar a sequência da rota.");
   await routeReoptimize();
   return;
  }
  let result;
  try{result=await reverseGeocodeMapPoint(point);}catch(error){throw new Error("Não foi possível confirmar o endereço: "+(error.message||error));}
  if(result.address)$("address").value=result.address;
  if(result.neighborhood)$("neighborhood").value=result.neighborhood;
  $("address").dispatchEvent(new Event("change",{bubbles:true}));$("neighborhood").dispatchEvent(new Event("change",{bubbles:true}));
  selectedAddressCandidate={_mapSelected:true,display_name:$("address").value.trim(),_postal:result.postal||"",_lat:point.lat,_lng:point.lng,_neighborhood:$("neighborhood").value.trim(),_city:result.city||"Anápolis",_houseNumberVerified:!!result.houseNumber,_requestedHouseNumber:result.houseNumber||""};
  hideAddressMap(true);
  const statusId=mapboxMapSource?"mapboxAddressStatus":"googleMapsKeyStatus";
  if($(statusId))$(statusId).textContent=result.address?"Ponto confirmado. Endereço e coordenadas atualizados; confira e salve o pacote.":"Coordenadas confirmadas. Complete o endereço manualmente e salve o pacote.";
 }catch(error){setMapStatus("Não foi possível confirmar: "+(error.message||error),true);}
 finally{button.disabled=false;button.textContent="Confirmar este ponto";}
});

function registerDeletedStops(ids){
 let saved=[];
 try{const parsed=JSON.parse(localStorage.getItem("shopeeRouteDeletedStops")||"[]");if(Array.isArray(parsed))saved=parsed;}catch(_){saved=[];}
 try{
  const merged=[...new Set([...saved,...(Array.isArray(ids)?ids:[]).filter(Boolean).map(String)])];
  localStorage.setItem("shopeeRouteDeletedStops",JSON.stringify(merged.slice(-500)));
 }catch(_){}
}
function save(){
  // Mantém um identificador estável por pacote para a sincronização não interpretar
  // os pacotes antigos como removidos ao adicionar uma nova parada manualmente.
  stops=stops.map(stop=>stop&&stop._syncId?stop:{...stop,_syncId:(()=>{const bytes=new Uint8Array(18);crypto.getRandomValues(bytes);return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");})()});
  const previous=localStorage.getItem("shopeeRouteStops")||"[]",current=JSON.stringify(stops);
  localStorage.setItem("shopeeRouteStops",current);
  if(previous!==current)window.dispatchEvent(new Event("shopee-route-local-change"));
  render(); const b=$("openRoutePlanner");if(b)b.disabled=stops.length===0;
}
function normalizeAddress(value){
  return String(value||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu," ").replace(/\s+/g," ").trim();
}
function addressParts(value){
  const commaParts=String(value||"").split(",");
  let street=normalizeAddress(commaParts[0]||"");
  // Quadra, lote, bloco, apartamento, casa e condomínio são complementos,
  // mesmo quando aparecem antes da vírgula na planilha.
  street=street.replace(/\b(?:quadra|qd|q|lote|lt|bloco|bl|apartamento|apto|apt|ap|casa|condominio|residencial|res|referencia|ref|sala|andar|torre|edificio|ed|conjunto|conj|loja|galpao|sobrado|predio|box|fundos)\b.*$/,"").trim();
  const numberField=normalizeAddress(commaParts[1]||"");
  const match=numberField.match(/^(s\s*n|sn|0+|\d+[a-z]?)(?=\s|$)/i);
  const number=match?match[1].replace(/\s+/g,""):"";
  const realNumber=!!street&&!!number&&!/^(?:sn|0+)$/i.test(number);
  return {street,number,realNumber};
}
function coordinates(item){
  const values=Array.isArray(item.values)?item.values:[];
  const lat=Number(values[8]??item._lat),lng=Number(values[9]??item._lng);
  return Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180&&(lat!==0||lng!==0)?{lat,lng}:null;
}
function distanceMeters(a,b){
  const rad=value=>value*Math.PI/180,dLat=rad(b.lat-a.lat),dLng=rad(b.lng-a.lng);
  const h=Math.sin(dLat/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLng/2)**2;
  return 6371000*2*Math.atan2(Math.sqrt(h),Math.sqrt(1-h));
}
function stopNumber(item){
  const value=String(item.stop??"").trim();
  return value&&value!=="-"?value:"";
}
function canJoinAddress(a,b){
  // Quadra/lote e outras observações distinguem imóveis no mesmo logradouro.
  if(normalizeAddress(a.observation)!==normalizeAddress(b.observation))return false;
  const na=normalizeAddress(a.address),nb=normalizeAddress(b.address);
  if(na&&na===nb)return true;
  const pa=addressParts(a.address),pb=addressParts(b.address);
  if(!pa.realNumber||!pb.realNumber||pa.street!==pb.street||pa.number!==pb.number)return false;
  const ca=coordinates(a),cb=coordinates(b);
  return !!ca&&!!cb&&distanceMeters(ca,cb)<15;
}
function groupStops(source=stops){
  const groups=[];
  source.forEach((item,index)=>{
    // Pacotes com e sem número Shopee participam da mesma regra de endereço.
    // O pacote novo precisa corresponder a TODOS os membros do grupo.
    const candidates=groups.filter(group=>
      group.items.length>0&&group.items.every(existing=>canJoinAddress(existing,item))
    );
    let target=null;
    if(candidates.length){
      const itemCoordinates=coordinates(item);
      if(itemCoordinates){
        let nearest=null;
        for(const group of candidates){
          const distances=group.items
            .map(existing=>coordinates(existing))
            .filter(Boolean)
            .map(existingCoordinates=>distanceMeters(itemCoordinates,existingCoordinates));
          if(!distances.length)continue;
          const distance=Math.min(...distances);
          if(nearest===null||distance<nearest.distance)nearest={group,distance};
        }
        // Sem coordenadas comparáveis, mantém o primeiro grupo elegível.
        target=nearest?nearest.group:candidates[0];
      }else{
        target=candidates[0];
      }
    }
    if(!target){
      target={...item,stopNumbers:[],items:[],_sourceIndexes:[]};
      groups.push(target);
    }
    target.items.push(item);
    target._sourceIndexes.push(index);
    const number=stopNumber(item);
    if(number&&!target.stopNumbers.includes(number))target.stopNumbers.push(number);
  });
  // A numeração da parada é apenas identificação; nunca define a ordem da rota.
  return groups;
}
function exportGroupedRows(groups){
  return groups.map(group=>{
    const rows=group.items.map(item=>Array.isArray(item.values)?item.values:[]);
    const combined=column=>[...new Set(rows.map(row=>String(row[column]??"").trim()).filter(Boolean))].join(", ");
    const firstValue=column=>{
      for(const row of rows){
        const value=row[column];
        if(value!==undefined&&value!==null&&String(value).trim()!=="")return value;
      }
      return "";
    };
    const values=HEADERS.map((_,column)=>firstValue(column));
    values[0]=combined(0);
    values[1]=combined(1);
    const originalStops=[...new Set(group.stopNumbers)].join(" / ");
    values[2]=`${originalStops||"Parada não informada"} (${group.items.length} ${group.items.length===1?"pacote":"pacotes"})`;
    values[3]=combined(3);
    values[4]=[group.address||firstValue(4),...new Set(group.items.map(item=>String(item.observation||"").trim()).filter(Boolean))].filter(Boolean).join(" - ");
    return values;
  });
}
function render(){
  const groups=groupStops();ensureRouteBoundsControls(groups);
  const packages=stops.length, repeatedPackages=packages-groups.length;
  $("stopCount").textContent = `${packages} ${packages===1?"pacote":"pacotes"}`;
  $("totalStops").textContent=packages;$("uniqueStops").textContent=groups.length;$("duplicates").textContent=repeatedPackages;
  $("emptyState").classList.toggle("hidden", packages>0);
  $("exportButton").disabled = packages===0;$("csvButton").disabled = packages===0;$("stopsList").innerHTML = "";
  groups.forEach(g=>{
    const el=document.createElement("div"); el.className="stop-card";
    const num=document.createElement("div"); num.className="stop-num"; num.textContent=g.items.length;
    const info=document.createElement("div"); info.className="stop-info";
    const title=document.createElement("strong"); title.textContent=g.address;
    const desc=document.createElement("p"); desc.textContent=[g.neighborhood,g.city||"Anápolis-GO"].filter(Boolean).join(" • ");
    info.append(title,desc);
    const observation=[...new Set(g.items.map(item=>String(item.observation||"").trim()).filter(Boolean))].join(" / ");
    if(observation){const note=document.createElement("p");note.className="subline";note.textContent="Observação: "+observation;info.append(note);}
    const sub=document.createElement("p");sub.className="subline";sub.textContent=`Pacotes: ${g.items.length} • Parada(s) Shopee: ${g.stopNumbers.length?[...new Set(g.stopNumbers)].join(" / "):"não informada(s)"}`;
    info.append(title,desc,sub);
    if(g.items.length>1){const tag=document.createElement("span");tag.className="group-tag";tag.textContent=`${g.items.length} pacotes agrupados nesta parada`;info.append(tag);}
    const actions=document.createElement("div");actions.className="stop-actions";
    const edit=document.createElement("button");edit.className="edit";edit.type="button";edit.textContent="Editar";edit.setAttribute("aria-label",`Editar endereço ${g.address}`);
    edit.onclick=()=>startEditingGroup(g);
    const del=document.createElement("button"); del.className="remove"; del.type="button"; del.textContent="Remover grupo"; del.setAttribute("aria-label",`Remover grupo ${g.address}`);
    del.onclick=()=>{const members=new Set(g.items);try{registerDeletedStops(g.items.map(item=>item&&item._syncId));}catch(_){}stops=stops.filter(s=>!members.has(s));if(editingItems&&editingItems.some(item=>members.has(item)))cancelEditing();save();};
    actions.append(edit,del);el.append(num,info,actions); $("stopsList").append(el);
  });
}
function showValidation(kind,title,message,extra=""){
  const box=$("validationBox"); box.className=`validation ${kind}`;box.replaceChildren();
  const strong=document.createElement("strong"); strong.textContent=title;
  const p=document.createElement("p"); p.textContent=message;box.append(strong,p);
  if(extra){const q=document.createElement("p");q.textContent=extra;box.append(q);}box.classList.remove("hidden");
}
function showImportStatus(kind,title,message){
  const box=$("importStatus");box.className=`validation ${kind}`;box.replaceChildren();
  const strong=document.createElement("strong");strong.textContent=title;
  const p=document.createElement("p");p.textContent=message;box.append(strong,p);box.classList.remove("hidden");
}
function normalize(s){return (s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();}
function isAnapolis(address){
  const vals=[address.city,address.town,address.village,address.municipality,address.county,address.city_district,address.state,address.country].filter(Boolean).join(" | ");
  const n=normalize(vals);return n.includes("anapolis") && n.includes("goias") && n.includes("brasil");
}
function splitStreetAndNumber(value){
  const input=String(value||"").trim();
  const match=input.match(/(?:,|\s)+(?:n(?:º|°|o)?\.?\s*)?(\d+[A-Za-z]?)\s*$/i);
  if(!match)return {street:input,number:""};
  return {street:input.slice(0,match.index).replace(/[ ,]+$/,"").trim(),number:match[1]};
}
$("importButton").onclick=async()=>{
  const files=Array.from($("shopeeFile").files||[]);
  if(!files.length){showImportStatus("bad","Selecione as planilhas","Escolha um ou mais arquivos .xlsx exportados pela Shopee.");return;}
  const btn=$("importButton");btn.disabled=true;btn.textContent="Lendo planilhas...";
  try{
    if(!window.ExcelJS)throw new Error("A biblioteca Excel não carregou. Conecte-se à internet e tente novamente.");
    const imported=[];
    for(const file of files){
      try{
        const buffer=await file.arrayBuffer();const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(buffer);
        const sheet=workbook.getWorksheet("Sheet1")||workbook.worksheets[0];
        if(!sheet)throw new Error("Não encontrei uma aba com dados nessa planilha.");
        const headerRow=sheet.getRow(1);
        const headers=HEADERS.map((_,i)=>String(headerRow.getCell(i+1).text||headerRow.getCell(i+1).value||"").trim());
        if(HEADERS.some((h,i)=>headers[i]!==h))throw new Error("A planilha não tem os 10 cabeçalhos esperados do modelo Shopee.");
        let fileCount=0;
        for(let rowNo=2;rowNo<=sheet.rowCount;rowNo++){
          const row=sheet.getRow(rowNo);
          const values=HEADERS.map((_,i)=>{const cell=row.getCell(i+1);return cell.text!==undefined&&cell.text!==""?cell.text:(cell.value??"");});
          const address=String(values[4]??"").trim();if(!address)continue;
          imported.push({stop:String(values[2]??"").trim(),address,neighborhood:String(values[5]??"").trim(),city:String(values[6]??"Anápolis").trim()||"Anápolis",values});
          fileCount++;
        }
        if(!fileCount)throw new Error("Não encontrei nenhuma linha com Destination Address preenchido.");
      }catch(fileError){
        throw new Error(`Arquivo "${file.name}": ${fileError.message||"não foi possível ler a planilha."}`);
      }
    }
    if(!imported.length)throw new Error("Não encontrei pacotes válidos nos arquivos selecionados.");
    const unique=groupStops(imported).length;
    const fileLabel=files.length===1?"1 planilha":`${files.length} planilhas`;
    if(!confirm(`${fileLabel} selecionada(s): ${imported.length} pacotes e ${unique} endereços únicos. Os pacotes de todos os arquivos serão reunidos e substituirão a rota atual. Continuar?`))return;
    stops=imported;save();
    showImportStatus("good","Rotas reunidas",`${files.length} ${files.length===1?"planilha importada":"planilhas importadas"}: ${imported.length} pacotes reunidos e agrupados em ${unique} paradas. Cada linha dos arquivos foi preservada como um pacote.`);
    $("shopeeFile").value="";
    /* Importação concluída: mostra a confirmação por 2 segundos e recolhe a caixa sozinha. Em caso de erro, ela fica aberta para tentar de novo. */
    setTimeout(()=>{if(typeof window.collapseImportPanel==="function")window.collapseImportPanel();},2000);
  }catch(err){showImportStatus("bad","Falha ao importar planilhas",err.message||"Não foi possível ler os arquivos.");}
  finally{btn.disabled=false;btn.textContent="Importar e agrupar pacotes";}
};
/* Caixa "Importar planilha Shopee" recolhível: botão + / − no cabeçalho, com a escolha lembrada neste aparelho. */
(function initImportPanelToggle(){
  const panel=$("importPanel"),toggle=$("toggleImportPanel"),body=$("importPanelBody");
  if(!panel||!toggle||!body)return;
  const KEY="shopeeRouteImportCollapsed";
  const setCollapsed=collapsed=>{
    panel.classList.toggle("is-collapsed",collapsed);
    toggle.textContent=collapsed?"+":"−";
    toggle.setAttribute("aria-expanded",String(!collapsed));
    toggle.setAttribute("aria-label",collapsed?"Expandir caixa de importação":"Recolher caixa de importação");
    try{localStorage.setItem(KEY,collapsed?"1":"0");}catch(_){}
  };
  let collapsed=false;
  try{collapsed=localStorage.getItem(KEY)==="1";}catch(_){}
  setCollapsed(collapsed);
  toggle.addEventListener("click",()=>setCollapsed(!panel.classList.contains("is-collapsed")));
  /* Recolher sozinha depois de uma importação concluída. */
  window.collapseImportPanel=function(){setCollapsed(true);};
})();
(function initSyncPanelToggle(){
  const panel=$("syncPanel"),toggle=$("toggleSyncPanel"),body=$("syncPanelBody");
  if(!panel||!toggle||!body)return;
  const KEY="shopeeRouteSyncCollapsed";
  const setCollapsed=collapsed=>{
    panel.classList.toggle("is-collapsed",collapsed);
    toggle.textContent=collapsed?"+":"−";
    toggle.setAttribute("aria-expanded",String(!collapsed));
    toggle.setAttribute("aria-label",collapsed?"Expandir caixa da nuvem":"Recolher caixa da nuvem");
    try{localStorage.setItem(KEY,collapsed?"1":"0");}catch(_){}
  };
  let collapsed=false;
  try{collapsed=localStorage.getItem(KEY)==="1";}catch(_){}
  setCollapsed(collapsed);
  toggle.addEventListener("click",()=>setCollapsed(!panel.classList.contains("is-collapsed")));
})();
let groupEditItems=null;
let groupEditCandidate=null;
function closeGroupEditor(){
  $("groupEditModal").classList.add("hidden");
  groupEditItems=null;groupEditCandidate=null;
}
function startEditingGroup(group){
  groupEditItems=[...group.items];groupEditCandidate=null;
  const first=group.items[0];
  $("groupEditStopNumber").textContent=[...new Set(group.items.map(item=>String(item.stop||"").trim()).filter(Boolean))].join(" / ")||"Não informado";
  $("groupEditPackages").textContent=String(group.items.length);
  $("groupEditAddressSearch").value="";
  $("groupEditAddress").value=group.address||first.address||"";
  $("groupEditNeighborhood").value=group.neighborhood||first.neighborhood||"";
  $("groupEditObservation").value=[...new Set(group.items.map(item=>String(item.observation||"").trim()).filter(Boolean))].join(" / ");
  $("groupEditAddressResults").replaceChildren();
  $("groupEditStatus").textContent="Endereço atual carregado. Pesquise outro endereço ou mantenha este.";
  $("groupEditModal").classList.remove("hidden");
}
$("groupEditClose").addEventListener("click",closeGroupEditor);
$("groupEditCancel").addEventListener("click",closeGroupEditor);
$("groupEditModal").addEventListener("click",e=>{if(e.target===$("groupEditModal"))closeGroupEditor();});
$("groupEditAddressSearch").addEventListener("input",()=>{
  const input=$("groupEditAddressSearch"),results=$("groupEditAddressResults"),query=input.value.trim();
  groupEditCandidate=null;results.replaceChildren();
  if(query.length<3){$("groupEditStatus").textContent="Digite pelo menos 3 caracteres para buscar sugestões.";return;}
  clearTimeout(window.groupEditSearchTimer);
  window.groupEditSearchTimer=setTimeout(async()=>{
    try{
      $("groupEditStatus").textContent="Buscando endereços...";
      const params=new URLSearchParams({text:query,format:"json",lang:"pt",limit:"6",filter:"countrycode:br",bias:"proximity:-48.9530,-16.3281"});
      const response=await geoapifyRequest("autocomplete",params);
      if(!response.ok)throw new Error("Falha ao consultar a Geoapify.");
      const data=await response.json(),items=Array.isArray(data.results)?data.results:[];
      if(!items.length){$("groupEditStatus").textContent="Nenhuma sugestão encontrada. Você também pode manter ou editar o endereço manualmente.";return;}
      items.forEach(properties=>{
        const option=document.createElement("button");option.type="button";option.className="group-edit-suggestion";
        option.textContent=properties.formatted||properties.address_line1||"Endereço sugerido";
        option.addEventListener("click",()=>{
          const d=geoapifyAddressData(properties),formatted=properties.formatted||option.textContent;
          $("groupEditAddress").value=formatted;
          if(d.neighborhood)$("groupEditNeighborhood").value=d.neighborhood;
          groupEditCandidate={address:formatted,postal:d.postal,lat:properties.lat??"",lng:properties.lon??"",neighborhood:d.neighborhood,city:d.city};
          results.replaceChildren();$("groupEditStatus").textContent="Sugestão selecionada. Confira os dados e salve.";
        });
        results.append(option);
      });
      $("groupEditStatus").textContent="Selecione o endereço correto na lista.";
    }catch(error){$("groupEditStatus").textContent=error.message||"Não foi possível buscar sugestões.";}
  },300);
});
$("groupEditForm").addEventListener("submit",e=>{
  e.preventDefault();if(!groupEditItems?.length)return;
  const address=$("groupEditAddress").value.trim(),neighborhood=$("groupEditNeighborhood").value.trim(),observation=$("groupEditObservation").value.trim();
  if(!address){$("groupEditStatus").textContent="Informe o endereço da parada.";return;}
  const addressChanged=groupEditItems.some(item=>normalizeAddress(item.address)!==normalizeAddress(address));
  groupEditItems.forEach(item=>{
    item.address=address;item.neighborhood=neighborhood;item.observation=observation;
    if(!Array.isArray(item.values))item.values=[];
    while(item.values.length<10)item.values.push("");
    item.values[4]=address;item.values[5]=neighborhood;
    if(groupEditCandidate){
      item.city=groupEditCandidate.city||item.city||"";
      item.values[6]=item.city;item.values[7]=groupEditCandidate.postal||"";
      item.values[8]=groupEditCandidate.lat??"";item.values[9]=groupEditCandidate.lng??"";
      item._lat=groupEditCandidate.lat;item._lng=groupEditCandidate.lng;
    }else if(addressChanged){item.values[8]="";item.values[9]="";delete item._lat;delete item._lng;}
  });
  closeGroupEditor();save();render();
});
function cancelEditing(){
  editingItems=null;
  $("stopForm").reset();
  $("stopNumber").disabled=false;
  $("formTitle").textContent="Adicionar pacote manualmente";
  $("validateButton").textContent="Salvar pacote";
  $("cancelEditButton").classList.add("hidden");
  selectedAddressCandidate=null;
}
$("cancelEditButton").addEventListener("click",cancelEditing);
$("stopForm").addEventListener("submit",e=>{
  e.preventDefault();
  const stop=$("stopNumber").value.trim(), address=$("address").value.trim(), neighborhood=$("neighborhood").value.trim(), observation=$("observation").value.trim();
  if(!stop||!address)return;
  const candidate=selectedAddressCandidate&&normalizeAddress(selectedAddressCandidate.display_name)===normalizeAddress(address)?selectedAddressCandidate:null;
  const finalNeighborhood=candidate?candidate._neighborhood||neighborhood:neighborhood;
  const city=candidate?candidate._city||(editingItems?.[0]?.city||""):(editingItems?.[0]?.city||"");
  if(editingItems){
    const addressChanged=editingItems.some(item=>normalizeAddress(item.address)!==normalizeAddress(address));
    editingItems.forEach(item=>{
      item.address=address;item.neighborhood=finalNeighborhood;item.observation=observation;item.city=city;
      if(!Array.isArray(item.values))item.values=[];
      while(item.values.length<10)item.values.push("");
      item.values[4]=address;item.values[5]=finalNeighborhood;item.values[6]=city;
      if(candidate){item.values[7]=candidate._postal||"";item.values[8]=candidate._lat??"";item.values[9]=candidate._lng??"";item._lat=candidate._lat;item._lng=candidate._lng;}
      else if(addressChanged){item.values[8]="";item.values[9]="";delete item._lat;delete item._lng;}
    });
    cancelEditing();save();setMapboxAddressStatus("Endereço atualizado nos pacotes selecionados.");
  }else{
    if(stops.some(s=>String(s.stop)===stop)){showValidation("bad","Número já cadastrado","Já existe um registro com esse número de parada. Escolha outro número.");return;}
    const values=["","",stop,"",address,finalNeighborhood,city,candidate?candidate._postal||"":"",candidate?candidate._lat??"":"",candidate?candidate._lng??"":""];
    stops.push({stop,address,neighborhood:finalNeighborhood,city,observation,values,...(candidate?{_lat:candidate._lat,_lng:candidate._lng}:{})});
    selectedAddressCandidate=null;
    $("validationBox").classList.add("hidden");
    $("stopForm").reset();save();$("stopNumber").focus();
    setMapboxAddressStatus("Pacote salvo na rota.");
  }
});
$("clearButton").onclick=()=>{if(!stops.length)return;if(confirm("Apagar todos os pacotes desta rota?")){try{registerDeletedStops(stops.map(stop=>stop&&stop._syncId));}catch(_){}stops=[];save();}};
function spokenStopNumber(transcript){
  const raw=String(transcript||"").trim();
  const digitMatch=raw.match(/\d+/);
  if(digitMatch)return String(Number(digitMatch[0]));
  const text=normalize(raw).replace(/-/g," ").replace(/\s+/g," ").trim()
    .replace(/^(numero|parada)\s+/,"").replace(/\s+(numero|parada)$/,"");
  const units={zero:0,um:1,uma:1,dois:2,duas:2,tres:3,quatro:4,cinco:5,seis:6,sete:7,oito:8,nove:9,dez:10,onze:11,doze:12,treze:13,catorze:14,quatorze:14,quinze:15,dezesseis:16,dezessete:17,dezoito:18,dezenove:19};
  const tens={vinte:20,trinta:30,quarenta:40,cinquenta:50,sessenta:60,setenta:70,oitenta:80,noventa:90};
  if(text==="cem"||text==="cento")return "100";
  if(units[text]!==undefined)return String(units[text]);
  if(tens[text]!==undefined)return String(tens[text]);
  const parts=text.split(" e ").flatMap(part=>part.split(" ")).filter(Boolean);
  let total=0;
  for(const part of parts){
    if(part==="cento"||part==="cem"){total+=100;continue;}
    if(tens[part]!==undefined){total+=tens[part];continue;}
    if(units[part]!==undefined){total+=units[part];continue;}
    return null;
  }
  return total>0&&total<=999?String(total):null;
}
function formatSpokenAddress(value){
  const cleaned=String(value||"").trim().replace(/\s+(?:n[uú]mero|n[º°o])\s+(?=\d)/i," ");
  const parsed=splitStreetAndNumber(cleaned);
  return parsed.number&&parsed.street?`${parsed.street}, ${parsed.number}`:cleaned;
}
function startVoice(targetId,buttonId,fieldName){
  const SpeechRecognition=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!SpeechRecognition){showValidation("bad","Ditado não disponível","Abra o aplicativo no Chrome atualizado e permita o uso do microfone.");return;}
  const button=$(buttonId),field=$(targetId),recognition=new SpeechRecognition();
  recognition.lang="pt-BR";recognition.interimResults=false;recognition.maxAlternatives=3;recognition.continuous=false;
  button.textContent="Ouvindo…";button.disabled=true;button.setAttribute("aria-pressed","true");
  recognition.onresult=e=>{
    const alternatives=Array.from(e.results[0]||[]).map(result=>result.transcript.trim()).filter(Boolean);
    if(targetId==="stopNumber"){
      let number=null;
      for(const phrase of alternatives){number=spokenStopNumber(phrase);if(number!==null)break;}
      if(number===null){showValidation("bad","Não entendi o número","Fale apenas o número da parada, por exemplo: dois, quinze ou vinte e cinco.");return;}
      field.value=number;
    }else{
      const phrase=alternatives[0]||"";
      if(!phrase){showValidation("bad","Não ouvi o bairro","Fale novamente, aproximando-se do microfone.");return;}
      field.value=targetId==="address"?formatSpokenAddress(phrase):phrase;
    }
    field.dispatchEvent(new Event("input",{bubbles:true}));
    field.dispatchEvent(new Event("change",{bubbles:true}));
    field.focus();
  };
  recognition.onerror=e=>{
    const messages={ "not-allowed":"Permita o acesso ao microfone nas configurações do navegador.","no-speech":"Não detectei sua fala. Toque no microfone e tente novamente.","audio-capture":"O celular não disponibilizou o microfone.","network":"Falha de conexão durante o reconhecimento de voz."};
    showValidation("bad","Falha no ditado",messages[e.error]||`Não consegui reconhecer ${fieldName}. Tente novamente.`);
  };
  recognition.onnomatch=()=>showValidation("bad","Não entendi","Fale novamente de forma clara.");
  recognition.onend=()=>{button.textContent="🎙";button.disabled=false;button.setAttribute("aria-pressed","false");};
  try{recognition.start();}catch(error){button.textContent="🎙";button.disabled=false;button.setAttribute("aria-pressed","false");showValidation("bad","Não foi possível iniciar o microfone","Toque novamente em alguns segundos.");}
}
$("voiceAddress").onclick=()=>startVoice("address","voiceAddress","endereço");
$("voiceMapboxSearch").onclick=()=>startVoice("mapboxAddressSearch","voiceMapboxSearch","endereço para pesquisa");
$("voiceGoogleMapsSearch").addEventListener("click",()=>{
 const input=$("googleMapsWebSearch"),button=$("voiceGoogleMapsSearch");
 const SpeechRecognition=window.SpeechRecognition||window.webkitSpeechRecognition;
 if(!input||!button)return;
 if(!SpeechRecognition){showValidation("bad","Ditado não disponível","Abra o Gama Route no Chrome atualizado e permita o microfone.");return;}
 const recognition=new SpeechRecognition();
 recognition.lang="pt-BR";recognition.continuous=false;recognition.interimResults=false;recognition.maxAlternatives=5;
 button.disabled=true;button.textContent="Ouvindo…";button.setAttribute("aria-pressed","true");
 recognition.onresult=event=>{
  const results=Array.from(event.results?.[0]||[]);
  const transcript=results.map(item=>String(item.transcript||"").trim()).find(Boolean)||"";
  if(!transcript){showValidation("bad","Não reconheci o endereço","Fale novamente, de forma clara.");return;}
  input.value=transcript;
  input.dispatchEvent(new Event("input",{bubbles:true}));
  input.dispatchEvent(new Event("change",{bubbles:true}));
  input.focus();
 };
 recognition.onerror=event=>{
  const messages={"not-allowed":"Permita o acesso ao microfone nas configurações do navegador.","no-speech":"Não detectei sua fala. Toque no microfone e tente novamente.","audio-capture":"O celular não disponibilizou o microfone.","network":"Falha de conexão durante o reconhecimento de voz."};
  showValidation("bad","Falha no ditado",messages[event.error]||"Não consegui reconhecer o endereço. Tente novamente.");
 };
 recognition.onend=()=>{button.disabled=false;button.textContent="🎙";button.setAttribute("aria-pressed","false");};
 try{recognition.start();}catch(error){button.disabled=false;button.textContent="🎙";button.setAttribute("aria-pressed","false");showValidation("bad","Não foi possível iniciar o microfone","Toque novamente em alguns segundos.");}
});
$("voiceStopNumber").onclick=()=>startVoice("stopNumber","voiceStopNumber","número da parada");
$("voiceNeighborhood").onclick=()=>startVoice("neighborhood","voiceNeighborhood","bairro");
function showExportFallback(blob,filename,msg){
  const url=URL.createObjectURL(blob);
  showValidation("success","Arquivo gerado",msg);
  const shareButton=document.createElement("button");
  shareButton.type="button";
  shareButton.className="confirm";
  shareButton.textContent="Compartilhar / salvar arquivo";
  shareButton.style.display="block";
  shareButton.style.width="100%";
  shareButton.style.minHeight="46px";
  shareButton.style.borderRadius="11px";
  shareButton.style.fontWeight="750";
  shareButton.style.marginTop="10px";
  shareButton.onclick=async()=>{
    try{
      const file=new File([blob],filename,{type:blob.type||"application/octet-stream"});
      const canShareFiles=!!navigator.share&&(!navigator.canShare||navigator.canShare({files:[file]}));
      if(canShareFiles){
        await navigator.share({files:[file],title:filename});
        showValidation("success","Compartilhamento aberto","Se ainda não salvou, escolha um destino na tela do Android.");
      }else{
        const opened=window.open(url,"_blank");
        if(!opened)showValidation("bad","Abertura bloqueada","Abra o Gama Route no Chrome para salvar o arquivo.");
      }
    }catch(err){
      if(err.name!=="AbortError")showValidation("bad","Falha ao abrir opções de salvamento",err.message||"Abra o Gama Route no Chrome e tente novamente.");
    }
  };
  const fallback=document.createElement("a");
  fallback.href=url;
  fallback.download=filename;
  fallback.textContent="Tentar baixar pelo navegador";
  fallback.style.display="block";
  fallback.style.marginTop="12px";
  fallback.style.textAlign="center";
  fallback.style.padding="12px";
  fallback.style.textDecoration="underline";
  $("validationBox").append(shareButton,fallback);
  setTimeout(()=>URL.revokeObjectURL(url),10*60*1000);
}
function blobToBase64(blob){
  return new Promise((resolve,reject)=>{
    const r=new FileReader();
    r.onload=()=>{const s=String(r.result||"");const i=s.indexOf(",");resolve(i>=0?s.slice(i+1):"");};
    r.onerror=()=>reject(r.error||new Error("Falha ao ler o arquivo."));
    r.readAsDataURL(blob);
  });
}
function saveViaGamaDrive(blob,filename){
  return new Promise(async(resolve,reject)=>{
    let done=false;
    const requestId="shopee-"+Date.now()+"-"+Math.random().toString(36).slice(2);
    const finish=(fn,v)=>{if(done)return;done=true;window.removeEventListener("message",onMsg);clearTimeout(timer);fn(v);};
    const onMsg=e=>{
      const m=e.data;
      if(e.source!==window.parent||!m||m.type!=="GAMA_SHOPEE_EXPORT_RESULT"||m.requestId!==requestId)return;
      if(m.ok)finish(resolve);else finish(reject,new Error(m.error||"Falha ao salvar."));
    };
    const timer=setTimeout(()=>finish(reject,new Error("O Gama Drive não respondeu.")),120000);
    window.addEventListener("message",onMsg);
    try{
      const data=await blobToBase64(blob);
      const mime=(blob.type||"application/octet-stream").split(";")[0];
      window.parent.postMessage({type:"GAMA_SHOPEE_EXPORT",requestId,name:filename,mimeType:mime,data},"*");
    }catch(err){finish(reject,err);}
  });
}
async function showExportDownload(blob,filename){
  if(window.parent!==window){
    showValidation("success","Abrindo salvamento",`Escolha onde salvar: ${filename}`);
    try{
      await saveViaGamaDrive(blob,filename);
      showValidation("success","Arquivo salvo",`${filename} foi gravado no local escolhido.`);
      return true;
    }catch(err){
      if(/cancel/i.test(err.message||""))showValidation("bad","Salvamento cancelado","Nenhum arquivo foi salvo.");
      else showExportFallback(blob,filename,"Falha no salvamento nativo: "+(err.message||"erro desconhecido"));
      return false;
    }
  }
  const url=URL.createObjectURL(blob);
  const a=document.createElement("a");
  a.href=url;a.download=filename;a.style.display="none";
  document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),10*60*1000);
  showExportFallback(blob,filename,`Download iniciado: ${filename}. Se não aparecer em Downloads, use as opções abaixo.`);
  return true;
}
window.shopeeRouteExportFile=showExportDownload;
$("exportButton").onclick=async()=>{
  const btn=$("exportButton");btn.disabled=true;btn.textContent="Gerando Excel...";
  try{
    if(!window.ExcelJS)throw new Error("A biblioteca Excel não carregou. Conecte-se à internet e atualize a página.");
    const filename=`Shopee_Rota_Anapolis_${new Date().toISOString().slice(0,10)}.xlsx`;
    const workbook=new ExcelJS.Workbook();const sheet=workbook.addWorksheet("Sheet1");
    sheet.addRow(HEADERS);sheet.getRow(1).font={bold:true};sheet.views=[{state:"frozen",ySplit:1}];
    const groupedRows=exportGroupedRows(groupStops());
    groupedRows.forEach(values=>sheet.addRow(values));
    sheet.autoFilter={from:"A1",to:`J${Math.max(1,stops.length+1)}`};
    const out=await workbook.xlsx.writeBuffer();
    const blob=new Blob([out],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
    const saved=await showExportDownload(blob,filename);
    btn.textContent=saved?"Arquivo salvo":"Exportar planilha Excel Shopee";
    setTimeout(()=>btn.textContent="Exportar planilha Excel Shopee",2500);
  }catch(err){
    if(err.name==="AbortError")showValidation("bad","Salvamento cancelado","Você cancelou a escolha do local. Nenhum arquivo foi salvo.");
    else showValidation("bad","Erro ao exportar",err.message||"Não foi possível gerar o arquivo.");
    btn.textContent="Exportar planilha Excel Shopee";
  }finally{btn.disabled=stops.length===0;}
};
function csvEscape(value){const s=String(value??"");return `"${s.replace(/"/g,'""')}"`;}
async function shareExportFile(blob,filename){
  const file=new File([blob],filename,{type:blob.type||"application/octet-stream"});
  const canShareFiles=!!navigator.share&&(!navigator.canShare||navigator.canShare({files:[file]}));
  if(!canShareFiles)return false;
  await navigator.share({files:[file],title:filename});
  return true;
}
$("csvButton").onclick=async()=>{
  const btn=$("csvButton");btn.disabled=true;btn.textContent="Gerando CSV...";
  try{
    const filename=`Gama_Route_${new Date().toISOString().slice(0,10)}.csv`;
    const groups=groupStops();
    const rows=[HEADERS,...exportGroupedRows(groups)];
    const output="\uFEFF"+rows.map(row=>row.map(csvEscape).join(",")).join("\r\n");
    const blob=new Blob([output],{type:"text/csv;charset=utf-8"});
    let shared=false;
    try{shared=await shareExportFile(blob,filename);}catch(err){if(err.name==="AbortError")throw err;shared=false;}
    if(shared){
      showValidation("success","Compartilhamento aberto","Escolha um app na tela do Android (por exemplo, o Circuit).");
      btn.textContent="Compartilhado";
    }else{
      const saved=await showExportDownload(blob,filename);
      btn.textContent=saved?"Arquivo salvo":"Exportar CSV agrupado para Circuit";
    }
    setTimeout(()=>btn.textContent="Exportar CSV agrupado para Circuit",2500);
  }catch(err){
    if(err.name!=="AbortError")showValidation("bad","Erro ao exportar CSV",err.message||"Não foi possível gerar o arquivo.");
    btn.textContent="Exportar CSV agrupado para Circuit";
  }finally{btn.disabled=stops.length===0;}
};
window.addEventListener("online",()=>$("connectionStatus").textContent="Conectado");
window.addEventListener("offline",()=>$("connectionStatus").textContent="Sem internet");
/* Roteirizador interno: execução, status e progresso persistidos neste aparelho. */
const ACTIVE_ROUTE_KEY="shopeeRouteActivePlan";const ROUTE_HISTORY_KEY="shopeeRouteHistory";
let activeRoute=null,routeMap=null,routeLine=null,routePastLine=null,routeStopsLayer=null,routeUserMarker=null,routeWatchId=null,routeCurrentPosition=null,routeSelectedId=null,routeNavigating=false,routeLastInstruction=-1,routeNavLeg=null,routeFollowMap=true,routeBackState=null,routeLastSpokenText='',routeLastRerouteAt=0,routeInstructionRerouting=false,routeHeading=0,routeLastGpsPoint=null,routeLastGpsAt=0;
let routeStopMarkers=[],routeClusterLayer=null,routeClusterBound=false;

let routeAddressLabelsVisible=localStorage.getItem('shopeeRouteAddressLabels')!=='false',routeAddressLabelsControl=null,routeAddressBold=localStorage.getItem('shopeeRouteAddressBold')!=='false',routeMapDark=localStorage.getItem('shopeeRouteMapDark')==='true',routeMapTileLayer=null;
try{activeRoute=JSON.parse(localStorage.getItem(ACTIVE_ROUTE_KEY)||"null");if(activeRoute?.finishedAt)activeRoute=null;routeSelectedId=activeRoute?.stops?.some(s=>s.id===activeRoute.selectedStopId&&s.status==="pending")?activeRoute.selectedStopId:(activeRoute?.stops?.find(s=>s.status==="pending")?.id||null);}catch(error){activeRoute=null;}
function routeSave(){
 if(!activeRoute)return;
 if(routeSelectedId&&activeRoute.stops?.some(s=>s.id===routeSelectedId&&s.status==="pending"))activeRoute.selectedStopId=routeSelectedId;
 activeRoute.mapVisible=!!$("routeMapCanvas")?.classList.contains("map-visible");
 const serialized=JSON.stringify(activeRoute);
 if(localStorage.getItem(ACTIVE_ROUTE_KEY)!==serialized){localStorage.setItem(ACTIVE_ROUTE_KEY,serialized);window.dispatchEvent(new Event("shopee-route-local-change"));}
}
function routeRestoreActiveScreen(){
 if(!activeRoute||activeRoute.finishedAt)return;
 const screen=$("routeScreen"),main=document.querySelector("main");
 if(!screen||!main)return;
 routeBackState="screen";$("routeTitle").textContent="Retomando rota";
 screen.classList.remove("hidden");main.classList.add("hidden");document.body.classList.add("route-home");
 if(location.hash!=="#route-screen")history.pushState({shopeeRoute:"screen"},"","#route-screen");
 routeRender();
 if(activeRoute.mapVisible){
  const canvas=$("routeMapCanvas");canvas?.classList.add("map-visible");if($("routeToggleMap"))$("routeToggleMap").textContent="Ocultar mapa";
  routeInitMap().then(()=>routeDraw()).catch(error=>console.warn("Não foi possível restaurar o mapa da rota:",error));
 }
}
function routeDistance(a,b){return distanceMeters(a,b);}
function routeCoord(item){
 const c=coordinates(item);if(c)return c;
 const lat=Number(item.lat),lng=Number(item.lng);
 return Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180&&(lat!==0||lng!==0)?{lat,lng}:null;
}
function routeGroupId(group,index){return "r"+index+"-"+normalizeAddress(group.address).replace(/[^a-z0-9]/g,"").slice(0,18);}
function routeCurrentStop(){return activeRoute?.stops.find(s=>s.id===routeSelectedId&&s.status==="pending")||activeRoute?.stops.find(s=>s.status==="pending")||null;}
async function routeSelectStop(stop){if(!stop)return;if(stop.status!=="pending"&&!window.historyView)return;routeSelectedId=stop.id;if(!window.historyView)routeNavigating=false;routeSave();routeRender();const rs=$("routeScreen");if(rs&&!rs.classList.contains("navigation-fullscreen"))rs.classList.add("route-show-stop");if($("routeMapCanvas")?.classList.contains("map-visible")&&routeMap)routeFocusStop(stop);if(stop.status==="pending"){setGuidanceText("routeInstruction","Parada "+(stop.stopNumber||"")+" selecionada");setGuidanceText("routeInstructionDistance","Toque em Navegar para abrir Google Maps ou Waze. Ao voltar, marque a entrega.");}}
function routePending(){return activeRoute?.stops.filter(s=>s.status==="pending")||[];}
function routeStats(){
 const all=activeRoute?.stops||[],done=all.filter(s=>s.status==="delivered").length,pending=all.filter(s=>s.status==="pending").length,packages=all.reduce((n,s)=>n+s.packages,0);
 $("routeDoneCount").textContent=done;$("routePendingCount").textContent=pending;$("routePackageCount").textContent=packages;
 $("routeSummary").textContent=all.length+" paradas • "+packages+" pacotes";
}
/* (v184) Cabeçalho do cartão em dois trechos: o principal à esquerda
   ("PARADA {n} • CHEGADA HH:MM", ou só "Concluída") e a ordem à direita
   ("ordem {pos} de {total}"), menor e sem negrito (CSS .route-stop-order).
   Se os trechos não existirem (HTML antigo em cache), cai para um só texto. */
function routeSetStopHeader(mainText,orderText){
 const el=$("routeStopPosition");if(!el)return;
 const main=el.querySelector(".route-stop-main"),ord=el.querySelector(".route-stop-order");
 if(main&&ord){main.textContent=mainText;ord.textContent=orderText||"";}
 else{el.textContent=orderText?(mainText+"  •  "+orderText):mainText;}
}
window.gamaRouteSetStopHeader=routeSetStopHeader;
function routeRender(){
 if(!activeRoute)return;
 routeStats();
 const current=(window.historyView&&routeSelectedId&&activeRoute.stops.some(s=>s.id===routeSelectedId&&s.status!=="pending"))?activeRoute.stops.find(s=>s.id===routeSelectedId):routeCurrentStop(),pending=routePending(),pos=current?activeRoute.stops.findIndex(s=>s.id===current.id)+1:0;
 /* Nome da rota como no Circuit: o nome dado em "Criar rota" ou o dia da semana
    da data da rota (ex.: "sexta-feira"). Em visualização de histórico ou rota
    finalizada, o título já definido é mantido. */
 if(!window.historyView&&!activeRoute.finishedAt){
  if(activeRoute.name){$("routeTitle").textContent=activeRoute.name;}
  else{const base=activeRoute.routeDate?new Date(activeRoute.routeDate+"T12:00:00"):new Date(activeRoute.createdAt||Date.now());
   if(!Number.isNaN(base.getTime())){$("routeTitle").textContent=base.toLocaleDateString("pt-BR",{weekday:"long"});}}
 }
 /* Linha do ponto de partida, acima da lista (fora de #routeStopsList para não
    deslocar os índices que circuit.js/spoke.js/extras.js usam nas linhas). */
 const startRow=$("routeStartRow");
 if(startRow){
  startRow.hidden=false;
  const created=new Date(activeRoute.createdAt||Date.now());
  $("routeStartTime").textContent=Number.isNaN(created.getTime())?"--:--":created.toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"});
 }
 /* (v184) Cabeçalho do cartão: à esquerda só o número real da parada
    ("PARADA {stopNumber} • CHEGADA HH:MM"; sem stopNumber usa a posição),
    com a ETA que já alimenta a lista (window.shopeeEta); sem ETA, só
    "PARADA {n}". A ordem ("ordem {pos} de {total}") vai para a direita,
    menor e sem negrito. Rota concluída mostra só "Concluída". */
 const curEta=current&&typeof window.shopeeEta==="function"?(()=>{try{const r=window.shopeeEta();return r&&r.map?r.map[current.id]:null;}catch(_){return null;}})():null;
 routeSetStopHeader(current?("PARADA "+(current.stopNumber||pos)+(curEta?" • CHEGADA "+new Date(curEta).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"}):"")):"Concluída",current?("ordem "+pos+" de "+activeRoute.stops.length):"");
 const stopPosition=$("routeStopPosition");stopPosition.style.setProperty("font-family","Arial Black,system-ui,sans-serif","important");stopPosition.style.setProperty("font-weight","900","important");stopPosition.style.setProperty("-webkit-text-stroke","0.45px currentColor","important");stopPosition.style.setProperty("color","#111827","important");stopPosition.style.setProperty("font-size","15px","important");stopPosition.style.setProperty("text-shadow","none","important");
 $("routeNextAddress").textContent=current?current.address:"Todas as paradas foram processadas";
 $("routeNextDetails").textContent=current?[current.neighborhood,current.observation,current.packages+" pacote(s)"].filter(Boolean).join(" • "):"Você concluiu ou resolveu todas as paradas.";
 $("routeDelivered").disabled=!current||current.status!=="pending";$("routeFailed").disabled=!current||current.status!=="pending";$("routeNext").disabled=!current||current.status!=="pending";
 const navBtn=$("routeNavigate");if(navBtn)navBtn.disabled=!current||current.status!=="pending";
 const startNavBtn=$("routeStartNavigation");if(startNavBtn)startNavBtn.disabled=!current||current.status!=="pending"||!!window.historyView||routeNavigating;
 $("routeDistance").textContent=current&&routeCurrentPosition?("Aproximadamente "+Math.round(routeDistance(routeCurrentPosition,{lat:current.lat,lng:current.lng}))+" m da sua localização"):("GPS "+(routeCurrentPosition?"ativo":"aguardando"));
 /* Detalhes da parada atual no cartão inferior (estilo Circuit): notas, endereço,
    Parada e as ações Editar / Duplicar parada. */
 const sheetDetails=$("routeSheetDetails");
 if(sheetDetails){
  sheetDetails.replaceChildren();
  if(current){
   const orderPos=activeRoute.stops.findIndex(s=>s.id===current.id)+1;
   const mkRow=(icon,label,value,fn)=>{
    const el=fn?document.createElement("button"):document.createElement("div");
    el.className="route-sheet-row";if(fn)el.type="button";
    const ic=document.createElement("span");ic.className="route-sheet-row-icon";ic.textContent=icon;
    const tx=document.createElement("span");tx.className="route-sheet-row-text";
    const lb=document.createElement("strong");lb.textContent=label;
    tx.append(lb);
    if(value){const vl=document.createElement("small");vl.textContent=value;tx.append(vl);}
    el.append(ic,tx);
    if(fn){const ch=document.createElement("span");ch.className="route-sheet-row-chev";ch.textContent="›";el.append(ch);el.onclick=fn;}
    sheetDetails.append(el);
   };
   const place=[current.neighborhood,current.city,current.zipcode].filter(Boolean).join(", ");
   mkRow("✎","Adicionar notas",current.observation||"",()=>{if(typeof window.shopeeStopDetails==="function")window.shopeeStopDetails();else routeEditStop(current);});
   mkRow("🗺",place||current.address,"",()=>routeOpenGoogleMapsSearch(current.address));
   mkRow("📍","Parada "+(current.stopNumber||orderPos),current.originalIndex?("Originalmente "+current.originalIndex+"º"):"",null);
   mkRow("✎","Editar parada","",()=>routeEditStop(current));
   mkRow("⧉","Duplicar parada","",()=>routeDuplicateStop(current));
   /* Parada já resolvida (como no histórico do Circuit): mostra como foi marcada
      e oferece Desfazer. Parada pendente fora do histórico pode ser removida. */
   if(current.status!=="pending"){
    const when=current.updatedAt?new Date(current.updatedAt):null;
    const timeLabel=when&&!Number.isNaN(when.getTime())?(" às "+when.toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"})):"";
    mkRow(current.status==="delivered"?"✓":"✕",current.status==="delivered"?("Marcada como entregue"+timeLabel):("Marcada como não realizada"+timeLabel),current.failureReason||"",null);
    mkRow("↩","Desfazer","Voltar a parada para pendente",()=>{if(current.status==="delivered")routeUndoDelivered(current);else routeUndoFailed(current);});
   }else if(!window.historyView){
    mkRow("🗑","Remover parada","",()=>routeRemoveStop(current));
   }
  }
 }
 const list=$("routeStopsList");list.replaceChildren();
 const idMode=gamaStopIdMode();
 activeRoute.stops.forEach((stop,index)=>{
  const orderNo=index+1;
  const card=document.createElement("article");card.className="route-stop-row "+(stop.id===current?.id?"selected ":"")+(stop.status!=="pending"?"completed":"");
  const rail=document.createElement("div");rail.className="route-stop-rail";
  const badge=document.createElement("span");badge.className="route-stop-number"+(stop.status==="delivered"?" route-stop-delivered":stop.status==="failed"?" route-stop-failed":"");badge.textContent=idMode==="classic"?(stop.stopNumber||String(orderNo)):String(orderNo);badge.title=stop.status==="delivered"?"Entregue":stop.status==="failed"?"Não entregue":"Parada original";
  const etaEl=document.createElement("span");etaEl.className="route-stop-eta";etaEl.dataset.stopId=stop.id;
  rail.append(badge,etaEl);
  const info=document.createElement("div");info.className="route-stop-info";
  const name=document.createElement("strong");name.textContent=stop.address;
  const place=[stop.neighborhood,stop.city,stop.zipcode].filter(Boolean).join(", ");
  const details=document.createElement("p");details.textContent=[place,stop.packages+" pacote(s)",stop.status==="delivered"?"Entregue":stop.status==="failed"?"Não entregue":"Pendente"].filter(Boolean).join(" • ");
  info.append(name,details);
  if(idMode==="both"){
   const chip=document.createElement("span");chip.className="route-stop-id";chip.textContent="Parada "+(stop.stopNumber||orderNo);info.append(chip);info.classList.add("has-id");
  }
  if(stop.status==="pending"){
   const statusActions=document.createElement("div");statusActions.className="route-stop-status-actions";
   const delivered=document.createElement("button");delivered.type="button";delivered.className="route-list-delivered";delivered.textContent="✓ Entregue";delivered.style.cssText="background:#e4f5e9!important;color:#247a43!important;border:1px solid #65b982!important;opacity:1!important;font-weight:850;";delivered.onclick=()=>{routeSelectStop(stop);routeMark("delivered");};
   const failed=document.createElement("button");failed.type="button";failed.className="route-list-failed";failed.textContent="✕ Não entregue";failed.style.cssText="background:#fde8e8!important;color:#b83232!important;border:1px solid #e58a8a!important;opacity:1!important;font-weight:850;";failed.onclick=()=>{routeSelectStop(stop);routeMark("failed");};
   statusActions.append(delivered,failed);info.append(statusActions);
  }
  card.addEventListener("click",event=>{if(!event.target.closest("button"))routeSelectStop(stop);});
  if(stop.observation){const note=document.createElement("p");note.textContent="Obs.: "+stop.observation;info.append(note);}
  const actions=document.createElement("div");actions.className="route-row-actions";
  const select=document.createElement("button");select.type="button";select.className="edit";select.textContent="Selecionar";select.onclick=()=>routeSelectStop(stop);
  const navigate=document.createElement("button");navigate.type="button";navigate.className="edit";navigate.textContent="Navegar";navigate.onclick=()=>routeOpenListNavigation(stop);
  const edit=document.createElement("button");edit.type="button";edit.className="edit";edit.textContent="Editar";edit.onclick=()=>routeEditStop(stop);
  const adjust=document.createElement("button");adjust.type="button";adjust.className="edit";adjust.textContent="Ajustar no mapa";adjust.onclick=()=>routeBeginStopMapAdjustment(stop);
  const up=document.createElement("button");up.type="button";up.className="edit";up.textContent="↑";up.disabled=index===0;up.onclick=()=>routeMoveStop(index,-1);
  const down=document.createElement("button");down.type="button";down.className="edit";down.textContent="↓";down.disabled=index===activeRoute.stops.length-1;down.onclick=()=>routeMoveStop(index,1);
  if(stop.status==="delivered"||stop.status==="failed"){const undo=document.createElement("button");undo.type="button";undo.className="edit";undo.textContent=stop.status==="delivered"?"Desfazer entrega":"Desfazer não entrega";undo.onclick=()=>stop.status==="delivered"?routeUndoDelivered(stop):routeUndoFailed(stop);actions.append(undo);}actions.append(select,navigate,edit,adjust,up,down);card.append(rail,info,actions);list.append(card);
 });
 /* Na visualização do histórico, "Finalizar rota" vira "Marcar rota como
    finalizada" enquanto houver paradas pendentes; sem pendentes, some. A
    reotimização não se aplica a uma rota do histórico. */
 const finishBtn=$("finishRoute"),rebuildBtn=$("rebuildRoute");
 if(finishBtn){
  if(window.historyView){
   if(pending.length){finishBtn.hidden=false;finishBtn.textContent="Marcar rota como finalizada";}
   else{finishBtn.hidden=true;}
  }else{finishBtn.hidden=false;finishBtn.textContent="Finalizar rota";}
 }
 if(rebuildBtn)rebuildBtn.hidden=!!window.historyView;
 $("routeConnection").textContent=navigator.onLine?"Online":"Offline — dados salvos";
}
async function routeGetPosition(action){
 if(!navigator.geolocation)throw new Error("Este aparelho não disponibiliza GPS pelo navegador.");
 const what=action||"iniciar a rota";
 return new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(p=>{if(!Number.isFinite(p.coords.latitude)||!Number.isFinite(p.coords.longitude))return reject(new Error("O GPS retornou uma posição inválida."));if(Date.now()-p.timestamp>8000)return reject(new Error("O GPS retornou uma posição antiga. Aguarde a localização atualizar e tente novamente."));resolve({lat:p.coords.latitude,lng:p.coords.longitude});},e=>reject(new Error(e.code===1?"Permita o acesso à localização para "+what+".":e.code===3?"O GPS demorou para responder. Ative a localização precisa e tente novamente.":"Não consegui obter sua localização GPS. Confira a permissão de localização.")),{enableHighAccuracy:true,timeout:25000,maximumAge:0}));
}
/* (v179) Centralizar com GPS de verdade. Antes, o botão Centralizar da tela
   da rota só usava a última posição conhecida (ou o início da rota): com o
   GPS sem leitura, o mapa ficava parado no centro padrão de Anápolis sem
   dizer nada. Agora ele busca a posição fresca, move o mapa e o marcador do
   usuário, e mostra o motivo quando o GPS falha. */
let routeRecenterBusy=false;
async function routeRecenterOnGps(button){
 if(routeRecenterBusy)return;
 if(!routeMap){if(typeof window.gamaRouteEnsureRouteMap==="function")window.gamaRouteEnsureRouteMap();return;}
 routeFollowMap=true;routeRecenterBusy=true;
 const label=button?button.textContent:null;
 if(button){button.disabled=true;button.textContent="…";}
 try{
  const p=await routeGetPosition("centralizar o mapa");
  routeCurrentPosition=p;
  if(routeUserMarker)routeUserMarker.setLatLng([p.lat,p.lng]);
  routeCenterMapOn(p.lat,p.lng,17);
  if(routeNavigating&&typeof routeMap.setBearing==="function")routeMap.setBearing(-routeHeading);
 }catch(error){
  alert(error&&error.message?error.message:String(error));
 }finally{
  routeRecenterBusy=false;
  if(button){button.disabled=false;if(label!==null)button.textContent=label;}
 }
}
window.gamaRouteRecenterOnGps=routeRecenterOnGps;
async function routeGeocode(address,neighborhood){
 const query=[address,neighborhood,"Anápolis","Goiás","Brasil"].filter(Boolean).join(", ");
 const features=await mapboxGeocode(query,{limit:1}),center=features[0]?.center;
 if(!Array.isArray(center)||center.length<2||!Number.isFinite(Number(center[0]))||!Number.isFinite(Number(center[1])))throw new Error("Mapbox não encontrou coordenadas confiáveis para: "+address);
 return {lat:Number(center[1]),lng:Number(center[0])};
}
function routeOptimizeNearest(stops,start){
 const remaining=stops.slice(),ordered=[];let point=start;
 while(remaining.length){let best=0,bestDistance=Infinity;remaining.forEach((s,i)=>{const d=routeDistance(point,{lat:s.lat,lng:s.lng});if(d<bestDistance){best=i;bestDistance=d;}});const next=remaining.splice(best,1)[0];ordered.push(next);point={lat:next.lat,lng:next.lng};}
 return ordered;
}
function routeSequenceDistance(sequence,start){let total=0,point=start;for(const stop of sequence){const next={lat:stop.lat,lng:stop.lng};total+=routeDistance(point,next);point=next;}return total;}
function routeOptimizeShorter(stops,start){
 const candidate=routeOptimizeNearest(stops,start);let improved=true,passes=0;
 while(improved&&passes++<Math.min(30,stops.length*2)){
  improved=false;
  for(let i=0;i<candidate.length-1;i++)for(let k=i+1;k<candidate.length;k++){
   const trial=candidate.slice();trial.splice(i,k-i+1,...candidate.slice(i,k+1).reverse());
   if(routeSequenceDistance(trial,start)+0.5<routeSequenceDistance(candidate,start)){candidate.splice(0,candidate.length,...trial);improved=true;}
  }
 }
 return candidate;
}
async function routeOptimizeMapbox(stops,start,fixedEnd){
 // Optimization v1 só aceita rota aberta com início E fim fixos; sem fim definido, usa o otimizador local.
 if(!fixedEnd)return null;
 const vehicle=gamaSettings().vehicle||"scooter";
 const profile=vehicle==="walk"?"walking":vehicle==="bicycle"?"cycling":"driving-traffic";
 const points=[start,...stops.map(s=>({lat:Number(s.lat),lng:Number(s.lng)})),{lat:Number(fixedEnd.lat),lng:Number(fixedEnd.lng)}];
 if(points.length>12)return null;
 const coordinates=points.map(p=>Number(p.lng)+","+Number(p.lat)).join(";");
 const params=new URLSearchParams({source:"first",destination:"last",roundtrip:"false",overview:"false",access_token:mapboxToken()});
 const response=await fetch("https://api.mapbox.com/optimized-trips/v1/mapbox/"+profile+"/"+coordinates+"?"+params.toString());
 const data=await response.json().catch(()=>({}));
 if(!response.ok||data.code!=="Ok"||!Array.isArray(data.waypoints)||data.waypoints.length!==points.length)throw new Error(data.message||data.code||("Mapbox Optimization respondeu HTTP "+response.status));
 const ordered=data.waypoints.map((waypoint,inputIndex)=>({inputIndex,order:Number(waypoint.waypoint_index)}))
  .filter(item=>item.inputIndex>0&&item.inputIndex<=stops.length)
  .sort((a,b)=>a.order-b.order)
  .map(item=>stops[item.inputIndex-1]);
 if(ordered.length!==stops.length)throw new Error("Mapbox não retornou a sequência completa das paradas.");
 return ordered;
}
/* Traçado completo da rota no mapa.
   A mesma API de rotas do trecho atual (Geoapify, via geoapifyRequest), mas com
   todos os pontos de passagem numa só chamada (em pedaços de até 20 waypoints).
   O traçado fica em activeRoute.geometry e é persistido por routeSave(), então
   sobrevive a fechar e reabrir o app. Sem internet ou se a API falhar, desenha
   linhas retas ligando as paradas em ordem — sempre melhor que nada — e tenta
   o traçado real de novo quando voltar a ficar online. */
let routeRoadLineToken=0,routeRoadLineTimer=null,routeRoadLineBusy=false,routeRoadLineFailedFor="";
function routeRoadLinePoints(){
 if(!activeRoute||!activeRoute.stops?.length)return null;
 const points=[];
 const push=(lat,lng)=>{lat=Number(lat);lng=Number(lng);if(!Number.isFinite(lat)||!Number.isFinite(lng))return;const last=points[points.length-1];if(last&&routeDistance(last,{lat,lng})<10)return;points.push({lat,lng});};
 if(activeRoute.start)push(activeRoute.start.lat,activeRoute.start.lng);
 activeRoute.stops.forEach(s=>push(s.lat,s.lng));
 return points.length>1?points:null;
}
function routeRoadLineSignature(){
 const points=routeRoadLinePoints();if(!points)return "";
 return JSON.stringify(points.map(p=>[Math.round(p.lat*1e5)/1e5,Math.round(p.lng*1e5)/1e5]));
}
function routeRoadLineIsFresh(){
 if(!activeRoute||!activeRoute.geometry?.length||activeRoute.geometryStraight)return false;
 return activeRoute.geometrySignature===routeRoadLineSignature();
}
function routeStraightRoadFeature(points){
 return {type:"Feature",properties:{},geometry:{type:"LineString",coordinates:points.map(p=>[p.lng,p.lat])}};
}
function routeApplyStraightRoadLine(){
 const points=routeRoadLinePoints();if(!points)return false;
 activeRoute.geometry=[routeStraightRoadFeature(points)];
 activeRoute.geometryStraight=true;
 activeRoute.geometrySignature=routeRoadLineSignature();
 routeSave();
 return true;
}
function routeScheduleRoadLine(){
 if(!activeRoute||!routeMap||routeRoadLineTimer||routeRoadLineBusy||routeRoadLineIsFresh())return;
 if(routeRoadLineFailedFor&&routeRoadLineFailedFor===routeRoadLineSignature())return;
 routeRoadLineTimer=setTimeout(()=>{routeRoadLineTimer=null;routeFetchRoadLine().catch(()=>{});},400);
}
async function routeFetchRoadLine(){
 if(!activeRoute)return false;const points=routeRoadLinePoints();if(!points)return false;
 const signature=routeRoadLineSignature();if(routeRoadLineIsFresh())return true;if(routeRoadLineBusy)return false;
 routeRoadLineBusy=true;const token=++routeRoadLineToken;
 try{
  routeApplyStraightRoadLine();routeDraw();
  if(!navigator.onLine){routeRoadLineFailedFor=signature;return false;}
  await mapboxTokenReady;if(!mapboxToken()){routeRoadLineFailedFor=signature;return false;}
  const features=[];let start=0;
  while(start<points.length-1){
   const chunk=points.slice(start,Math.min(start+25,points.length));
   const route=await mapboxDirections(chunk,{steps:false});if(token!==routeRoadLineToken)return false;
   features.push({type:"Feature",properties:{source:"mapbox",time:route.duration,distance:route.distance,legs:route.legs||[]},geometry:route.geometry});
   start+=chunk.length-1;
  }
  if(token!==routeRoadLineToken)return false;
  activeRoute.geometry=features;activeRoute.geometryStraight=false;activeRoute.geometrySignature=signature;routeRoadLineFailedFor="";
  routeSave();routeDraw();return true;
 }catch(error){console.warn("Mapbox Directions não conseguiu calcular o traçado:",error);routeRoadLineFailedFor=signature;return false;}
 finally{routeRoadLineBusy=false;}
}
function routeFetchNavigationLeg(stop){
 if(!navigator.onLine)throw new Error("Conecte-se à internet para calcular a rota pelas ruas.");
 const from=routeCurrentPosition||activeRoute.start;if(!from)throw new Error("A localização de origem ainda não está disponível.");
 const route=await mapboxDirections([from,{lat:Number(stop.lat),lng:Number(stop.lng)}],{steps:true});
 const feature={type:"Feature",properties:{time:route.duration,distance:route.distance,source:"mapbox",legs:route.legs||[]},geometry:route.geometry};
 routeNavLeg=feature;activeRoute.currentLeg=feature;activeRoute.currentLegFor=stop.id;activeRoute.instructions=[];
 (route.legs||[]).forEach(leg=>(leg.steps||[]).forEach(step=>{
  const point=step.maneuver?.location,instruction=step.maneuver?.instruction||"Siga pela rota indicada";
  if(Array.isArray(point)&&point.length>=2&&Number.isFinite(Number(point[0]))&&Number.isFinite(Number(point[1])))activeRoute.instructions.push({...step,instructionText:instruction,_point:{lat:Number(point[1]),lng:Number(point[0])}});
 }));
 activeRoute.currentLegGeometry=feature;routeLastInstruction=-1;routeSave();routeDraw();
}
function routeSpeakInstruction(text){
 if(!("speechSynthesis" in window)||!text)return;
 if(routeLastSpokenText===text)return;
 routeLastSpokenText=text;
 try{window.speechSynthesis.cancel();const utterance=new SpeechSynthesisUtterance(text);utterance.lang="pt-BR";utterance.rate=1;window.speechSynthesis.speak(utterance);}catch(_){}
}
function routeUpdateGuidance(){
 if(!routeNavigating||!routeCurrentPosition)return;
 const stop=routeCurrentStop();if(!stop){setGuidanceText("routeInstruction","Rota concluída");setGuidanceText("routeNavRemaining","—");setGuidanceText("routeNavEta","");setGuidanceText("routeNavDistance","—");return;}
 const distance=routeDistance(routeCurrentPosition,{lat:stop.lat,lng:stop.lng});
 const steps=activeRoute.instructions||[];
 let nextIndex=steps.findIndex((step,index)=>index>=Math.max(0,routeLastInstruction)&&step._point&&routeDistance(routeCurrentPosition,step._point)>22);
 if(nextIndex<0)nextIndex=Math.max(0,steps.length-1);
 const step=steps[nextIndex],instruction=step?.instructionText||"Siga pela rota indicada";
 const stepDistance=step?routeDistance(routeCurrentPosition,step._point):distance;
 const geometry=routeNavLeg?.geometry||{},raw=geometry.coordinates||[],line=geometry.type==="MultiLineString"?raw.flat():raw;
 let nearestIndex=0,nearestDistance=Infinity,totalMeters=0,remainingMeters=0;
 for(let i=0;i<line.length;i++){const p=line[i];if(!p)continue;const d=routeDistance(routeCurrentPosition,{lat:Number(p[1]),lng:Number(p[0])});if(d<nearestDistance){nearestDistance=d;nearestIndex=i;}}
 for(let i=1;i<line.length;i++){const a={lat:Number(line[i-1][1]),lng:Number(line[i-1][0])},b={lat:Number(line[i][1]),lng:Number(line[i][0])},segment=routeDistance(a,b);totalMeters+=segment;if(i>nearestIndex)remainingMeters+=segment;}
 const routeSeconds=Number(routeNavLeg?.properties?.time)||0;
 const etaMinutes=totalMeters>0&&routeSeconds>0?Math.max(1,Math.round(routeSeconds*(remainingMeters/totalMeters)/60)):null;
 const remainingLabel=remainingMeters>0?(remainingMeters<1000?Math.round(remainingMeters)+" m":(remainingMeters/1000).toFixed(1).replace(".",",")+" km"):((distance<1000?Math.round(distance)+" m":(distance/1000).toFixed(1).replace(".",",")+" km"));
 setGuidanceText("routeGuidanceLabel","NAVEGAÇÃO");
 setGuidanceText("routeInstruction",instruction);
 /* Faixa de navegação (estilo Circuit): a próxima instrução aparece como
    "Depois, ..."; a barra inferior mostra o tempo restante, a chegada e a distância. */
 const nextStep=steps[nextIndex+1],nextInstruction=nextStep?.instructionText||"";
 setGuidanceText("routeInstructionDistance",nextInstruction?("Depois, "+nextInstruction):(step?"Em "+(stepDistance<1000?Math.round(stepDistance)+" m":(stepDistance/1000).toFixed(1).replace(".",",")+" km")+" • ":"")+"Faltam "+remainingLabel+(etaMinutes?" • cerca de "+etaMinutes+" min":" até a parada"));
 const etaTime=etaMinutes?new Date(Date.now()+etaMinutes*60000):null;
 setGuidanceText("routeNavRemaining",etaMinutes?etaMinutes+" min":"—");
 setGuidanceText("routeNavEta",etaTime?("chegada "+etaTime.toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"})):"");
 setGuidanceText("routeNavDistance",remainingLabel);
 if(nextIndex!==routeLastInstruction){routeLastInstruction=nextIndex;routeSpeakInstruction(instruction);}
 if(distance<35){setGuidanceText("routeInstruction","Você chegou à parada");setGuidanceText("routeGuidanceLabel","DESTINO");setGuidanceText("routeNavRemaining","Você chegou");setGuidanceText("routeNavEta","");setGuidanceText("routeNavDistance","0 m");routeSpeakInstruction("Você chegou ao destino");}
 if(!routeInstructionRerouting&&(routeLastRerouteAt===0||Date.now()-routeLastRerouteAt>4500)){
  const coords=routeNavLeg?.geometry?.coordinates||[];
  const line=Array.isArray(coords[0]?.[0])?coords.flat():coords;
  let nearest=Infinity;for(let i=0;i<line.length;i+=Math.max(1,Math.floor(line.length/80))){const p=line[i];if(p)nearest=Math.min(nearest,routeDistance(routeCurrentPosition,{lat:Number(p[1]),lng:Number(p[0])}));}
  if(nearest>55){routeLastRerouteAt=Date.now();routeInstructionRerouting=true;const rerouteStopId=stop.id;routeFetchNavigationLeg(stop).then(()=>{if(routeCurrentStop()?.id===rerouteStopId){routeLastInstruction=-1;routeUpdateGuidance();}}).catch(()=>{}).finally(()=>{routeInstructionRerouting=false;});}
 }
}

async function routeMark(status){
 const wasNavigating=routeNavigating;
 const current=routeCurrentStop();if(!current)return;
 current.status=status;current.updatedAt=new Date().toISOString();
 if(status==="failed"){const reason=prompt("Motivo da não entrega (opcional):","");current.failureReason=reason||"";}
 const next=routePending()[0];routeSelectedId=next?.id||null;routeNavLeg=null;routeLastInstruction=-1;routeLastSpokenText="";activeRoute.instructions=[];activeRoute.currentLeg=null;activeRoute.currentLegFor=null;activeRoute.currentLegGeometry=null;routeSave();routeRender();routeDraw();
 if(next){
  routeFocusStop(next);
  if(wasNavigating){
   setGuidanceText("routeInstruction","Calculando caminho para a próxima parada...");
   setGuidanceText("routeGuidanceLabel","CALCULANDO ROTA");
   try{await routeFetchNavigationLeg(next);routeNavigating=true;routeFollowMap=true;routeUpdateGuidance();}
   catch(error){routePauseNavigation();alert("A entrega foi registrada, mas não consegui calcular a próxima rota: "+(error.message||String(error)));}
  }else{setGuidanceText("routeInstruction","Próxima parada: "+next.address);try{await routeFetchNavigationLeg(next);}catch(error){console.warn("Não foi possível atualizar o traçado:",error);}}
 }else{
  routePauseNavigation();$("routeNextAddress").textContent="Rota concluída";$("routeNextDetails").textContent="Todas as paradas foram processadas.";
  setGuidanceText("routeGuidanceLabel","CONCLUÍDA");setGuidanceText("routeInstruction","Você concluiu todas as paradas."); 
 }
}
async function routeUndoDelivered(stop){
 if(!stop||stop.status!=="delivered")return;
 const wasNavigating=routeNavigating;
 stop.status="pending";delete stop.updatedAt;delete stop.failureReason;
 routeSelectedId=stop.id;routeNavLeg=null;routeLastInstruction=-1;routeLastSpokenText="";
 activeRoute.instructions=[];activeRoute.currentLeg=null;activeRoute.currentLegFor=null;activeRoute.currentLegGeometry=null;
 routeSave();routeRender();routeDraw();routeFocusStop(stop);
 if(wasNavigating){
  setGuidanceText("routeInstruction","Entrega desfeita. Calculando caminho para esta parada...");
  setGuidanceText("routeGuidanceLabel","RETOMANDO PARADA");
  try{await routeFetchNavigationLeg(stop);routeNavigating=true;routeFollowMap=true;routeUpdateGuidance();}
  catch(error){routePauseNavigation();alert("A parada voltou para pendente, mas não consegui recalcular a navegação: "+(error.message||String(error)));}
 }
}
async function routeUndoFailed(stop){
 if(!stop||stop.status!=="failed")return;
 const wasNavigating=routeNavigating;
 stop.status="pending";delete stop.updatedAt;delete stop.failureReason;
 routeSelectedId=stop.id;routeNavLeg=null;routeLastInstruction=-1;routeLastSpokenText="";
 activeRoute.instructions=[];activeRoute.currentLeg=null;activeRoute.currentLegFor=null;activeRoute.currentLegGeometry=null;
 routeSave();routeRender();routeDraw();routeFocusStop(stop);
 if(wasNavigating){
  setGuidanceText("routeInstruction","Não entrega desfeita. Calculando caminho para esta parada...");
  setGuidanceText("routeGuidanceLabel","RETOMANDO PARADA");
  try{await routeFetchNavigationLeg(stop);routeNavigating=true;routeFollowMap=true;routeUpdateGuidance();}
  catch(error){routePauseNavigation();alert("A parada voltou para pendente, mas não consegui recalcular a navegação: "+(error.message||String(error)));}
 }
}

function routeMoveStop(index,delta){
 const target=index+delta;if(target<0||target>=activeRoute.stops.length)return;
 const [item]=activeRoute.stops.splice(index,1);activeRoute.stops.splice(target,0,item);
 routeSelectedId=item.id;activeRoute.geometry=[];routeSave();routeRender();routeDraw();
}
/* Duplicar parada (novo, estilo Circuit): cria uma cópia da parada logo depois
   da original, pendente, com os mesmos dados. A cópia não herda a posição
   original nem o resultado de entrega. */
function routeDuplicateStop(stop){
 if(!activeRoute||!stop)return;
 const copy=JSON.parse(JSON.stringify(stop));
 copy.id="m"+Date.now()+Math.floor(Math.random()*1000);
 copy.status="pending";delete copy.updatedAt;delete copy.failureReason;copy.originalIndex=null;
 const index=activeRoute.stops.findIndex(s=>s.id===stop.id);
 activeRoute.stops.splice(index<0?activeRoute.stops.length:index+1,0,copy);
 activeRoute.geometry=[];activeRoute.currentLeg=null;activeRoute.currentLegFor=null;activeRoute.currentLegGeometry=null;activeRoute.instructions=[];
 routeSelectedId=copy.id;routeSave();routeRender();routeDraw();
}
/* URL de navegação externa para um app específico, reutilizada pelo botão
   Navegar, pelo seletor e pelos atalhos do mapa. */
function routeExternalNavUrl(app,stop){
 const hasPin=stop.lat!==null&&stop.lat!==undefined&&stop.lng!==null&&stop.lng!==undefined&&Number.isFinite(Number(stop.lat))&&Number.isFinite(Number(stop.lng));
 const dest=hasPin?Number(stop.lat)+","+Number(stop.lng):(stop.address||"");
 if(app==="waze")return hasPin?"https://waze.com/ul?ll="+encodeURIComponent(dest)+"&navigate=yes":"https://waze.com/ul?q="+encodeURIComponent(dest)+"&navigate=yes";
 return "https://www.google.com/maps/dir/?api=1&destination="+encodeURIComponent(dest)+"&travelmode=driving&dir_action=navigate";
}
/* Navegar respeitando a preferência de app (Configurações): Google Maps ou Waze
   direto, navegação interna do Gama Route, ou o seletor quando "Perguntar sempre". */
function routeNavigateWithPreference(stop){
 if(!stop)return;
 const pref=gamaSettings().navApp||"ask";
 if(pref==="google"){routeOpenExternalNavigationUrl(routeExternalNavUrl("google",stop));return;}
 if(pref==="waze"){routeOpenExternalNavigationUrl(routeExternalNavUrl("waze",stop));return;}
 if(pref==="internal"){if(stop!==routeCurrentStop())routeSelectStop(stop);routeStartNavigation();return;}
 routeOpenGoogleMaps(stop);
}
function routeEditStop(stop){
 const overlay=document.createElement("div");overlay.className="route-edit-overlay";overlay.setAttribute("role","dialog");overlay.setAttribute("aria-modal","true");overlay.setAttribute("aria-label","Editar parada");
 const sheet=document.createElement("div");sheet.className="route-edit-sheet";
 const head=document.createElement("div");head.className="route-edit-head";
 const heading=document.createElement("div");const eyebrow=document.createElement("small");eyebrow.textContent="EDITAR ENTREGA";const title=document.createElement("h2");title.textContent="Parada "+(stop.stopNumber||"");heading.append(eyebrow,title);
 const close=document.createElement("button");close.type="button";close.className="route-edit-close";close.textContent="×";close.setAttribute("aria-label","Fechar");head.append(heading,close);
 const packageInfo=document.createElement("div");packageInfo.className="route-edit-package";packageInfo.textContent=stop.packages+" pacote(s) nesta parada";
 const addressLabel=document.createElement("label");addressLabel.textContent="Endereço";
 const search=document.createElement("input");search.type="search";search.className="route-edit-input";search.placeholder="Pesquisar rua, número ou CEP";search.value=stop.address;search.autocomplete="off";
 const results=document.createElement("div");results.className="route-edit-results";
 const neighborhoodLabel=document.createElement("label");neighborhoodLabel.textContent="Bairro";
 const neighborhood=document.createElement("input");neighborhood.className="route-edit-input";neighborhood.value=stop.neighborhood||"";neighborhood.placeholder="Bairro";
 const noteLabel=document.createElement("label");noteLabel.textContent="Instruções de acesso / observações";
 const note=document.createElement("textarea");note.className="route-edit-input";note.rows=3;note.value=stop.observation||"";note.placeholder="Ex.: casa dos fundos, portão lateral, bloco...";
 /* Tipo, localizador e quantidade de pacotes (como no formulário do Circuit). */
 const kindLabel=document.createElement("label");kindLabel.textContent="Tipo da parada";
 const kindRow=document.createElement("div");kindRow.className="route-seg";
 let stopKind=stop.kind==="pickup"?"pickup":"delivery";
 const kindDelivery=document.createElement("button");kindDelivery.type="button";kindDelivery.className="route-seg-btn"+(stopKind==="delivery"?" chosen":"");kindDelivery.textContent="Entrega";
 const kindPickup=document.createElement("button");kindPickup.type="button";kindPickup.className="route-seg-btn"+(stopKind==="pickup"?" chosen":"");kindPickup.textContent="Coleta";
 kindDelivery.onclick=()=>{stopKind="delivery";kindDelivery.classList.add("chosen");kindPickup.classList.remove("chosen");};
 kindPickup.onclick=()=>{stopKind="pickup";kindPickup.classList.add("chosen");kindDelivery.classList.remove("chosen");};
 kindRow.append(kindDelivery,kindPickup);
 const locatorLabel=document.createElement("label");locatorLabel.textContent="Localizador de pacotes (opcional)";
 const locator=document.createElement("input");locator.className="route-edit-input";locator.value=stop.packageLocator||"";locator.placeholder="Ex.: SPX123456";
 const packagesLabel=document.createElement("label");packagesLabel.textContent="Pacotes nesta parada";
 const stepper=document.createElement("div");stepper.className="route-stepper";
 const pkgMinus=document.createElement("button");pkgMinus.type="button";pkgMinus.className="route-stepper-btn";pkgMinus.textContent="−";pkgMinus.setAttribute("aria-label","Menos um pacote");
 const pkgValue=document.createElement("strong");pkgValue.className="route-stepper-value";
 let pkgCount=Math.max(1,Number(stop.packages)||1);pkgValue.textContent=String(pkgCount);
 const pkgPlus=document.createElement("button");pkgPlus.type="button";pkgPlus.className="route-stepper-btn";pkgPlus.textContent="+";pkgPlus.setAttribute("aria-label","Mais um pacote");
 pkgMinus.onclick=()=>{pkgCount=Math.max(1,pkgCount-1);pkgValue.textContent=String(pkgCount);packageInfo.textContent=pkgCount+" pacote(s) nesta parada";};
 pkgPlus.onclick=()=>{pkgCount=Math.min(99,pkgCount+1);pkgValue.textContent=String(pkgCount);packageInfo.textContent=pkgCount+" pacote(s) nesta parada";};
 stepper.append(pkgMinus,pkgValue,pkgPlus);
 const mapButton=document.createElement("button");mapButton.type="button";mapButton.className="route-edit-map";mapButton.textContent="⌖ Pesquisar e ajustar no Google Maps";
 const googleLink=document.createElement("input");googleLink.type="url";googleLink.className="route-edit-input";googleLink.placeholder="Cole aqui o link compartilhado do pino do Google Maps";
 const applyGoogleLink=document.createElement("button");applyGoogleLink.type="button";applyGoogleLink.className="route-edit-map";applyGoogleLink.textContent="Usar pino do Google Maps";
 const pinStatus=document.createElement("p");pinStatus.className="hint";pinStatus.textContent="Pesquise o endereço no Maps, ajuste o pino, copie o link e cole aqui.";
 const footer=document.createElement("div");footer.className="route-edit-footer";
 const cancel=document.createElement("button");cancel.type="button";cancel.className="route-edit-cancel";cancel.textContent="Cancelar";
 const save=document.createElement("button");save.type="button";save.className="route-edit-save";save.textContent="Salvar alterações";
 footer.append(cancel,save);sheet.append(head,packageInfo,addressLabel,search,results,neighborhoodLabel,neighborhood,noteLabel,note,kindLabel,kindRow,locatorLabel,locator,packagesLabel,stepper,mapButton,googleLink,applyGoogleLink,pinStatus,footer);overlay.append(sheet);document.body.append(overlay);
 let chosen=null,timer=null,requestId=0,controller=null;
 const dismiss=()=>{if(timer)clearTimeout(timer);if(controller)controller.abort();overlay.remove();};
 close.onclick=cancel.onclick=dismiss;
 overlay.addEventListener("click",e=>{if(e.target===overlay)dismiss();});
 search.addEventListener("input",()=>{
  chosen=null;const q=search.value.trim(),id=++requestId;if(timer)clearTimeout(timer);if(controller)controller.abort();results.replaceChildren();
  if(q.length<3||!geoapifyAvailable())return;
  timer=setTimeout(async()=>{
   controller=new AbortController();
   const loading=document.createElement("p");loading.textContent="Buscando endereços...";results.append(loading);
   try{
    const items=await fetchGeoapifySuggestions(q,geoapifyKey(),controller.signal);if(id!==requestId)return;results.replaceChildren();
    if(!items.length){const empty=document.createElement("p");empty.textContent="Nenhum endereço encontrado.";results.append(empty);return;}
    items.forEach(item=>{const option=document.createElement("button");option.type="button";option.className="route-edit-option";option.textContent=item.formatted||item.address_line1||"Endereço sugerido";option.onclick=()=>{const data=geoapifyAddressData(item);chosen={lat:Number(item.lat),lng:Number(item.lon)};search.value=item.formatted||option.textContent;neighborhood.value=data.neighborhood||"";results.replaceChildren();};results.append(option);});
   }catch(error){if(error.name!=="AbortError"&&id===requestId){results.replaceChildren();const msg=document.createElement("p");msg.textContent="Não foi possível pesquisar agora.";results.append(msg);}}
  },250);
 });
 mapButton.onclick=()=>routeOpenGoogleMapsSearch(search.value.trim()||stop.address);
 applyGoogleLink.onclick=async()=>{
  const raw=googleLink.value.trim();if(!raw){pinStatus.textContent="Cole o link compartilhado ou as coordenadas.";return;}
  applyGoogleLink.disabled=true;applyGoogleLink.textContent="Localizando...";
  try{
   let point=await resolveGoogleMapsSharedLink(raw);
   if(point.needsGeocode){
    const located=await geocodeGoogleMapsPlaceName([point.placeName,search.value.trim(),stop.address]);
    point={...point,lat:located.lat,lng:located.lng,approximate:true};
   }
   if(!Number.isFinite(Number(point.lat))||!Number.isFinite(Number(point.lng)))throw new Error("O link não retornou coordenadas válidas.");
   chosen={lat:Number(point.lat),lng:Number(point.lng)};
   pinStatus.textContent=(point.approximate?"Local aproximado localizado: ":"Pino reconhecido: ")+chosen.lat+", "+chosen.lng+" — salve as alterações para aplicar.";pinStatus.classList.remove("bad");
  }catch(error){pinStatus.textContent=error.message||"Não consegui interpretar o link ou as coordenadas.";pinStatus.classList.add("bad");}
  finally{applyGoogleLink.disabled=false;applyGoogleLink.textContent="Usar pino do Google Maps";}
 };
 save.onclick=async()=>{
  const address=search.value.trim();if(!address){alert("Informe o endereço da parada.");search.focus();return;}
  save.disabled=true;save.textContent="Salvando...";
  const oldAddress=stop.address,oldNeighborhood=stop.neighborhood,nextNeighborhood=neighborhood.value.trim();
  const addressChanged=address!==oldAddress||nextNeighborhood!==oldNeighborhood;
  let nextPoint=null;
  if(addressChanged){
   if(chosen&&Number.isFinite(chosen.lat)&&Number.isFinite(chosen.lng))nextPoint={lat:Number(chosen.lat),lng:Number(chosen.lng)};
   else{
    if(!navigator.onLine){save.disabled=false;save.textContent="Salvar alterações";alert("Conecte-se à internet para alterar o endereço e atualizar o ponteiro. Nenhuma alteração foi salva.");return;}
    try{nextPoint=await routeGeocode(address,nextNeighborhood);}
    catch(error){save.disabled=false;save.textContent="Salvar alterações";alert("Não consegui localizar o novo endereço. A parada não foi alterada e o ponteiro continua no local salvo. Detalhe: "+(error.message||error));return;}
   }
  }else if(chosen&&Number.isFinite(chosen.lat)&&Number.isFinite(chosen.lng)){
   nextPoint={lat:Number(chosen.lat),lng:Number(chosen.lng)};
  }
  stop.address=address;stop.neighborhood=nextNeighborhood;stop.observation=note.value.trim();stop.kind=stopKind;stop.packageLocator=locator.value.trim();stop.packages=pkgCount;
  if(nextPoint){stop.lat=nextPoint.lat;stop.lng=nextPoint.lng;}
  activeRoute.geometry=[];activeRoute.currentLeg=null;activeRoute.currentLegFor=null;activeRoute.currentLegGeometry=null;activeRoute.instructions=[];routeSave();routeRender();routeDraw();dismiss();
 };
 search.focus();
}
function routeAdjustStopOnMap(stop){
 if(!navigator.onLine){alert("Conecte-se à internet para localizar o endereço no mapa.");return;}
 editingRouteStopOnMap=stop;
 selectedAddressCandidate={_mapSelected:true,display_name:stop.address,_lat:stop.lat,_lng:stop.lng,_neighborhood:stop.neighborhood||"",_city:"Anápolis"};
 const source="mapbox";
 if(!source){editingRouteStopOnMap=null;alert("Mapbox não está disponível para ajustar a parada no mapa.");return;}
 openAddressMap(source);
}
/* Otimização separada em calcular e aplicar, para o modal com progresso
   (estilo Circuit) poder mostrar a economia antes de confirmar. */
async function routeComputeOptimizedOrder(){
 if(!activeRoute)return null;
 const done=activeRoute.stops.filter(x=>x.status!=="pending"),pending=routePending(),lastDone=[...done].reverse().find(x=>Number.isFinite(Number(x.lat))&&Number.isFinite(Number(x.lng))),origin=lastDone?{lat:Number(lastDone.lat),lng:Number(lastDone.lng)}:activeRoute.start,fixedEnd=pending.find(x=>x.id===activeRoute.endStopId),candidates=pending.filter(x=>x.id!==activeRoute.endStopId);
 let ordered=null,source="otimização local";
 if(mapboxToken()&&origin){
  try{ordered=await routeOptimizeMapbox(candidates,origin,fixedEnd);if(ordered)source="Mapbox Optimization";}
  catch(error){console.warn("Mapbox Optimization indisponível; usando otimização local:",error);}
 }
 if(!ordered){
  ordered=routeOptimizeShorter(candidates,origin);if(fixedEnd)ordered.push(fixedEnd);
  if(mapboxToken()&&!fixedEnd)source="otimização local (defina um ponto final para usar o Mapbox Optimization)";
  else if(mapboxToken()&&candidates.length+2>12)source="otimização local (limite de 12 pontos do Mapbox)";
 }
 return {ordered,done,pending,origin,source};
}
function routeApplyOptimizedOrder(ordered){
 if(!activeRoute||!ordered)return false;
 const done=activeRoute.stops.filter(x=>x.status!=="pending");
 activeRoute.stops=done.concat(ordered);activeRoute.geometry=[];activeRoute.currentLeg=null;activeRoute.currentLegFor=null;activeRoute.currentLegGeometry=null;activeRoute.instructions=[];routeSelectedId=ordered[0]?.id||null;routeSave();routeRender();if(routeMap){routeDraw();if(ordered[0])routeFocusStop(ordered[0]);}
 return true;
}
async function routeReoptimize(){if(!activeRoute)return;try{const computed=await routeComputeOptimizedOrder();if(!computed)return;routeApplyOptimizedOrder(computed.ordered);alert(computed.source==="Mapbox Optimization"?"Ordem otimizada pelo Mapbox considerando a rede viária. A parada final escolhida foi mantida.":"Ordem reotimizada pela proximidade dos pinos. A parada final escolhida foi mantida.");}catch(error){alert(error.message||String(error));}}
/* Remover uma parada da rota ativa (linha "Remover parada" do cartão). */
function routeRemoveStop(stop){
 if(!activeRoute||!stop)return;
 if(!confirm("Remover esta parada da rota?\n\n"+(stop.address||"")))return;
 const index=activeRoute.stops.findIndex(s=>s.id===stop.id);
 if(index<0)return;
 activeRoute.stops.splice(index,1);
 if(routeSelectedId===stop.id)routeSelectedId=routePending()[0]?.id||null;
 activeRoute.geometry=[];activeRoute.currentLeg=null;activeRoute.currentLegFor=null;activeRoute.currentLegGeometry=null;activeRoute.instructions=[];
 routeSave();routeRender();routeDraw();
}
/* Aplica início/destino/pausa da configuração da rota: reordena as paradas
   pendentes (inicial primeiro, final por último), limpa o traçado e salva. */
function routeApplyRouteConfig(cfg){
 if(!activeRoute)return;
 if(cfg.startMode)activeRoute.startMode=cfg.startMode;
 if("startStopId" in cfg)activeRoute.startStopId=cfg.startStopId||null;
 if("endStopId" in cfg)activeRoute.endStopId=cfg.endStopId||null;
 if("endTime" in cfg)activeRoute.endTime=cfg.endTime||"";
 if("pause" in cfg)activeRoute.pause=cfg.pause||null;
 const done=activeRoute.stops.filter(s=>s.status!=="pending");
 const pend=activeRoute.stops.filter(s=>s.status==="pending");
 const first=activeRoute.startStopId?pend.find(s=>s.id===activeRoute.startStopId):null;
 const last=activeRoute.endStopId?pend.find(s=>s.id===activeRoute.endStopId):null;
 if(first||last){
  const middle=pend.filter(s=>s.id!==first?.id&&s.id!==last?.id);
  activeRoute.stops=[...done,...(first?[first]:[]),...middle,...(last?[last]:[])];
 }
 activeRoute.geometry=[];activeRoute.currentLeg=null;activeRoute.currentLegFor=null;activeRoute.currentLegGeometry=null;activeRoute.instructions=[];
 routeSave();routeRender();if(routeMap)routeDraw();
}
window.routeApplyRouteConfig=routeApplyRouteConfig;

$("openRoutePlanner")?.addEventListener("click",routePrepare);
$("routeToggleMap")?.addEventListener("click",async()=>{const canvas=$("routeMapCanvas"),show=!canvas.classList.contains("map-visible");canvas.classList.toggle("map-visible",show);$("routeToggleMap").textContent=show?"Ocultar mapa":"Ver mapa das paradas";routeSave();if(show){try{await routeInitMap();routeDraw();}catch(error){canvas.classList.remove("map-visible");$("routeToggleMap").textContent="Ver mapa das paradas";routeSave();alert("Não foi possível abrir o mapa: "+(error.message||error));}}});
$("closeRouteScreen")?.addEventListener("click",()=>{window.gamaRouteConsumeRouteScreenEntry?.();routePauseNavigation();routeExitFullscreen();routeStopGPS();if(typeof window.gamaRouteShowRouteHome==="function")window.gamaRouteShowRouteHome(false);else{$("routeScreen").classList.add("hidden");document.querySelector("main").classList.remove("hidden");}});
$("routeStartNavigation")?.addEventListener("click",routeStartNavigation);
$("routeNavigate")?.addEventListener("click",()=>routeNavigateWithPreference(routeCurrentStop()));
routeInstallMapControls();
routeInstallStopCardSheet();
$("routeStopNavigation")?.addEventListener("click",routePauseNavigation);
$("routeDelivered")?.addEventListener("click",()=>routeMark("delivered"));
$("routeFailed")?.addEventListener("click",()=>routeMark("failed"));
$("routeNext")?.addEventListener("click",async()=>{const pending=routePending(),current=routeCurrentStop(),index=pending.findIndex(s=>s.id===current?.id),next=pending[index+1]||pending[0];if(!next)return;const wasNavigating=routeNavigating;routeSelectedId=next.id;routeSave();routeRender();routeFocusStop(next);if(wasNavigating){setGuidanceText("routeInstruction","Calculando caminho para a próxima parada...");setGuidanceText("routeGuidanceLabel","CALCULANDO ROTA");try{await routeFetchNavigationLeg(next);routeNavigating=true;routeFollowMap=true;routeUpdateGuidance();}catch(error){routePauseNavigation();alert(error.message||String(error));}}});
$("rebuildRoute")?.addEventListener("click",routeReoptimize);
$("finishRoute")?.addEventListener("click",()=>{if(!activeRoute)return;
 if(window.historyView){
  /* Visualização do histórico: marca a rota vista como finalizada e sai da
     visualização, sem tocar na rota em andamento que estava aberta antes. */
  activeRoute.finishedAt=new Date().toISOString();
  try{const items=window.historyItems?window.historyItems():[];const i=items.findIndex(x=>String(x.id||x.createdAt)===String(activeRoute.createdAt));if(i>=0){delete items[i].interrupted;items[i].finishedAt=activeRoute.finishedAt;items[i].total=activeRoute.stops.length;items[i].delivered=activeRoute.stops.filter(s=>s.status==="delivered").length;items[i].failed=activeRoute.stops.filter(s=>s.status==="failed").length;localStorage.setItem(ROUTE_HISTORY_KEY,JSON.stringify(items));window.dispatchEvent(new Event("shopee-route-local-change"));}}catch(e){console.warn("Não foi possível marcar a rota como finalizada",e);}
  routeSave();
  if(typeof window.gamaRouteExitHistoryView==="function")window.gamaRouteExitHistoryView();
  return;
 }
 if(!confirm("Finalizar esta rota? O histórico ficará salvo neste aparelho."))return;activeRoute.finishedAt=new Date().toISOString();try{const historyItems=JSON.parse(localStorage.getItem(ROUTE_HISTORY_KEY)||"[]");historyItems.unshift({id:activeRoute.createdAt||String(Date.now()),createdAt:activeRoute.createdAt,finishedAt:activeRoute.finishedAt,name:activeRoute.name||null,routeDate:activeRoute.routeDate||null,stops:activeRoute.stops.map(s=>({address:s.address,packages:s.packages,status:s.status,neighborhood:s.neighborhood,kind:s.kind||"delivery",packageLocator:s.packageLocator||"",updatedAt:s.updatedAt||null,lat:s.lat,lng:s.lng,stopNumber:s.stopNumber||""})),total:activeRoute.stops.length,delivered:activeRoute.stops.filter(s=>s.status==="delivered").length,failed:activeRoute.stops.filter(s=>s.status==="failed").length});localStorage.setItem(ROUTE_HISTORY_KEY,JSON.stringify(historyItems.slice(0,50)));window.dispatchEvent(new Event("shopee-route-local-change"));}catch(e){console.warn("Não foi possível salvar o histórico",e);}routeSave();routePauseNavigation();routeStopGPS();const clear=confirm("Rota finalizada. Deseja também LIMPAR a relação de paradas deste aparelho?\n\nOK = limpar paradas e rota atual.\nCancelar = manter a relação salva.\n\nO histórico permanecerá salvo.");if(clear){stops=[];localStorage.setItem("shopeeRouteStops",JSON.stringify(stops));localStorage.removeItem(ACTIVE_ROUTE_KEY);activeRoute=null;routeSelectedId=null;render();routeExitFullscreen();if(typeof window.gamaRouteShowRouteHome==="function")window.gamaRouteShowRouteHome(false);else{$("routeScreen").classList.add("hidden");document.querySelector("main").classList.remove("hidden");}}else{$("routeTitle").textContent="Rota finalizada";$("routeDelivered").disabled=true;$("routeFailed").disabled=true;$("routeNext").disabled=true;}});
window.addEventListener("online",()=>{if(activeRoute){$("routeConnection").textContent="Online";if(!activeRoute.geometry?.length||activeRoute.geometryStraight)routeFetchRoadLine();}});
window.addEventListener("offline",()=>{if(activeRoute)$("routeConnection").textContent="Offline — dados salvos";});
$("openRoutePlanner")?.toggleAttribute("disabled",stops.length===0);

render();
// Atualiza a interface quando outro celular altera a rota compartilhada.
window.addEventListener("shopee-route-sync-apply",event=>{
 const data=event.detail||{};
 if(Array.isArray(data.stops))stops=data.stops;
 activeRoute=data.activeRoute||null;
 routeSelectedId=activeRoute?.stops?.some(s=>s.id===activeRoute.selectedStopId&&s.status==="pending")?activeRoute.selectedStopId:(activeRoute?.stops?.find(s=>s.status==="pending")?.id||null);
 render();
 if(activeRoute){routeRestoreActiveScreen();routeRender();if(routeMap)routeDraw();}
});
routeRestoreActiveScreen();
