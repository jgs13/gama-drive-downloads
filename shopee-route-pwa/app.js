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
const GEOAPIFY_KEY_STORAGE="shopeeRouteGeoapifyKey";
const MAPBOX_TOKEN_STORAGE="gamaRouteMapboxPublicToken";
function mapboxToken(){return localStorage.getItem(MAPBOX_TOKEN_STORAGE)||"";}
function mapboxProfile(){
 const mode=gamaVehicleMode();
 return mode==="walk"?"walking":mode==="bicycle"?"cycling":"driving-traffic";
}
async function mapboxDirections(points,options={}){
 const token=mapboxToken();
 if(!token)throw new Error("Configure o token público do Mapbox em Configurações.");
 if(!Array.isArray(points)||points.length<2||points.length>25)throw new Error("O Mapbox aceita de 2 a 25 coordenadas por trecho.");
 const profile=mapboxProfile();
 const coordinates=points.map(p=>Number(p.lng)+","+Number(p.lat)).join(";");
 const params=new URLSearchParams({
  alternatives:"false",geometries:"geojson",overview:"full",
  steps:String(!!options.steps),language:"pt-BR",access_token:token
 });
 if(profile==="driving-traffic")params.set("annotations","duration,distance,congestion");
 if(gamaAvoidTolls()&&profile.startsWith("driving"))params.set("exclude","toll");
 const response=await fetch("https://api.mapbox.com/directions/v5/mapbox/"+profile+"/"+coordinates+"?"+params.toString());
 const data=await response.json().catch(()=>({}));
 if(!response.ok||data.code!=="Ok"||!data.routes?.length){
  const detail=data.message||data.code||("HTTP "+response.status);
  throw new Error("Mapbox não conseguiu calcular a rota: "+detail);
 }
 return data.routes[0];
}
let autocompleteRequestId=0;
let autocompleteTimer=null;
let autocompleteController=null;
const autocompleteCache=new Map();

function geoapifyKey(){return localStorage.getItem(GEOAPIFY_KEY_STORAGE)||"";}
function geoapifyAvailable(){return !!geoapifyKey()||typeof window.shopeeRouteGeoapifyRequest==="function";}
async function geoapifyRequest(operation,params){
 const values=params instanceof URLSearchParams?new URLSearchParams(params):new URLSearchParams(params||{});
 const key=geoapifyKey();
 const endpoints={autocomplete:"https://api.geoapify.com/v1/geocode/autocomplete",reverse:"https://api.geoapify.com/v1/geocode/reverse",search:"https://api.geoapify.com/v1/geocode/search",routing:"https://api.geoapify.com/v1/routing"};
 const endpoint=endpoints[operation];if(!endpoint)throw new Error("Operação Geoapify inválida.");
 if(key){values.set("apiKey",key);return fetch(endpoint+"?"+values.toString());}
 if(typeof window.shopeeRouteGeoapifyRequest!=="function")throw new Error("Abra o Gama Route pelo menu Mais do Gama Drive para ativar a Geoapify padrão.");
 const result=await window.shopeeRouteGeoapifyRequest({operation,params:Object.fromEntries(values.entries())});
 return {ok:true,status:200,json:async()=>result.data};
}
function setGeoapifyStatus(message,bad=false){
  const el=$("geoapifyKeyStatus");if(!el)return;
  el.textContent=message;el.classList.toggle("bad",bad);
}
function geoapifyAddressData(p){
  return {
    number:p.housenumber||"",
    street:p.street||p.address_line1||"",
    neighborhood:p.suburb||p.district||p.city_district||p.neighbourhood||"",
    city:p.city||p.town||p.village||p.municipality||p.county||"",
    state:p.state||"",
    country:p.country||"",
    postal:p.postcode||""
  };
}
function hideAddressSuggestions(results){
  results.replaceChildren();
  results.classList.remove("visible");
}
async function fetchGeoapifySuggestions(query,key,signal){
  if(autocompleteCache.has(query))return autocompleteCache.get(query);
  const params=new URLSearchParams({
    text:query,format:"json",lang:"pt",limit:"6",
    filter:"countrycode:br",bias:"proximity:-48.9530,-16.3281",apiKey:key
  });
  const response=await geoapifyRequest("autocomplete",params);
  if(!response.ok){
    if(response.status===401||response.status===403)throw new Error("Chave Geoapify inválida ou sem autorização. Confira a chave e as restrições do projeto.");
    if(response.status===429)throw new Error("Limite diário ou de velocidade da Geoapify atingido. Aguarde a renovação da cota.");
    throw new Error("Geoapify respondeu com erro HTTP "+response.status+".");
  }
  const data=await response.json();
  const items=Array.isArray(data.results)?data.results:[];
  autocompleteCache.set(query,items);
  if(autocompleteCache.size>100)autocompleteCache.delete(autocompleteCache.keys().next().value);
  return items;
}
function initializeGeoapifyAutocomplete(){
 const input=$("geoapifyAddressSearch"),results=$("geoapifyAddressResults"),voiceButton=$("voiceGeoapifySearch");
 if(!input||!results)return;
 // Geoapify não escolhe nem altera endereços: fica reservada ao cálculo da navegação.
 input.disabled=true;if(voiceButton)voiceButton.disabled=true;
 input.placeholder="Use a pesquisa do Google Maps para definir o endereço";
 results.replaceChildren();results.classList.remove("visible");
 setGeoapifyStatus("Geoapify será usada somente para traçar a navegação. Cadastre endereços pela pesquisa do Google Maps.");
 return;
 const key=geoapifyKey(),available=geoapifyAvailable();
 input.disabled=!available;if(voiceButton)voiceButton.disabled=!available;
 input.placeholder=available?"Digite rua, número, bairro ou CEP em Anápolis":"Conecte o Gama Route pelo Gama Drive para ativar a Geoapify";
 results.replaceChildren();
 if(!available){setGeoapifyStatus("A configuração padrão será ativada ao conectar sua conta pelo Gama Drive.");return;}
 if(input.dataset.geoapifyBound==="true"){setGeoapifyStatus("Geoapify pronta. Digite pelo menos 3 caracteres para buscar.");return;}
 input.dataset.geoapifyBound="true";
 input.addEventListener("input",()=>{
  selectedAddressCandidate=null;const query=input.value.trim(),requestId=++autocompleteRequestId;
  clearTimeout(autocompleteTimer);if(autocompleteController)autocompleteController.abort();hideAddressSuggestions(results);
  if(query.length<3){setGeoapifyStatus("Digite pelo menos 3 caracteres para pesquisar.");return;}
  autocompleteTimer=setTimeout(async()=>{
   autocompleteController=new AbortController();
   try{
    setGeoapifyStatus("Buscando endereços...");
    const suggestions=await fetchGeoapifySuggestions(query,key,autocompleteController.signal);
    if(requestId!==autocompleteRequestId)return;
    if(!suggestions.length){setGeoapifyStatus("Nenhuma sugestão encontrada. Tente informar rua, número, bairro ou CEP.",true);return;}
    suggestions.forEach(properties=>{
     const option=document.createElement("button");option.type="button";option.className="google-address-option";
     option.textContent=properties.formatted||[properties.address_line1,properties.address_line2].filter(Boolean).join(", ")||"Endereço sugerido";
     option.addEventListener("click",()=>{
      const data=geoapifyAddressData(properties);
      const formatted=properties.formatted||option.textContent;
      $("address").value=formatted;$("neighborhood").value=data.neighborhood||"";
      $("address").dispatchEvent(new Event("change",{bubbles:true}));$("neighborhood").dispatchEvent(new Event("change",{bubbles:true}));
      selectedAddressCandidate={_geoapify:true,display_name:formatted,_postal:data.postal,_lat:properties.lat??"",_lng:properties.lon??"",_neighborhood:data.neighborhood,_city:data.city,_houseNumberVerified:!!data.number,_requestedHouseNumber:data.number};
      input.value=formatted;hideAddressSuggestions(results);setGeoapifyStatus("Endereço selecionado e preenchido. Confira os dados e toque em Salvar pacote.");
     });
     results.appendChild(option);
    });
    results.classList.add("visible");setGeoapifyStatus("Selecione uma das sugestões encontradas.");
   }catch(error){if(error.name!=="AbortError"&&requestId===autocompleteRequestId)setGeoapifyStatus("Falha na pesquisa: "+(error.message||error),true);}
  },160);
 });
 input.addEventListener("keydown",event=>{
  if(event.key==="Escape")hideAddressSuggestions(results);
  if(event.key==="Enter"&&results.classList.contains("visible")){const first=results.querySelector("button");if(first){event.preventDefault();first.click();}}
 });
 document.addEventListener("click",event=>{if(!input.parentElement.contains(event.target))hideAddressSuggestions(results);});
 setGeoapifyStatus("Geoapify pronta. Digite pelo menos 3 caracteres para buscar.");
}
$("saveGeoapifyKey")?.addEventListener("click",()=>{
  const value=$("geoapifyApiKey").value.trim();
  if(!value){setGeoapifyStatus("Cole sua chave da Geoapify antes de salvar.",true);return;}
  localStorage.setItem(GEOAPIFY_KEY_STORAGE,value);
  selectedAddressCandidate=null;
  autocompleteCache.clear();
  initializeGeoapifyAutocomplete();
});
if($("geoapifyApiKey"))$("geoapifyApiKey").value=geoapifyKey();
initializeGeoapifyAutocomplete();
window.addEventListener("shopee-route-auth-ready",initializeGeoapifyAutocomplete);

// Se o usuário editar manualmente os campos após escolher uma sugestão,
// descarta os dados vinculados à seleção para evitar CEP/coordenadas desatualizados.
$("address")?.addEventListener("input",()=>{if(selectedAddressCandidate?._mapSelected||selectedAddressCandidate?._googleMapsPin){selectedAddressCandidate.display_name=$("address").value.trim();return;}selectedAddressCandidate=null;});
$("neighborhood")?.addEventListener("input",()=>{if(selectedAddressCandidate?._mapSelected||selectedAddressCandidate?._googleMapsPin){selectedAddressCandidate._neighborhood=$("neighborhood").value.trim();return;}selectedAddressCandidate=null;});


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


/* Seletor de ponto no mapa: Geoapify para a primeira opção; Google independente na segunda. */
let addressMap=null,mapMarker=null,mapGeocoder=null,geoapifyLeafletMap=null,geoapifyMapSource=false,mapSource="google",mapStartCenter={lat:-16.3281,lng:-48.9530},mapSelectedPoint=null,mapAddressTimer=null,mapAddressRequest=0;
function setMapAddressPreview(value){const el=$("mapAddressPreviewText");if(el)el.textContent=value;}
async function geoapifyReverse(point){
 if(!geoapifyAvailable())throw new Error("Conecte o Gama Route pelo Gama Drive para ativar a Geoapify.");
 const params=new URLSearchParams({lat:String(point.lat),lon:String(point.lng),format:"json",lang:"pt"});
 const response=await geoapifyRequest("reverse",params);
 if(!response.ok)throw new Error("Geoapify respondeu HTTP "+response.status);
 const data=await response.json(),p=data.results?.[0];if(!p)throw new Error("Nenhum endereço encontrado neste ponto.");
 const d=geoapifyAddressData(p);return {address:p.formatted||[d.street,d.number,d.city,d.state].filter(Boolean).join(", "),neighborhood:d.neighborhood,city:d.city||"Anápolis",postal:d.postal,houseNumber:d.number};
}
function updateMapAddressPreview(point){
 const request=++mapAddressRequest;clearTimeout(mapAddressTimer);setMapAddressPreview("Atualizando endereço...");
 mapAddressTimer=setTimeout(async()=>{try{const result=await reverseGeocodeMapPoint(point);if(request!==mapAddressRequest)return;setMapAddressPreview([result.address,result.neighborhood,result.city].filter(Boolean).join(" • ")||"Endereço não identificado neste ponto");}catch(error){if(request===mapAddressRequest)setMapAddressPreview("Não foi possível identificar este ponto: "+(error.message||error));}},550);
}
function setMapStatus(message,bad=false){const el=$("mapSelectionStatus");if(el){el.textContent=message;el.classList.toggle("bad",bad);}}
function loadLeaflet(){
 if(window.L&&window.L.Map?.prototype?.setBearing)return Promise.resolve(window.L);
 if(window.__shopeeLeafletPromise)return window.__shopeeLeafletPromise;
 window.__shopeeLeafletPromise=new Promise((resolve,reject)=>{const finish=()=>{if(!window.L){reject(new Error("Leaflet não carregou."));return;}if(window.L.Map?.prototype?.setBearing){resolve(window.L);return;}const plugin=document.createElement("script");plugin.src="https://unpkg.com/leaflet-rotate@0.6.2/dist/leaflet-rotate.js";plugin.onload=()=>resolve(window.L);plugin.onerror=()=>{console.warn("Plugin de rotação do mapa indisponível; mapa seguirá no modo norte fixo.");resolve(window.L);};document.head.appendChild(plugin);};if(window.L){finish();return;}const script=document.createElement("script");script.src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";script.onload=finish;script.onerror=()=>reject(new Error("Não foi possível carregar o mapa Geoapify."));document.head.appendChild(script);});
 return window.__shopeeLeafletPromise;
}
async function openGeoapifyMap(){
 if(addressMap){addressMap=null;mapMarker=null;$("addressMapCanvas").innerHTML="";}
 if(!geoapifyAvailable()){setMapStatus("Abra o Gama Route pelo Gama Drive para ativar a Geoapify padrão.",true);return;}
 geoapifyMapSource=true;showAddressMap();setMapStatus("Carregando mapa Geoapify...");
 const candidate=selectedAddressCandidate,lat=Number(candidate?._lat),lng=Number(candidate?._lng);
 mapStartCenter=Number.isFinite(lat)&&Number.isFinite(lng)&&lat!==0&&lng!==0?{lat,lng}:{lat:-16.3281,lng:-48.9530};mapSelectedPoint={...mapStartCenter};
 try{
  const L=await loadLeaflet(),key=geoapifyKey();
  const tileUrl=key?"https://maps.geoapify.com/v1/tile/osm-bright-smooth/{z}/{x}/{y}.png?apiKey="+encodeURIComponent(key):await window.shopeeRouteGeoapifyTileUrl("osm-bright-smooth");
  if(!geoapifyLeafletMap){
   geoapifyLeafletMap=L.map("addressMapCanvas",{zoomControl:true,scrollWheelZoom:true}).setView([mapStartCenter.lat,mapStartCenter.lng],17);
   geoapifyLeafletMap.on("moveend",()=>{const p=geoapifyLeafletMap.getCenter();mapSelectedPoint={lat:p.lat,lng:p.lng};updateMapAddressPreview(mapSelectedPoint);});
  }else{
   geoapifyLeafletMap.eachLayer(layer=>{if(layer instanceof L.TileLayer)geoapifyLeafletMap.removeLayer(layer);});
   geoapifyLeafletMap.setView([mapStartCenter.lat,mapStartCenter.lng],17);
  }
  L.tileLayer(tileUrl,{attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> © <a href="https://www.geoapify.com/">Geoapify</a>',maxZoom:20}).addTo(geoapifyLeafletMap);
  setTimeout(()=>geoapifyLeafletMap.invalidateSize(),180);
  setMapStatus("Mapa Geoapify carregado. Mova o mapa até o imóvel; o marcador fica no centro.");
  updateMapAddressPreview(mapSelectedPoint);
 }catch(error){setMapStatus("Mapa Geoapify indisponível: "+(error.message||error),true);}
}
function openGoogleAddressMap(){
 if(geoapifyLeafletMap){geoapifyLeafletMap.remove();geoapifyLeafletMap=null;$("addressMapCanvas").innerHTML="";}
 if(!googleMapsKey()){setMapStatus("Para abrir esta opção, salve a chave do Google Maps.",true);return;}
 geoapifyMapSource=false;showAddressMap();const candidate=selectedAddressCandidate,lat=Number(candidate?._lat),lng=Number(candidate?._lng);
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
function openAddressMap(source){mapSource=source;if(source==="geoapify"){openGeoapifyMap();return;}openGoogleAddressMap();}
async function reverseGeocodeMapPoint(point){
 if(!googleMapsKey())throw new Error("Salve a chave do Google Maps para identificar o endereço.");
 if(!mapGeocoder){const maps=await loadGoogleLibrary("maps");mapGeocoder=new maps.Geocoder();}
 return new Promise((resolve,reject)=>mapGeocoder.geocode({location:point},(results,status)=>{
  if(status!=="OK"||!results?.length){reject(new Error("Falha na consulta reversa do Google: "+status));return;}
  const best=results.find(r=>r.types?.includes("street_address"))||results.find(r=>r.types?.includes("premise"))||results[0],parts=best.address_components||[],get=type=>parts.find(p=>p.types.includes(type))?.long_name||"";
  resolve({address:best.formatted_address||"",neighborhood:get("sublocality_level_1")||get("neighborhood")||get("sublocality"),city:get("locality")||get("administrative_area_level_2")||"Anápolis",postal:get("postal_code"),houseNumber:get("street_number")});
 }));
}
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
$("openMapGeoapify")?.addEventListener("click",()=>openAddressMap("geoapify"));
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
  if(status)status.textContent=(pin.approximate?"Nome localizado sem chave de API; coordenada aproximada (confira no mapa). ":"Pino recebido do Google Maps. ")+"Geoapify não alterou os dados. "+coords+". Confira e toque em Salvar pacote.";
  showValidation("success","Pino do Google Maps vinculado","O endereço e as coordenadas foram preservados. Geoapify será usado somente para traçar a navegação.");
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
 if(Number.isFinite(lat)&&Number.isFinite(lng)&&lat!==0&&lng!==0){mapSelectedPoint={lat,lng};if(geoapifyMapSource)geoapifyLeafletMap?.setView([lat,lng],17);else{const p=new google.maps.LatLng(lat,lng);addressMap?.setCenter(p);mapMarker?.setPosition(p);addressMap?.setZoom(17);}updateMapAddressPreview(mapSelectedPoint);setMapStatus("Voltando ao endereço pesquisado.");}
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
  const statusId=geoapifyMapSource?"geoapifyKeyStatus":"googleMapsKeyStatus";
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
    cancelEditing();save();setGeoapifyStatus("Endereço atualizado nos pacotes selecionados.");
  }else{
    if(stops.some(s=>String(s.stop)===stop)){showValidation("bad","Número já cadastrado","Já existe um registro com esse número de parada. Escolha outro número.");return;}
    const values=["","",stop,"",address,finalNeighborhood,city,candidate?candidate._postal||"":"",candidate?candidate._lat??"":"",candidate?candidate._lng??"":""];
    stops.push({stop,address,neighborhood:finalNeighborhood,city,observation,values,...(candidate?{_lat:candidate._lat,_lng:candidate._lng}:{})});
    selectedAddressCandidate=null;
    $("validationBox").classList.add("hidden");
    $("stopForm").reset();save();$("stopNumber").focus();
    setGeoapifyStatus("Pacote salvo na rota.");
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
$("voiceGeoapifySearch").onclick=()=>startVoice("geoapifyAddressSearch","voiceGeoapifySearch","endereço para pesquisa");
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
 if(mapboxToken()){
  const params=new URLSearchParams({country:"BR",language:"pt",limit:"1",types:"address,poi,place,locality,neighborhood",proximity:(routeCurrentPosition?Number(routeCurrentPosition.lng)+","+Number(routeCurrentPosition.lat):"-48.9530,-16.3281"),access_token:mapboxToken()});
  const response=await fetch("https://api.mapbox.com/geocoding/v5/mapbox.places/"+encodeURIComponent(query)+".json?"+params.toString());
  const data=await response.json().catch(()=>({})),feature=data.features?.[0],center=feature?.center;
  if(!response.ok||!Array.isArray(center)||center.length<2||!Number.isFinite(Number(center[0]))||!Number.isFinite(Number(center[1])))throw new Error("Mapbox não encontrou coordenadas confiáveis para: "+address);
  return {lat:Number(center[1]),lng:Number(center[0])};
 }
 if(!geoapifyAvailable())throw new Error("Configure o token público do Mapbox em Configurações ou abra o Gama Route pelo Gama Drive para ativar a Geoapify.");
 const params=new URLSearchParams({text:query,format:"json",lang:"pt",limit:"1",filter:"countrycode:br"});
 const response=await geoapifyRequest("search",params);
 if(!response.ok)throw new Error("Geoapify não conseguiu localizar: "+address);
 const data=await response.json(),p=data.results?.[0];if(!p||!Number.isFinite(Number(p.lat))||!Number.isFinite(Number(p.lon)))throw new Error("Não encontrei coordenadas para: "+address);
 return {lat:Number(p.lat),lng:Number(p.lon)};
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
 if(!activeRoute)return false;
 const points=routeRoadLinePoints();if(!points)return false;
 const signature=routeRoadLineSignature();
 if(routeRoadLineIsFresh())return true;
 if(routeRoadLineBusy)return false;
 routeRoadLineBusy=true;
 const token=++routeRoadLineToken;
 try{
  // Resposta imediata: retas ligando as paradas em ordem.
  routeApplyStraightRoadLine();routeDraw();
  if(!navigator.onLine){routeRoadLineFailedFor=signature;return false;}
  if(mapboxToken()){
   try{
    const features=[];let start=0;
    while(start<points.length-1){
     const chunk=points.slice(start,Math.min(start+25,points.length));
     const route=await mapboxDirections(chunk,{steps:false});
     if(token!==routeRoadLineToken)return false;
     features.push({type:"Feature",properties:{source:"mapbox",time:route.duration,distance:route.distance,legs:route.legs||[]},geometry:route.geometry});
     start+=chunk.length-1;
    }
    if(token!==routeRoadLineToken)return false;
    activeRoute.geometry=features;activeRoute.geometryStraight=false;activeRoute.geometrySignature=signature;routeRoadLineFailedFor="";
    routeSave();routeDraw();return true;
   }catch(error){
    console.warn("Mapbox Directions falhou; tentando o provedor anterior:",error);
    if(!geoapifyAvailable()){routeRoadLineFailedFor=signature;return false;}
   }
  }
  if(!geoapifyAvailable()){routeRoadLineFailedFor=signature;return false;}
  const features=[];
  let start=0;
  while(start<points.length-1){
   const chunk=points.slice(start,Math.min(start+20,points.length));
   const params=new URLSearchParams({waypoints:chunk.map(p=>p.lat+","+p.lng).join("|"),mode:gamaVehicleMode(),...(gamaAvoidTolls()?{avoid:"tolls"}:{})});
   const response=await geoapifyRequest("routing",params);
   if(token!==routeRoadLineToken)return false;
   if(!response.ok){let detail="";try{const e=await response.json();detail=e.message||e.error||"";}catch(_){}throw new Error(detail||"Geoapify não conseguiu calcular o caminho (HTTP "+response.status+").");}
   const data=await response.json(),feature=data.features?.[0];
   if(!feature)throw new Error("O serviço não retornou um caminho para esta rota.");
   features.push(feature);
   start+=chunk.length-1;
  }
  if(token!==routeRoadLineToken)return false;
  activeRoute.geometry=features;
  activeRoute.geometryStraight=false;
  activeRoute.geometrySignature=signature;
  routeRoadLineFailedFor="";
  routeSave();routeDraw();
  return true;
 }catch(error){
  console.warn("Não foi possível calcular o traçado completo:",error);
  routeRoadLineFailedFor=signature;
  return false;
 }finally{
  routeRoadLineBusy=false;
 }
}
function ensureRouteBoundsControls(groups){
 let panel=$("routeBoundsControls");
 if(!panel){panel=document.createElement("div");panel.id="routeBoundsControls";panel.className="route-bounds-controls";const title=document.createElement("strong");title.textContent="Pontos de início e fim (opcional)";const hint=document.createElement("p");hint.textContent="Sem parada inicial escolhida, a rota começa pela sua localização. A ordem é estimada pela proximidade dos pinos.";const sl=document.createElement("label");sl.textContent="Começar por esta parada";const start=document.createElement("select");start.id="routeStartStopSelect";const el=document.createElement("label");el.textContent="Terminar nesta parada";const end=document.createElement("select");end.id="routeEndStopSelect";panel.append(title,hint,sl,start,el,end);$("openRoutePlanner")?.parentNode?.insertBefore(panel,$("openRoutePlanner"));}
 const fill=(select,placeholder)=>{if(!select)return;const prev=select.value;select.replaceChildren();const empty=document.createElement("option");empty.value="";empty.textContent=placeholder;select.append(empty);groups.forEach((g,i)=>{const o=document.createElement("option");o.value=routeGroupId(g,i);o.textContent=(g.stopNumbers?.length?"Parada "+g.stopNumbers.join("/")+" — ":"")+g.address;select.append(o)});if([...select.options].some(o=>o.value===prev))select.value=prev;};
 fill($("routeStartStopSelect"),"Minha localização atual");fill($("routeEndStopSelect"),"Sem parada final definida");
}
async function routePrepare(){
 const button=$("openRoutePlanner");button.disabled=true;button.textContent="Preparando rota...";
 try{
  if(activeRoute&&!activeRoute.finishedAt){history.pushState({shopeeRoute:"screen"},"","#route-screen");routeBackState="screen";$("routeTitle").textContent="Retomar rota";$("routeScreen").classList.remove("hidden");document.querySelector("main").classList.add("hidden");document.body.classList.add("route-home");routeRender();if(activeRoute.mapVisible){routeInitMap().then(()=>routeDraw()).catch(error=>console.warn("Não foi possível abrir o mapa da rota:",error));}return;}
  const groups=groupStops();if(!groups.length)throw new Error("Cadastre ou importe os pacotes antes de montar uma rota.");
  const startId=$("routeStartStopSelect")?.value||"",endId=$("routeEndStopSelect")?.value||"";if(startId&&startId===endId)throw new Error("A parada inicial e a parada final não podem ser a mesma.");
  const routeStops=[],missing=[];groups.forEach((g,i)=>{const first=g.items[0],coord=coordinates(first)||coordinates(g);if(!coord){missing.push(g.address||first.address||("Parada "+(i+1)));return;}routeStops.push({id:routeGroupId(g,i),stopNumber:(g.stopNumbers||[]).join(", "),address:g.address||first.address,neighborhood:g.neighborhood||first.neighborhood||"",city:first.city||"",zipcode:(first.values&&first.values[7])||"",observation:[...new Set(g.items.map(x=>String(x.observation||"").trim()).filter(Boolean))].join(" / "),kind:"delivery",packageLocator:"",packages:g.items.length,lat:coord.lat,lng:coord.lng,status:"pending",sourceIndexes:g._sourceIndexes||[]});});
  if(missing.length)throw new Error("Faltam pinos em "+missing.length+" parada(s): "+missing.slice(0,5).join("; ")+(missing.length>5?"…":"")+". Cole o link do pino do Google Maps ou as coordenadas e salve. Nenhum pacote foi apagado.");
  const firstStop=startId?routeStops.find(x=>x.id===startId):null,lastStop=endId?routeStops.find(x=>x.id===endId):null;if(startId&&!firstStop)throw new Error("A parada inicial selecionada não foi encontrada.");if(endId&&!lastStop)throw new Error("A parada final selecionada não foi encontrada.");
  const origin=firstStop?{lat:firstStop.lat,lng:firstStop.lng}:await routeGetPosition();
  const middle=routeStops.filter(x=>x.id!==firstStop?.id&&x.id!==lastStop?.id);
  const ordered=[...(firstStop?[firstStop]:[]),...routeOptimizeNearest(middle,origin),...(lastStop?[lastStop]:[])];
  ordered.forEach((s,i)=>{s.originalIndex=i+1;});
  activeRoute={createdAt:new Date().toISOString(),start:origin,stops:ordered,geometry:[],currentIndex:0,startStopId:firstStop?.id||null,endStopId:lastStop?.id||null};
  /* Rascunho de "Criar rota" (nome e data): aplica na rota nova e some. */
  try{const draft=JSON.parse(localStorage.getItem("gamaRouteDraft")||"null");if(draft){if(draft.name)activeRoute.name=draft.name;if(draft.routeDate)activeRoute.routeDate=draft.routeDate;localStorage.removeItem("gamaRouteDraft");}}catch(_){}
  routeSelectedId=activeRoute.stops[0]?.id||null;routeSave();
  // As paradas saem da lista inicial para a rota ativa: registra os identificadores
  // como removidos da lista, para a cópia da nuvem não trazê-los de volta na próxima abertura.
  try{registerDeletedStops(stops.map(stop=>stop&&stop._syncId));}catch(_){}
  stops=[];save();
  history.pushState({shopeeRoute:"screen"},"","#route-screen");routeBackState="screen";$("routeTitle").textContent="Rota organizada";$("routeScreen").classList.remove("hidden");document.querySelector("main").classList.add("hidden");document.body.classList.add("route-home");$("routeMapCanvas")?.classList.add("map-visible");routeSave();if($("routeToggleMap"))$("routeToggleMap").textContent="Ocultar mapa";routeRender();routeInitMap().then(()=>routeDraw()).catch(error=>console.warn("Não foi possível abrir o mapa da rota:",error));
 }catch(error){showValidation("bad","Não foi possível preparar a rota",error.message||String(error));}
 finally{button.disabled=stops.length===0;button.textContent="Organizar e iniciar rota";}
}
/* Camadas de azulejo do mapa (v175): claro = OpenStreetMap; escuro = Esri
   World Dark Gray, sem marca d'água. O CARTO dark_all foi removido: sem
   chave de API ele pinta "API KEY" na diagonal do mapa. O Esri só tem dados
   até o zoom 16 em Anápolis (acima disso devolve "Map data not yet
   available"), por isso maxNativeZoom:16 — o Leaflet amplia os azulejos do
   zoom 16 para 17-19 em vez de pedir azulejos inexistentes. (v178)
   updateWhenIdle:false: na navegação o mapa acompanha o GPS sem parar, e com
   o padrão (só carregar azulejo com o mapa parado) os cantos ficavam cinzas
   sem azulejo, como no canto superior esquerdo do print da v177.
   keepBuffer:4: mais azulejos pré-carregados ao redor da área visível, para
   o mapa girado (setBearing) não deixar buraco nos cantos. */
function routeCreateTileLayer(L){
 const token=mapboxToken();
 if(token){
  const style=routeMapDark?"dark-v11":"streets-v12";
  const url="https://api.mapbox.com/styles/v1/mapbox/"+style+"/tiles/512/{z}/{x}/{y}?access_token="+encodeURIComponent(token);
  return L.tileLayer(url,{attribution:'© <a href="https://www.mapbox.com/about/maps/">Mapbox</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',tileSize:512,zoomOffset:-1,maxZoom:20,updateWhenIdle:false,keepBuffer:4});
 }
 if(routeMapDark)return L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",{attribution:"Esri, HERE, Garmin, © OpenStreetMap contributors",maxZoom:19,maxNativeZoom:16,updateWhenIdle:false,keepBuffer:4});
 return L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{attribution:"© OpenStreetMap contributors",maxZoom:19,subdomains:"abcd",updateWhenIdle:false,keepBuffer:4});
}
window.gamaRouteRefreshMapProvider=function(){
 if(!routeMap||!window.L)return false;
 if(routeMapTileLayer)routeMap.removeLayer(routeMapTileLayer);
 routeMapTileLayer=routeCreateTileLayer(window.L).addTo(routeMap);
 routeMap.getContainer().classList.toggle("route-map-dark",routeMapDark);
 routeDraw();
 return true;
};
window.addEventListener("gama-route-map-token-updated",()=>{try{window.gamaRouteRefreshMapProvider?.();}catch(error){console.warn("Falha ao atualizar o mapa Mapbox:",error);}});
/* Alternar o mapa claro/escuro (botão de camadas flutuante e interruptor do mapa). */
let routeMapInitializing=false;
function routeToggleMapDark(){
 routeMapDark=!routeMapDark;localStorage.setItem("shopeeRouteMapDark",String(routeMapDark));
 if(routeMapTileLayer&&routeMap){routeMap.removeLayer(routeMapTileLayer);}
 if(routeMap){
  loadLeaflet().then(L=>{
   routeMapTileLayer=routeCreateTileLayer(L).addTo(routeMap);
   routeMap.getContainer().classList.toggle("route-map-dark",routeMapDark);
  }).catch(()=>{});
 }
 routeDraw();
}
/* (v176) Forçar o mapa em tela cheia com estilo inline: o estilo inline vence
   qualquer regra antiga da folha de estilos (ex.: o 52dvh do styles.css que
   cortou o mapa no print da v175, quando o aparelho serviu CSS desatualizado).
   O mesmo já está inline no index.html; aqui vale mesmo se o HTML estiver
   desatualizado e só o JS for novo. Chamar antes de criar o Leaflet, para ele
   já medir o tamanho certo na inicialização. (v177) Também zera o
   max-height: sem o max-height:none, o max-height:460px esquecido no
   styles.css travava o mapa em 460px mesmo com height:100%!important — foi
   a causa real do mapa cortado no print pós-v176. */
function routeForceMapFullscreen(){
 const screen=$("routeScreen"),canvas=$("routeMapCanvas");
 if(screen){screen.style.position="fixed";screen.style.inset="0";}
 if(canvas){canvas.style.position="absolute";canvas.style.inset="0";canvas.style.width="100%";canvas.style.height="100%";canvas.style.maxHeight="none";canvas.style.minHeight="0";}
}
async function routeInitMap(){
 if(routeMap||routeMapInitializing)return;
 routeMapInitializing=true;
 try{
 /* Sem rota ativa (tela inicial vazia): centra na posição do GPS ou em Anápolis. */
 const start=activeRoute?.start||routeCurrentPosition||{lat:-16.3281,lng:-48.9530};
 const L=await loadLeaflet();if(!routeMap){
  routeForceMapFullscreen();
  routeMap=L.map("routeMapCanvas",{zoomControl:true,scrollWheelZoom:true,rotate:!!L.Map.prototype.setBearing,bearing:0,rotateControl:false}).setView([start.lat,start.lng],activeRoute?17:13);
  /* Zoom no canto superior direito e atribuição no superior esquerdo (v173);
     a folha inferior cobre a parte de baixo do mapa em tela cheia. (v176) O
     cabeçalho do Gama Drive fica fora da WebView, então o CSS encosta os
     cantos no topo do mapa (10px), sem a folga de 76px da v171. */
  if(routeMap.zoomControl)routeMap.zoomControl.setPosition("topright");
  if(routeMap.attributionControl)routeMap.attributionControl.setPosition("topleft");
  routeMapTileLayer=routeCreateTileLayer(L).addTo(routeMap);
  routeMap.getContainer().classList.toggle("route-map-dark",routeMapDark);
  /* (v175) Se o tamanho do canvas mudar por qualquer motivo (WebView do Gama
     Drive redimensionada, teclado, retorno de outro app), avisa o Leaflet na
     hora: o evento resize da janela não dispara em todos esses casos, e sem
     o aviso o mapa fica com áreas cinzas sem azulejos. */
  if(typeof window!=="undefined"&&typeof window.ResizeObserver==="function"&&!window.__gamaRouteMapSizeObserver){
   try{
    window.__gamaRouteMapSizeObserver=new ResizeObserver(()=>{try{if(typeof window.gamaRouteInvalidateMap==="function")window.gamaRouteInvalidateMap();}catch(_){}});
    window.__gamaRouteMapSizeObserver.observe(routeMap.getContainer());
   }catch(_){}
  }
  routePastLine=L.polyline([],{color:"#8b98a8",weight:6,opacity:.38,lineCap:"round",lineJoin:"round"}).addTo(routeMap);
  routeLine=L.geoJSON(null,{style:{color:"#1688ff",weight:7,opacity:.96,lineCap:"round",lineJoin:"round"}}).addTo(routeMap);
  routeStopsLayer=L.layerGroup().addTo(routeMap);
  routeClusterLayer=L.layerGroup().addTo(routeMap);
  if(!routeClusterBound){routeClusterBound=true;routeMap.on("moveend zoomend",()=>{try{routeClusterStops();}catch(_){}});}
  routeUserMarker=L.marker([start.lat,start.lng],{icon:L.divIcon({className:"route-user-arrow-wrap",html:'<span class="route-user-arrow"></span>',iconSize:[34,34],iconAnchor:[17,17]}) ,zIndexOffset:1000}).addTo(routeMap).bindPopup("Sua localização");
  const addRouteMapToggle=(getLabel,onClick)=>{
   const control=L.control({position:"topright"});
   control.onAdd=function(){
    const button=L.DomUtil.create("button","route-address-toggle");
    button.type="button";button.setAttribute("aria-label",getLabel());
    const update=()=>{button.textContent=getLabel();button.setAttribute("aria-label",getLabel());};
    update();L.DomEvent.disableClickPropagation(button);L.DomEvent.disableScrollPropagation(button);
    L.DomEvent.on(button,"click",()=>{onClick();update();});
    return button;
   };
   control.addTo(routeMap);return control;
  };
  routeAddressLabelsControl=addRouteMapToggle(()=>routeAddressLabelsVisible?"Endereços: ligados":"Endereços: desligados",()=>{routeAddressLabelsVisible=!routeAddressLabelsVisible;localStorage.setItem("shopeeRouteAddressLabels",String(routeAddressLabelsVisible));routeDraw();});
  addRouteMapToggle(()=>routeAddressBold?"Texto: negrito":"Texto: normal",()=>{routeAddressBold=!routeAddressBold;localStorage.setItem("shopeeRouteAddressBold",String(routeAddressBold));routeDraw();});
  addRouteMapToggle(()=>routeMapDark?"Mapa: escuro":"Mapa: claro",()=>routeToggleMapDark());
 }
 routeDraw();setTimeout(()=>{try{if(typeof window.gamaRouteInvalidateMap==="function")window.gamaRouteInvalidateMap();}catch(_){}},150);
 }finally{
  routeMapInitializing=false;
 }
}
/* Garantir o mapa da tela inicial: cria uma vez, depois só atualiza o tamanho. */
window.gamaRouteEnsureRouteMap=function(){
 if(routeMap){
  routeForceMapFullscreen();
  /* (v175) Rajada de invalidações enquanto a tela assenta: a WebView pode
     mudar de tamanho logo depois da abertura, e um único invalidate (150ms)
     às vezes lia o tamanho antes dele assentar, deixando áreas cinzas. */
  [150,500,1200].forEach(function(delay){setTimeout(()=>{try{if(typeof window.gamaRouteInvalidateMap==="function")window.gamaRouteInvalidateMap();}catch(_){}},delay);});
  if(activeRoute)routeDraw();return Promise.resolve(true);
 }
 return routeInitMap().then(()=>{if(activeRoute)routeDraw();return true;}).catch(error=>{console.warn("Não foi possível abrir o mapa da rota:",error);return false;});
};
/* Altura da folha inferior (v173): o mapa em tela cheia fica atrás dela; o
   enquadramento da rota deixa espaço livre acima da folha. */
function routeMapSheetHeight(){
 const screen=$("routeScreen");
 if(!screen||screen.classList.contains("navigation-fullscreen"))return 0;
 const h=(typeof window!=="undefined"&&window.innerHeight)||800;
 if(screen.classList.contains("sheet-full"))return Math.max(0,h-152);
 if(screen.classList.contains("sheet-mini"))return 116;
 if(screen.classList.contains("sheet-peek"))return 232;
 return Math.round(h*0.56);
}
window.gamaRouteSheetHeight=routeMapSheetHeight;
/* Recalcular o tamanho do mapa (v174): chamar depois que a folha muda de
   tamanho ou a tela gira, para os tiles cobrirem a área nova. Não recalcula
   a rota nem recentraliza — só avisa o Leaflet do tamanho novo. (v175) Além
   do tamanho, redesenha a camada de azulejos: quando o mapa ficou com área
   cinza, o Leaflet às vezes marcava os azulejos como carregados sem eles
   existirem, e só o invalidateSize não trazia os azulejos de volta. */
window.gamaRouteInvalidateMap=function(){
 if(typeof routeMap!=="undefined"&&routeMap){try{routeMap.invalidateSize({pan:false});}catch(_){}}
 if(typeof routeMapTileLayer!=="undefined"&&routeMapTileLayer&&routeMapTileLayer.redraw){try{routeMapTileLayer.redraw();}catch(_){}}
};
/* Centralizar o mapa num ponto deixando-o visível acima da folha (v173). */
function routeCenterMapOn(lat,lng,zoom){
 if(!routeMap)return;
 routeMap.setView([lat,lng],zoom,{animate:true});
 if(typeof routeMap.panBy==="function"){
  const sheetH=routeMapSheetHeight();
  if(sheetH>0)routeMap.panBy([0,Math.round(sheetH/2)],{animate:true});
 }
}
window.gamaRouteCenterMapOn=routeCenterMapOn;
/* Fechar o cartão da parada aberto sobre o mapa (v173). */
function routeHideStopCard(){
 const screen=$("routeScreen");
 if(screen)screen.classList.remove("route-show-stop");
}
window.gamaRouteHideStopCard=routeHideStopCard;
/* Enquadrar a rota inteira no mapa (ou a posição atual, sem rota). */
function routeFitRoute(){
 if(!routeMap)return;
 const bounds=[];
 if(activeRoute?.stops?.length){activeRoute.stops.forEach(s=>{if(Number.isFinite(Number(s.lat))&&Number.isFinite(Number(s.lng)))bounds.push([Number(s.lat),Number(s.lng)]);});if(activeRoute.start)bounds.push([activeRoute.start.lat,activeRoute.start.lng]);}
 if(routeCurrentPosition)bounds.push([routeCurrentPosition.lat,routeCurrentPosition.lng]);
 if(bounds.length)routeMap.fitBounds(bounds,{paddingTopLeft:[30,110],paddingBottomRight:[30,routeMapSheetHeight()+30],maxZoom:16});
 else if(routeCurrentPosition)routeMap.setView([routeCurrentPosition.lat,routeCurrentPosition.lng],16,{animate:true});
 else routeMap.setView([-16.3281,-48.9530],13,{animate:true});
}
window.gamaRouteFitRoute=routeFitRoute;
function routeDrawProgress(){
 if(!routeMap||!activeRoute||!routeLine)return;
 routeLine.clearLayers();if(routePastLine)routePastLine.setLatLngs([]);
 // Traçado completo da rota (todas as paradas, em ordem) quando existe.
 if(activeRoute.geometry?.length){
  activeRoute.geometry.forEach(feature=>routeLine.addData(feature));
 }
 // Trecho atual por cima: vem da posição do GPS e é mais recente que o traçado completo.
 if(activeRoute.currentLegGeometry){
  const geometry=activeRoute.currentLegGeometry.geometry;
  if(geometry?.coordinates?.length)routeLine.addData(activeRoute.currentLegGeometry);
  else routeLine.addData(routeNavLeg||activeRoute.currentLegGeometry);
 }
 if(!activeRoute.geometry?.length&&!activeRoute.currentLegGeometry){
  const next=routeCurrentStop(),from=routeCurrentPosition||activeRoute.start;
  if(next&&from)routeLine.addData({type:"Feature",properties:{},geometry:{type:"LineString",coordinates:[[from.lng,from.lat],[next.lng,next.lat]]}});
 }
}
function routeMarkerAddressLabel(stop){
  const raw=String(stop.address||"").trim();
  const observation=String(stop.observation||"").trim();
  const source=[raw,observation].filter(Boolean).join(" ");
  if(!source)return "";
  // O endereço da Shopee costuma vir como: Rua, número Qd X lote Y / complemento.
  const street=(raw.split(",")[0]||"").trim()
    .replace(/\s+(?:n[º°o]?\.?\s*)?\d+[a-z]?\s*$/i,"").trim();
  const afterStreet=raw.includes(",")?raw.slice(raw.indexOf(",")+1):raw;
  const numberMatch=afterStreet.match(/^\s*(?:n[º°o]?\.?\s*)?(\d+[a-z]?)\b/i)
    ||source.match(/\b(?:n[º°o]|numero|número)\s*[:.-]?\s*(\d+[a-z]?)\b/i);
  const quadraMatch=source.match(/\b(?:quadra|qd|q)\s*[:.-]?\s*([\p{L}\d-]+)/iu);
  const loteMatch=source.match(/\b(?:lote|lt)\s*[:.-]?\s*([\p{L}\d-]+)/iu);
  return [
    street,
    quadraMatch?"Qd "+quadraMatch[1]:"",
    loteMatch?"Lote "+loteMatch[1]:"",
    numberMatch?"Nº "+numberMatch[1]:""
  ].filter(Boolean).join(" • ");
}
function routeStartInlineStopMove(stop,marker,displayStop){
 if(!navigator.onLine){alert("Conecte-se à internet para atualizar o endereço do ponto.");return;}
 if(!marker||!marker.dragging){alert("Não foi possível ativar o ajuste deste marcador. Feche e abra o mapa novamente.");return;}
 routeFollowMap=false;
 if(routeMap&&typeof routeMap.setBearing==="function")routeMap.setBearing(0);
 if(routeMap)routeMap.setView([stop.lat,stop.lng],18,{animate:true});
 const original={lat:stop.lat,lng:stop.lng};marker.dragging.enable();marker.closePopup();
 const panel=document.createElement("div");panel.className="route-marker-popup";
 const message=document.createElement("p");message.textContent="Arraste o marcador até o local correto. Solte para consultar o endereço.";
 const preview=document.createElement("p");preview.textContent="Aguardando nova posição...";
 const actions=document.createElement("div");actions.className="route-marker-actions";
 const save=document.createElement("button");save.type="button";save.textContent="Confirmar posição";save.disabled=true;
 const cancel=document.createElement("button");cancel.type="button";cancel.textContent="Cancelar";
 actions.append(save,cancel);panel.append(message,preview,actions);marker.bindPopup(panel).openPopup();
 let pendingPoint=null,pendingAddress=null,request=0;
 marker.off("dragend");
 marker.on("dragend",async()=>{
  const id=++request,p=marker.getLatLng();pendingPoint={lat:p.lat,lng:p.lng};pendingAddress=null;preview.textContent="Consultando endereço do novo local...";save.disabled=true;marker.openPopup();
  try{const source=geoapifyAvailable()?"geoapify":googleMapsKey()?"google":null;if(!source)throw new Error("Configure Geoapify ou Google Maps para consultar o endereço.");const result=source==="geoapify"?await geoapifyReverse(pendingPoint):await reverseGeocodeMapPoint(pendingPoint);if(id!==request)return;pendingAddress=result;preview.textContent="Novo endereço: "+([result.address,result.neighborhood,result.city].filter(Boolean).join(" • ")||"Endereço não identificado");save.disabled=false;marker.openPopup();}
  catch(error){if(id===request)preview.textContent="Não foi possível consultar: "+(error.message||error);}
 });
 save.onclick=()=>{
  if(!pendingPoint||!pendingAddress)return;
  const lat=Number(pendingPoint.lat),lng=Number(pendingPoint.lng);
  if(!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180){preview.textContent="A posição selecionada é inválida. Arraste o marcador novamente.";return;}
  save.disabled=true;save.textContent="Salvando...";
  stop.lat=lat;stop.lng=lng;
  if(pendingAddress.address)stop.address=pendingAddress.address;
  if(pendingAddress.neighborhood)stop.neighborhood=pendingAddress.neighborhood;
  activeRoute.geometry=[];activeRoute.currentLeg=null;activeRoute.currentLegFor=null;activeRoute.currentLegGeometry=null;activeRoute.instructions=[];
  marker.dragging.disable();routeSave();routeMap.closePopup();routeRender();routeDraw();
  alert("Localização da parada atualizada e salva. A ordem das paradas foi mantida. Toque em Iniciar rota para calcular o novo caminho.");
 };
 cancel.onclick=()=>{request++;marker.dragging.disable();marker.setLatLng([original.lat,original.lng]);routeMap.closePopup();routeDraw();};
}
let routeDrawSignature="";
/* Agrupar pinos que se sobrepõem no mapa (v171): paradas muito próximas
   viram um círculo com a quantidade; tocar nele aproxima o zoom. Sem isso,
   21 paradas numa área pequena viravam uma pilha de pinos ilegível. A
   parada selecionada nunca entra no grupo, para continuar visível. */
function routeClusterStops(){
 if(!routeMap||!routeClusterLayer)return;
 try{
  routeClusterLayer.clearLayers();
  const items=routeStopMarkers.filter(e=>e&&e.marker&&e.stop);
  if(routeStopsLayer)items.forEach(e=>{try{if(!routeStopsLayer.hasLayer(e.marker))routeStopsLayer.addLayer(e.marker);}catch(_){}});
  if(!items.length)return;
  const zoom=routeMap.getZoom?routeMap.getZoom():15;
  if(zoom>=17)return; // perto o bastante: mostra todos os pinos
  const threshold=zoom<=13?56:44;
  const pts=items.map(e=>({e,p:routeMap.latLngToContainerPoint(e.marker.getLatLng())}));
  const used=new Set(),groups=[];
  pts.forEach((a,i)=>{
   if(used.has(i))return;
   const group=[a];used.add(i);
   pts.forEach((b,j)=>{
    if(used.has(j))return;
    if(Math.abs(a.p.x-b.p.x)<=threshold&&Math.abs(a.p.y-b.p.y)<=threshold){group.push(b);used.add(j);}
   });
   groups.push(group);
  });
  groups.forEach(group=>{
   if(group.length<2)return;
   const selected=group.find(x=>x.e.stop.id===routeSelectedId);
   const members=selected?group.filter(x=>x!==selected):group;
   if(members.length<2)return;
   const cx=members.reduce((s,x)=>s+x.p.x,0)/members.length;
   const cy=members.reduce((s,x)=>s+x.p.y,0)/members.length;
   const center=routeMap.containerPointToLatLng(window.L.point(cx,cy));
   members.forEach(x=>{try{routeStopsLayer.removeLayer(x.e.marker);}catch(_){}});
   const cluster=window.L.marker(center,{icon:window.L.divIcon({className:"route-cluster-marker-wrap",html:'<span class="route-cluster-marker">'+members.length+'</span>',iconSize:[38,38],iconAnchor:[19,19]}),keyboard:false});
   cluster.on("click",()=>{try{routeMap.setView(center,Math.min((routeMap.getZoom()||15)+2,18),{animate:true});}catch(_){}});
   cluster.addTo(routeClusterLayer);
  });
 }catch(_){/* mapa sem tamanho: mantém todos os pinos visíveis */}
}
function routeDraw(){
 if(!routeMap||!activeRoute)return;
 // Sem traçado ainda, mostra na hora as retas ligando as paradas em ordem.
 if(!activeRoute.geometry?.length)routeApplyStraightRoadLine();
 routeDrawProgress();
 routeScheduleRoadLine();
 const signature=JSON.stringify([activeRoute.stops.map(s=>[s.id,s.lat,s.lng,s.stopNumber,s.status,s.packages,s.address,s.observation]),routeSelectedId,routeAddressLabelsVisible,routeAddressBold,routeMapDark]);
 if(signature===routeDrawSignature)return;
 routeDrawSignature=signature;
 if(routeStopsLayer)routeStopsLayer.clearLayers();
 if(routeClusterLayer)routeClusterLayer.clearLayers();
 routeStopMarkers=[];
 const bounds=[];
 const createdMarkers=[];
 activeRoute.stops.forEach((s,i)=>{
  const displayStop=s.stopNumber||String(i+1);const markerStateClass=(s.status==="delivered"?" delivered":s.status==="failed"?" failed":"")+(s.id===routeSelectedId?" selected":"");const markerContent=s.status==="failed"?'<span class="route-failed-x" aria-label="Não entregue">×</span>':displayStop;const numberIcon=window.L.divIcon({className:"route-number-marker-wrap",html:'<span class="route-number-marker'+markerStateClass+'">'+markerContent+'</span>',iconSize:[34,34],iconAnchor:[17,17]});
  const popup=document.createElement("div");popup.className="route-marker-popup";const title=document.createElement("strong");title.textContent="Parada "+displayStop+" • Ordem "+(i+1)+" — "+s.address;const meta=document.createElement("p");meta.textContent=s.packages+" pacote(s) • "+(s.status==="pending"?"Pendente":s.status==="delivered"?"Entregue":"Não entregue");const actions=document.createElement("div");actions.className="route-marker-actions";const go=document.createElement("button");go.type="button";go.textContent="Selecionar";go.onclick=()=>{routeSelectStop(s);routeMap.closePopup();};const nav=document.createElement("button");nav.type="button";nav.textContent="Navegar";nav.onclick=()=>{routeMap.closePopup();routeOpenGoogleMaps(s);};const googlePin=document.createElement("button");googlePin.type="button";googlePin.textContent="Abrir pino no Google Maps";googlePin.onclick=()=>{window.open("https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(s.lat+","+s.lng),"_blank","noopener,noreferrer");};const edit=document.createElement("button");edit.type="button";edit.textContent="Editar parada";edit.onclick=()=>{routeMap.closePopup();routeEditStop(s);};const move=document.createElement("button");move.type="button";move.textContent="Mover localização";move.onclick=()=>routeStartInlineStopMove(s,marker,displayStop);actions.append(go,nav,googlePin,edit,move);if(s.status==="delivered"||s.status==="failed"){const undo=document.createElement("button");undo.type="button";undo.textContent=s.status==="delivered"?"Desfazer entrega":"Desfazer não entrega";undo.onclick=()=>{routeMap.closePopup();if(s.status==="delivered")routeUndoDelivered(s);else routeUndoFailed(s);};actions.append(undo);}popup.append(title,meta,actions);const marker=window.L.marker([s.lat,s.lng],{icon:numberIcon,draggable:true}).addTo(routeStopsLayer||routeMap).bindPopup(popup);marker.dragging.disable();marker.__routeStopId=s.id;createdMarkers.push({marker,stop:s});
  if(routeAddressLabelsVisible){
   const addressLabel=document.createElement("span");addressLabel.className="route-address-label";addressLabel.textContent=routeMarkerAddressLabel(s);
   if(addressLabel.textContent)marker.bindTooltip(addressLabel,{permanent:true,direction:"right",offset:[18,0],opacity:1,className:"route-address-tooltip"+(routeAddressBold?" route-address-bold":"")+(routeMapDark?" route-address-dark":""),pane:"tooltipPane"});
  }
  bounds.push([s.lat,s.lng]);
 });
 routeStopMarkers=createdMarkers;routeClusterStops();
 if(routeCurrentPosition)bounds.push([routeCurrentPosition.lat,routeCurrentPosition.lng]);
 if(bounds.length&&!routeNavigating&&!document.getElementById("routeScreen")?.classList.contains("navigation-fullscreen"))routeMap.fitBounds(bounds,{paddingTopLeft:[30,110],paddingBottomRight:[30,routeMapSheetHeight()+30],maxZoom:16});
}
function routeFocusStop(stop){
 routeCenterMapOn(stop.lat,stop.lng,17);
}
function routeExtractGoogleMapsCoordinates(value){
 const raw=String(value||"").trim();if(!raw)return null;
 const patterns=[
  /@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/,
  /[?&](?:q|query|ll|center|destination)=(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/i,
  /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/,
  /(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/
 ];
 for(const pattern of patterns){const m=raw.match(pattern);if(m){const lat=Number(m[1]),lng=Number(m[2]);if(Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180)return {lat,lng};}}
 return null;
}
function routeBeginStopMapAdjustment(stop){
 if(!stop)return;
 const overlay=document.createElement("div");overlay.className="route-edit-overlay";overlay.setAttribute("role","dialog");overlay.setAttribute("aria-modal","true");
 const sheet=document.createElement("div");sheet.className="route-edit-sheet";
 const title=document.createElement("h2");title.textContent="Ajustar localização no Google Maps";
 const address=document.createElement("p");address.textContent=stop.address||"Endereço da parada";
 const help=document.createElement("p");help.textContent="O Google Maps será aberto neste endereço. Ajuste o pino no aplicativo, copie o link compartilhado e volte aqui para colar.";
 const input=document.createElement("input");input.type="url";input.className="route-edit-input";input.placeholder="Cole aqui o link do pino ou as coordenadas";
 const status=document.createElement("p");status.className="hint";status.textContent="Aceita links completos do Google Maps com coordenadas ou latitude, longitude.";
 const open=document.createElement("button");open.type="button";open.className="route-edit-save";open.textContent="Abrir endereço no Google Maps";
 const apply=document.createElement("button");apply.type="button";apply.className="route-edit-save";apply.textContent="Aplicar localização";
 const cancel=document.createElement("button");cancel.type="button";cancel.className="route-edit-cancel";cancel.textContent="Cancelar";
 const close=()=>overlay.remove();
 open.onclick=()=>{
  routeOpenGoogleMapsSearch(stop.address||"");
 };
 apply.onclick=async()=>{
  const raw=input.value.trim();if(!raw){status.textContent="Cole o link do pino ou as coordenadas.";return;}
  apply.disabled=true;apply.textContent="Localizando...";
  try{
   let point=await resolveGoogleMapsSharedLink(raw);
   if(point.needsGeocode){
    const located=await geocodeGoogleMapsPlaceName([point.placeName,stop.address]);
    point={...point,lat:located.lat,lng:located.lng,approximate:true};
   }
   if(!Number.isFinite(Number(point.lat))||!Number.isFinite(Number(point.lng)))throw new Error("O link não retornou coordenadas válidas.");
   stop.lat=Number(point.lat);stop.lng=Number(point.lng);stop.updatedAt=new Date().toISOString();
   activeRoute.geometry=[];activeRoute.currentLeg=null;activeRoute.currentLegFor=null;activeRoute.currentLegGeometry=null;activeRoute.instructions=[];
   routeSave();routeRender();if(routeMap)routeDraw();
   status.textContent=(point.approximate?"Local aproximado localizado: ":"Pino atualizado: ")+stop.lat+", "+stop.lng;status.classList.remove("bad");
   apply.textContent="Localização aplicada";
  }catch(error){status.textContent=error.message||"Não consegui interpretar o link ou as coordenadas.";status.classList.add("bad");apply.disabled=false;apply.textContent="Aplicar localização";}
 };
 cancel.onclick=close;overlay.onclick=e=>{if(e.target===overlay)close();};
 sheet.append(title,address,help,open,input,apply,status,cancel);overlay.append(sheet);document.body.append(overlay);
}
function routeStartGPS(){
  if(routeMap&&!routeMap.__manualPanBound){routeMap.on("dragstart",()=>{routeFollowMap=false;});routeMap.__manualPanBound=true;}
  if(!navigator.geolocation||routeWatchId!==null)return;
  let routeLastUiRenderAt=0,routeLastGuidanceAt=0,routeLastProgressAt=0,routeLastBearingAt=0,routeLastPanAt=0,routeLastUserIconHeading=null,routeLastMapBearing=null,hasUsableHeading=false;
  routeWatchId=navigator.geolocation.watchPosition(p=>{
   if(!Number.isFinite(p.coords.latitude)||!Number.isFinite(p.coords.longitude)||Date.now()-p.timestamp>8000)return;
   const nextPosition={lat:p.coords.latitude,lng:p.coords.longitude},gpsNow=Date.now();
   const gpsElapsed=routeLastGpsAt?Math.max(.2,(gpsNow-routeLastGpsAt)/1000):0;
   const gpsMovement=routeLastGpsPoint?routeDistance(routeLastGpsPoint,nextPosition):0;
   const gpsSpeed=Number(p.coords.speed)||0,estimatedSpeed=gpsElapsed>0?gpsMovement/gpsElapsed:0,effectiveSpeed=Math.max(gpsSpeed,estimatedSpeed);
   const accuracy=Number(p.coords.accuracy)||50;
   let nextHeading=null;
   if(Number.isFinite(p.coords.heading)&&p.coords.heading!==null&&gpsSpeed>0.6)nextHeading=p.coords.heading;
   else if(routeLastGpsPoint&&gpsMovement>Math.max(2.5,Math.min(accuracy,25)*0.35)&&effectiveSpeed>0.5){
    const toRad=v=>v*Math.PI/180,toDeg=v=>v*180/Math.PI;
    const lat1=toRad(routeLastGpsPoint.lat),lat2=toRad(nextPosition.lat),dLng=toRad(nextPosition.lng-routeLastGpsPoint.lng);
    nextHeading=(toDeg(Math.atan2(Math.sin(dLng)*Math.cos(lat2),Math.cos(lat1)*Math.sin(lat2)-Math.sin(lat1)*Math.cos(lat2)*Math.cos(dLng)))+360)%360;
   }
   if(Number.isFinite(nextHeading)){
    if(!hasUsableHeading){routeHeading=nextHeading;hasUsableHeading=true;}
    else{const delta=((nextHeading-routeHeading+540)%360)-180;routeHeading=(routeHeading+delta*0.28+360)%360;}
   }
   routeLastGpsPoint=nextPosition;routeLastGpsAt=gpsNow;routeCurrentPosition=nextPosition;
   const now=Date.now(),rotating=routeMap&&typeof routeMap.setBearing==="function"&&routeNavigating&&routeFollowMap;
   if(rotating&&hasUsableHeading&&now-routeLastBearingAt>180){
    const targetBearing=-routeHeading,bearingDelta=routeLastMapBearing===null?Infinity:Math.abs(((targetBearing-routeLastMapBearing+540)%360)-180);
    if(bearingDelta>1){routeMap.setBearing(targetBearing);routeLastMapBearing=targetBearing;routeLastBearingAt=now;}
   }
   if(routeUserMarker){
    routeUserMarker.setLatLng([routeCurrentPosition.lat,routeCurrentPosition.lng]);
    const iconHeading=rotating?0:Math.round(routeHeading/4)*4;
    if(routeLastUserIconHeading===null||Math.abs(((iconHeading-routeLastUserIconHeading+540)%360)-180)>=4){
     routeUserMarker.setIcon(window.L.divIcon({className:"route-user-arrow-wrap",html:'<span class="route-user-arrow" style="transform:rotate('+iconHeading+'deg)"></span>',iconSize:[34,34],iconAnchor:[17,17]}));
     routeLastUserIconHeading=iconHeading;
    }
   }
   /* (v178) Acompanhar o GPS com menos atraso: o mapa se move a cada correção
      do GPS em vez de esperar 350ms, para o movimento ficar mais fluido. */
   if(routeNavigating&&routeFollowMap&&routeMap&&now-routeLastPanAt>250){
    const center=routeMap.getCenter(),target=[routeCurrentPosition.lat,routeCurrentPosition.lng];
    if(routeMap.distance(center,target)>1.5)routeMap.panTo(target,{animate:true,duration:.3,easeLinearity:.18,noMoveStart:true});
    routeLastPanAt=now;
   }
   if(routeNavigating){
    if(now-routeLastGuidanceAt>=900){routeUpdateGuidance();routeLastGuidanceAt=now;}
    if(now-routeLastProgressAt>=1300){routeDrawProgress();routeLastProgressAt=now;}
   }
   if(now-routeLastUiRenderAt>=700){routeRender();routeLastUiRenderAt=now;}
  },e=>{$("routeDistance").textContent="GPS indisponível; confira a permissão de localização.";},{enableHighAccuracy:true,maximumAge:0,timeout:20000});
 }
 function routeStopGPS(){if(routeWatchId!==null){navigator.geolocation.clearWatch(routeWatchId);routeWatchId=null;}}
 function routeExitFullscreen(){const screen=$("routeScreen");if(!screen)return;screen.classList.remove("navigation-fullscreen","show-stop-list");if(routeMap)[180,420].forEach(delay=>setTimeout(()=>routeMap?.invalidateSize({pan:false}),delay));}
function routeOpenHistory(){
 const items=JSON.parse(localStorage.getItem(ROUTE_HISTORY_KEY)||"[]");
 let panel=$("routeHistoryPanel");if(panel){panel.remove();return;}
 panel=document.createElement("div");panel.id="routeHistoryPanel";panel.className="route-history-overlay";
 const card=document.createElement("section");card.className="route-history-card";
 const head=document.createElement("div");head.className="route-history-head";const title=document.createElement("strong");title.textContent="Histórico de rotas";const close=document.createElement("button");close.type="button";close.textContent="Fechar";close.onclick=()=>panel.remove();head.append(title,close);card.append(head);
 if(!items.length){const empty=document.createElement("p");empty.textContent="Nenhuma rota finalizada foi salva ainda.";card.append(empty);}
 items.forEach(item=>{const row=document.createElement("article");row.className="route-history-item";const date=document.createElement("strong");date.textContent=new Date(item.finishedAt||item.createdAt).toLocaleString("pt-BR");const summary=document.createElement("p");summary.textContent=(item.total||0)+" paradas • "+(item.delivered||0)+" entregues • "+(item.failed||0)+" não entregues";const addresses=document.createElement("small");addresses.textContent=(item.stops||[]).map((s,index)=>(index+1)+". "+s.address+" ("+s.status+")").join("  |  ");row.append(date,summary,addresses);card.append(row);});
 panel.append(card);panel.addEventListener("click",e=>{if(e.target===panel)panel.remove();});$("routeScreen").append(panel);
}
function routeInstallStopCardSheet(){
 const card=$("routeCurrentCard"),handle=$("routeSheetHandle");if(!card||!handle||handle.dataset.bound==="true")return;
 handle.dataset.bound="true";
 const closeBtn=$("routeCurrentClose");
 if(closeBtn&&!closeBtn.dataset.bound){closeBtn.dataset.bound="true";closeBtn.addEventListener("click",routeHideStopCard);}
 let startY=0,lastY=0,dragging=false;
 const setCollapsed=collapsed=>{card.classList.toggle("is-collapsed",collapsed);handle.setAttribute("aria-expanded",String(!collapsed));};
 handle.addEventListener("pointerdown",event=>{startY=event.clientY;lastY=startY;dragging=true;handle.setPointerCapture?.(event.pointerId);});
 handle.addEventListener("pointermove",event=>{if(dragging)lastY=event.clientY;});
 const finish=()=>{if(!dragging)return;dragging=false;const delta=lastY-startY;if(delta>35)setCollapsed(true);else if(delta< -35)setCollapsed(false);};
 handle.addEventListener("pointerup",finish);handle.addEventListener("pointercancel",finish);
 handle.addEventListener("click",()=>{if(Math.abs(lastY-startY)<12)setCollapsed(!card.classList.contains("is-collapsed"));});
}
function routeInstallMapControls(){const screen=$("routeScreen"),top=screen?.querySelector(".route-topline");if(!top)return;if(!$("routeShowStops")){const stops=document.createElement("button");stops.id="routeShowStops";stops.type="button";stops.className="subtle";stops.textContent="☷ Paradas";stops.onclick=()=>{screen.classList.toggle("show-stop-list");stops.textContent=screen.classList.contains("show-stop-list")?"Fechar paradas":"☷ Paradas";};top.append(stops);}if(!$("routeHistoryButton")){const historyButton=document.createElement("button");historyButton.id="routeHistoryButton";historyButton.type="button";historyButton.className="subtle";historyButton.textContent="◷ Histórico";historyButton.onclick=routeOpenHistory;top.append(historyButton);}if(!$("routeRecenterMap")){const recenter=document.createElement("button");recenter.id="routeRecenterMap";recenter.type="button";recenter.className="subtle";recenter.textContent="◎ Centralizar";recenter.onclick=()=>{routeRecenterOnGps(recenter);};top.append(recenter);}if($("routeGuidance")&&!$("routeGuidanceToggle")){const toggle=document.createElement("button");toggle.id="routeGuidanceToggle";toggle.type="button";toggle.className="route-guidance-toggle";toggle.textContent="−";toggle.setAttribute("aria-label","Minimizar instrução de navegação");toggle.setAttribute("aria-expanded","true");toggle.onclick=()=>{const minimized=screen.classList.toggle("guidance-minimized");toggle.textContent=minimized?"+":"−";toggle.setAttribute("aria-label",minimized?"Expandir instrução de navegação":"Minimizar instrução de navegação");toggle.setAttribute("aria-expanded",String(!minimized));};$("routeGuidance")?.append(toggle);}}
function routeOpenExternalNavigationUrl(url){
 if(!url)return false;
 const opened=window.open(String(url),"_blank","noopener,noreferrer");
 return !!opened;
}
function routeLaunchAndroidApp(appUri,fallbackUrl){
 // Abre fora da tela atual, usando o mesmo padrão do botão do pino que já funciona no mapa.
 // Não navegar na própria WebView evita a tela preta e preserva o histórico do Gama Route.
 return routeOpenExternalNavigationUrl(fallbackUrl);
}
function routeOpenGoogleMapsSearch(query){
 const q=String(query||"").trim();if(!q){alert("Informe o endereço para pesquisar no Google Maps.");return;}
 const uri="geo:0,0?q="+encodeURIComponent(q);
 const web="https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(q);
 routeLaunchAndroidApp(uri,web);
}
function routeOpenListNavigation(stop){
 if(!stop)return;
 const pref=gamaSettings().navApp||"ask";
 if(pref==="google"||pref==="waze"){routeOpenExternalNavigationUrl(routeExternalNavUrl(pref,stop));return;}
 if(pref==="internal"){if(stop!==routeCurrentStop())routeSelectStop(stop);routeStartNavigation();return;}
 const overlay=document.createElement("div");overlay.className="route-edit-overlay";overlay.setAttribute("role","dialog");overlay.setAttribute("aria-modal","true");
 const sheet=document.createElement("div");sheet.className="route-edit-sheet";
 const title=document.createElement("h2");title.textContent="Escolher aplicativo de navegação";
 const address=document.createElement("p");address.textContent=stop.address||"Destino";
 const hasPin=stop.lat!==null&&stop.lat!==undefined&&stop.lng!==null&&stop.lng!==undefined&&Number.isFinite(Number(stop.lat))&&Number.isFinite(Number(stop.lng));
 const dest=hasPin?Number(stop.lat)+","+Number(stop.lng):(stop.address||"");
 const internal=document.createElement("button");internal.type="button";internal.className="route-edit-save";internal.textContent="Navegar no Gama Route (Mapbox)";
 const google=document.createElement("button");google.type="button";google.className="route-edit-save";google.textContent="Abrir no Google Maps";
 const waze=document.createElement("button");waze.type="button";waze.className="route-edit-save";waze.textContent="Abrir no Waze";
 const cancel=document.createElement("button");cancel.type="button";cancel.className="route-edit-cancel";cancel.textContent="Cancelar";
 const close=()=>overlay.remove();
 internal.onclick=()=>{close();if(stop!==routeCurrentStop())routeSelectStop(stop);routeStartNavigation();};
 google.onclick=()=>{const url="https://www.google.com/maps/dir/?api=1&destination="+encodeURIComponent(dest)+"&travelmode=driving&dir_action=navigate";close();routeOpenExternalNavigationUrl(url);};
 waze.onclick=()=>{const url=hasPin?"https://waze.com/ul?ll="+encodeURIComponent(dest)+"&navigate=yes":"https://waze.com/ul?q="+encodeURIComponent(dest)+"&navigate=yes";close();routeOpenExternalNavigationUrl(url);};
 cancel.onclick=close;overlay.onclick=e=>{if(e.target===overlay)close();};
 sheet.append(title,address,internal,google,waze,cancel);overlay.append(sheet);document.body.append(overlay);
}
function routeOpenGoogleMaps(stop){
 if(!stop)return;
 const pref=gamaSettings().navApp||"ask";
 if(pref==="google"||pref==="waze"){routeOpenExternalNavigationUrl(routeExternalNavUrl(pref,stop));return;}
 if(pref==="internal"){if(stop!==routeCurrentStop())routeSelectStop(stop);routeStartNavigation();return;}
 const overlay=document.createElement("div");overlay.className="route-edit-overlay";overlay.setAttribute("role","dialog");overlay.setAttribute("aria-modal","true");
 const sheet=document.createElement("div");sheet.className="route-edit-sheet";
 const title=document.createElement("h2");title.textContent="Escolher aplicativo de navegação";
 const address=document.createElement("p");address.textContent=(stop.address||"Destino")+" • "+(stop.packages||1)+" pacote(s)";
 const hasPin=stop.lat!==null&&stop.lat!==undefined&&stop.lng!==null&&stop.lng!==undefined&&Number.isFinite(Number(stop.lat))&&Number.isFinite(Number(stop.lng));
 const dest=hasPin?Number(stop.lat)+","+Number(stop.lng):(stop.address||"");
 const internal=document.createElement("button");internal.type="button";internal.className="route-edit-save";internal.textContent="Navegar no Gama Route (Mapbox)";
 const google=document.createElement("button");google.type="button";google.className="route-edit-save";google.textContent="Abrir no Google Maps";
 const waze=document.createElement("button");waze.type="button";waze.className="route-edit-save";waze.textContent="Abrir no Waze";
 const cancel=document.createElement("button");cancel.type="button";cancel.className="route-edit-cancel";cancel.textContent="Cancelar";
 const close=()=>overlay.remove();
 internal.onclick=()=>{close();if(stop!==routeCurrentStop())routeSelectStop(stop);routeStartNavigation();};
 google.onclick=()=>{const url="https://www.google.com/maps/dir/?api=1&destination="+encodeURIComponent(dest)+"&travelmode=driving&dir_action=navigate";close();routeOpenExternalNavigationUrl(url);};
 waze.onclick=()=>{const url=hasPin?"https://waze.com/ul?ll="+encodeURIComponent(dest)+"&navigate=yes":"https://waze.com/ul?q="+encodeURIComponent(dest)+"&navigate=yes";close();routeOpenExternalNavigationUrl(url);};
 cancel.onclick=close;overlay.onclick=e=>{if(e.target===overlay)close();};
 sheet.append(title,address,internal,google,waze,cancel);overlay.append(sheet);document.body.append(overlay);
}
async function routeStartNavigation(){
 const stop=routeCurrentStop();if(!stop){alert("Não há paradas pendentes.");return;}
 if(!navigator.geolocation){alert("Este aparelho não disponibiliza GPS para a navegação interna.");return;}
 const startButton=$("routeStartNavigation"),stopButton=$("routeStopNavigation");
 if(startButton)startButton.disabled=true;
 try{
  if(!routeCurrentPosition){
   const position=await new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,{enableHighAccuracy:true,maximumAge:10000,timeout:15000}));
   routeCurrentPosition={lat:position.coords.latitude,lng:position.coords.longitude};
  }
  const canvas=$("routeMapCanvas");
  if(canvas&&!canvas.classList.contains("map-visible")){canvas.classList.add("map-visible");if($("routeToggleMap"))$("routeToggleMap").textContent="Ocultar mapa";}
  if(!routeMap)await routeInitMap();
  if(routeMap&&typeof routeMap.invalidateSize==="function")routeMap.invalidateSize({pan:false});
  routeNavigating=true;routeFollowMap=true;routeLastInstruction=-1;routeLastSpokenText="";
  await routeFetchNavigationLeg(stop);
  routeStartGPS();
  if(stopButton)stopButton.disabled=false;
  if(routeMap)routeMap.setView([routeCurrentPosition.lat,routeCurrentPosition.lng],17,{animate:true});
  routeUpdateGuidance();
  const firstInstruction=activeRoute.instructions?.[0]?.instructionText;
  if(firstInstruction)routeSpeakInstruction(firstInstruction);
 }catch(error){
  routeNavigating=false;
  if(startButton)startButton.disabled=false;
  if(stopButton)stopButton.disabled=true;
  alert("Não foi possível iniciar a navegação do Gama Route: "+(error.message||error));
 }
}
function routePauseNavigation(){
 routeNavigating=false;$("routeStartNavigation").disabled=false;$("routeStopNavigation").disabled=true;
 setGuidanceText("routeInstruction","Navegação pausada");setGuidanceText("routeInstructionDistance","Toque em Iniciar rota para continuar");routeFollowMap=true;
}
async function routeFetchNavigationLeg(stop){
 if(!navigator.onLine)throw new Error("Conecte-se à internet para calcular a rota pelas ruas.");
 const from=routeCurrentPosition||activeRoute.start;
 if(!from)throw new Error("A localização de origem ainda não está disponível.");
 let feature=null;
 if(mapboxToken()){
  const route=await mapboxDirections([from,{lat:Number(stop.lat),lng:Number(stop.lng)}],{steps:true});
  feature={type:"Feature",properties:{time:route.duration,distance:route.distance,source:"mapbox",legs:route.legs||[]},geometry:route.geometry};
  routeNavLeg=feature;activeRoute.currentLeg=feature;activeRoute.currentLegFor=stop.id;activeRoute.instructions=[];
  (route.legs||[]).forEach(leg=>(leg.steps||[]).forEach(step=>{
   const point=step.maneuver?.location;
   const instruction=step.maneuver?.instruction||"Siga pela rota indicada";
   if(Array.isArray(point)&&point.length>=2&&Number.isFinite(Number(point[0]))&&Number.isFinite(Number(point[1])))activeRoute.instructions.push({...step,instructionText:instruction,_point:{lat:Number(point[1]),lng:Number(point[0])}});
  }));
 }else{
  if(!geoapifyAvailable())throw new Error("Configure o token público do Mapbox em Configurações para ativar a navegação.");
  const params=new URLSearchParams({waypoints:from.lat+","+from.lng+"|"+stop.lat+","+stop.lng,mode:gamaVehicleMode(),details:"instruction_details",lang:"pt-BR",...(gamaAvoidTolls()?{avoid:"tolls"}:{})});
  const response=await geoapifyRequest("routing",params);
  if(!response.ok){let detail="";try{const e=await response.json();detail=e.message||e.error||"";}catch(_){}throw new Error(detail||"Geoapify não conseguiu calcular o caminho (HTTP "+response.status+").");}
  const data=await response.json();feature=data.features?.[0];
  if(!feature)throw new Error("O serviço não retornou um caminho para esta parada.");
  routeNavLeg=feature;activeRoute.currentLeg=feature;activeRoute.currentLegFor=stop.id;activeRoute.instructions=[];
  const geometry=feature.geometry||{},rawCoordinates=geometry.coordinates||[],lines=geometry.type==="MultiLineString"?rawCoordinates:[rawCoordinates];
  (feature.properties?.legs||[]).forEach((leg,legIndex)=>(leg.steps||[]).forEach(step=>{
   const line=lines[Math.min(legIndex,lines.length-1)]||lines[0]||[],point=line[Number(step.from_index)]||line[Number(step.to_index)]||line[0],detail=step.instruction;
   const instruction=typeof detail==="string"?detail:(detail?.text||detail?.transition_instruction||detail?.pre_transition_instruction||detail?.post_transition_instruction||"Siga pela rota indicada");
   if(point&&Number.isFinite(Number(point[0]))&&Number.isFinite(Number(point[1])))activeRoute.instructions.push({...step,instructionText:instruction,_point:{lat:Number(point[1]),lng:Number(point[0])}});
  }));
 }
 activeRoute.currentLegGeometry=feature;
 routeLastInstruction=-1;routeSave();routeDraw();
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
 const source=geoapifyAvailable()?"geoapify":googleMapsKey()?"google":null;
 if(!source){editingRouteStopOnMap=null;alert("Configure a chave Geoapify ou Google Maps para ajustar a parada no mapa.");return;}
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
