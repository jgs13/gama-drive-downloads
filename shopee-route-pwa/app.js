const HEADERS = ["AT ID","Sequence","Stop","SPX TN","Destination Address","Bairro","City","Zipcode/Postal code","Latitude","Longitude"];
const $ = id => document.getElementById(id);
let stops = JSON.parse(localStorage.getItem("shopeeRouteStops") || "[]");
let pendingCandidate = null;
let selectedAddressCandidate = null;
let editingRouteStopOnMap = null;
let editingItems = null;
const GEOAPIFY_KEY_STORAGE="shopeeRouteGeoapifyKey";
let autocompleteRequestId=0;
let autocompleteTimer=null;
let autocompleteController=null;
const autocompleteCache=new Map();

function geoapifyKey(){return localStorage.getItem(GEOAPIFY_KEY_STORAGE)||"";}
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
  const response=await fetch("https://api.geoapify.com/v1/geocode/autocomplete?"+params.toString(),{signal});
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
 const key=geoapifyKey(),input=$("geoapifyAddressSearch"),results=$("geoapifyAddressResults"),voiceButton=$("voiceGeoapifySearch");
 if(!input||!results)return;
 input.disabled=!key;if(voiceButton)voiceButton.disabled=!key;
 input.placeholder=key?"Digite rua, número, bairro ou CEP em Anápolis":"Salve primeiro sua chave Geoapify acima";
 results.replaceChildren();
 if(!key){setGeoapifyStatus("A chave ainda não está salva neste aparelho. Cole a chave acima e toque em Salvar.");return;}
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

// Se o usuário editar manualmente os campos após escolher uma sugestão,
// descarta os dados vinculados à seleção para evitar CEP/coordenadas desatualizados.
$("address")?.addEventListener("input",()=>{if(selectedAddressCandidate?._mapSelected){selectedAddressCandidate.display_name=$("address").value.trim();return;}selectedAddressCandidate=null;});
$("neighborhood")?.addEventListener("input",()=>{if(selectedAddressCandidate?._mapSelected){selectedAddressCandidate._neighborhood=$("neighborhood").value.trim();return;}selectedAddressCandidate=null;});


/* Google Maps Places: provedor independente, sem substituir a Geoapify. */
const GOOGLE_KEY_STORAGE="shopeeRouteGoogleMapsKey";
const GOOGLE_MAPS_ENABLED=false; // Reativar quando o faturamento Stripe/Google estiver pronto.
let googlePlacesPromise=null, googleSessionToken=null, googleRequestId=0, googleTimer=null;
function googleMapsKey(){return GOOGLE_MAPS_ENABLED?(localStorage.getItem(GOOGLE_KEY_STORAGE)||""):"";}
function setGoogleMapsStatus(message,bad=false){
 const el=$("googleMapsKeyStatus");if(!el)return;
 el.textContent=message;el.classList.toggle("bad",bad);
}
let googleMapsScriptPromise=null,googleMapsAuthError=null;
window.gm_authFailure=()=>{googleMapsAuthError=new Error("O Google recusou a chave. Confira a restrição de site para https://jgs13.github.io/gama-drive-downloads/*, faturamento e APIs autorizadas.");};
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
 const input=$("googleMapsAddressSearch"),results=$("googleMapsAddressResults"),voice=$("voiceGoogleMapsSearch");
 if(!input||!results)return;
 const key=googleMapsKey();
 input.disabled=!key;if(voice)voice.disabled=!key;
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
function geoapifyReverse(point){
 const key=geoapifyKey();if(!key)throw new Error("Chave Geoapify não salva neste aparelho.");
 const url=new URL("https://api.geoapify.com/v1/geocode/reverse");
 url.search=new URLSearchParams({lat:String(point.lat),lon:String(point.lng),format:"json",lang:"pt",apiKey:key}).toString();
 return fetch(url).then(async response=>{if(!response.ok)throw new Error("Geoapify respondeu HTTP "+response.status);const data=await response.json();const p=data.results?.[0];if(!p)throw new Error("Nenhum endereço encontrado neste ponto.");
 const d=geoapifyAddressData(p);return {address:p.formatted||[d.street,d.number,d.city,d.state].filter(Boolean).join(", "),neighborhood:d.neighborhood,city:d.city||"Anápolis",postal:d.postal,houseNumber:d.number};});
}
function updateMapAddressPreview(point){
 const request=++mapAddressRequest;clearTimeout(mapAddressTimer);setMapAddressPreview("Atualizando endereço...");
 mapAddressTimer=setTimeout(async()=>{try{const result=geoapifyMapSource?await geoapifyReverse(point):await reverseGeocodeMapPoint(point);if(request!==mapAddressRequest)return;setMapAddressPreview([result.address,result.neighborhood,result.city].filter(Boolean).join(" • ")||"Endereço não identificado neste ponto");}catch(error){if(request===mapAddressRequest)setMapAddressPreview("Não foi possível identificar este ponto: "+(error.message||error));}},550);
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
 if(!geoapifyKey()){setMapStatus("Salve primeiro sua chave Geoapify nas configurações.",true);return;}
 geoapifyMapSource=true;showAddressMap();setMapStatus("Carregando mapa Geoapify...");
 const candidate=selectedAddressCandidate,lat=Number(candidate?._lat),lng=Number(candidate?._lng);
 mapStartCenter=Number.isFinite(lat)&&Number.isFinite(lng)&&lat!==0&&lng!==0?{lat,lng}:{lat:-16.3281,lng:-48.9530};mapSelectedPoint={...mapStartCenter};
 try{
  const L=await loadLeaflet(),key=geoapifyKey();
  if(!geoapifyLeafletMap){
   geoapifyLeafletMap=L.map("addressMapCanvas",{zoomControl:true,scrollWheelZoom:true}).setView([mapStartCenter.lat,mapStartCenter.lng],17);
   L.tileLayer("https://maps.geoapify.com/v1/tile/osm-carto/{z}/{x}/{y}.png?apiKey="+encodeURIComponent(key),{attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> © <a href="https://www.geoapify.com/">Geoapify</a>',maxZoom:20}).addTo(geoapifyLeafletMap);
   geoapifyLeafletMap.on("moveend",()=>{const p=geoapifyLeafletMap.getCenter();mapSelectedPoint={lat:p.lat,lng:p.lng};updateMapAddressPreview(mapSelectedPoint);});
  }else{geoapifyLeafletMap.setView([mapStartCenter.lat,mapStartCenter.lng],17);}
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
function reverseGeocodeMapPoint(point){
 return new Promise((resolve,reject)=>mapGeocoder.geocode({location:point},(results,status)=>{
  if(status!=="OK"||!results?.length){reject(new Error("Falha na consulta reversa do Google: "+status));return;}
  const best=results.find(r=>r.types?.includes("street_address"))||results.find(r=>r.types?.includes("premise"))||results[0],parts=best.address_components||[],get=type=>parts.find(p=>p.types.includes(type))?.long_name||"";
  resolve({address:best.formatted_address||"",neighborhood:get("sublocality_level_1")||get("neighborhood")||get("sublocality"),city:get("locality")||get("administrative_area_level_2")||"Anápolis",postal:get("postal_code"),houseNumber:get("street_number")});
 }));
}
/* O botão físico/gesto Voltar do Android fecha o mapa antes de sair da tela. */
let mapBackHistoryActive=false,mapClosingFromBack=false;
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
 if(mapBackHistoryActive&&!$("addressMapModal")?.classList.contains("hidden")){hideAddressMap(false);mapClosingFromBack=false;return;}
 const screen=$("routeScreen");
 if(screen&&!screen.classList.contains("hidden")){
  if(screen.classList.contains("navigation-fullscreen")){routeExitFullscreen();routeBackState="screen";}
  else{routePauseNavigation();routeExitFullscreen();routeStopGPS();screen.classList.add("hidden");document.querySelector("main")?.classList.remove("hidden");routeBackState=null;}
  history.pushState({shopeeRoute:screen.classList.contains("hidden")?"guard":"screen"},"",screen.classList.contains("hidden")?"#app":"#route-screen");
  return;
 }
 mapClosingFromBack=false;
});
$("openMapGeoapify")?.addEventListener("click",()=>openAddressMap("geoapify"));
$("openMapGoogle")?.addEventListener("click",()=>openAddressMap("google"));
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
   try{result=geoapifyMapSource?await geoapifyReverse(point):await reverseGeocodeMapPoint(point);}catch(error){throw new Error("Não foi possível identificar o endereço neste ponto: "+(error.message||error));}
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
  try{result=geoapifyMapSource?await geoapifyReverse(point):await reverseGeocodeMapPoint(point);}catch(error){throw new Error("Não foi possível confirmar o endereço: "+(error.message||error));}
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

function save(){ localStorage.setItem("shopeeRouteStops", JSON.stringify(stops)); 


render(); const b=$("openRoutePlanner");if(b)b.disabled=stops.length===0; }
function routeSaveLibraryHook(){routeRenderSavedPlans();}

const SAVED_ROUTES_KEY="shopeeRouteSavedPlans";
function routeSavedPlans(){
 let plans=[];try{plans=JSON.parse(localStorage.getItem(SAVED_ROUTES_KEY)||"[]");}catch(_){}
 const cutoff=Date.now()-30*24*60*60*1000;
 plans=(Array.isArray(plans)?plans:[]).filter(plan=>plan&&plan.id&&Date.parse(plan.savedAt||0)>=cutoff);
 localStorage.setItem(SAVED_ROUTES_KEY,JSON.stringify(plans));return plans;
}
function routeRenderSavedPlans(){
 const list=$("savedRoutesList");if(!list)return;const plans=routeSavedPlans();list.replaceChildren();
 if(!plans.length){const empty=document.createElement("p");empty.className="hint";empty.textContent="Nenhuma rota salva nos últimos 30 dias.";list.append(empty);return;}
 plans.sort((a,b)=>String(b.savedAt).localeCompare(String(a.savedAt))).forEach(plan=>{
  const row=document.createElement("button");row.type="button";row.className="saved-route-row";
  const date=document.createElement("span");date.textContent=plan.date||"Data não informada";
  const name=document.createElement("strong");name.textContent=plan.name||"Rota sem nome";
  const total=document.createElement("span");total.textContent=(plan.totalDeliveries||0)+" entregas";
  row.append(date,name,total);row.addEventListener("click",()=>routeRestoreSavedPlan(plan.id));list.append(row);
 });
}
function routeSaveCurrentPlan(){
 if(!stops.length&&!activeRoute?.stops?.length){alert("Não há entregas para salvar.");return;}
 const suggested=new Date().toLocaleDateString("pt-BR");
 const name=prompt("Nome do plano (ou informe uma identificação):","Plano "+suggested);if(name===null)return;
 const plans=routeSavedPlans(),snapshot=JSON.parse(JSON.stringify(stops));
 const routeSnapshot=activeRoute?JSON.parse(JSON.stringify(activeRoute)):null;
 const totalDeliveries=routeSnapshot?.stops?.length
  ?routeSnapshot.stops.reduce((sum,stop)=>sum+Math.max(1,Number(stop.packages)||1),0)
  :snapshot.length;
 const plan={id:"plan-"+Date.now()+"-"+Math.random().toString(36).slice(2,7),name:name.trim()||"Plano "+suggested,date:new Date().toLocaleDateString("sv-SE"),savedAt:new Date().toISOString(),stops:snapshot,activeRoute:routeSnapshot,totalDeliveries};
 plans.unshift(plan);localStorage.setItem(SAVED_ROUTES_KEY,JSON.stringify(plans));routeRenderSavedPlans();alert("Rota salva. Ela ficará disponível por 30 dias e será sincronizada quando houver internet.");
}
function routeRestoreSavedPlan(id){
 const plan=routeSavedPlans().find(item=>item.id===id);if(!plan)return;
 if((stops.length||activeRoute?.stops?.length)&&!confirm("Restaurar este plano substituirá a lista de pacotes e a rota atual deste aparelho. Deseja continuar?"))return;
 stops=JSON.parse(JSON.stringify(plan.stops||[]));save();
 if(plan.activeRoute){activeRoute=JSON.parse(JSON.stringify(plan.activeRoute));localStorage.setItem(ACTIVE_ROUTE_KEY,JSON.stringify(activeRoute));routeSelectedId=activeRoute.stops?.find(s=>s.status==="pending")?.id||null;}
 else{activeRoute=null;localStorage.removeItem(ACTIVE_ROUTE_KEY);}
 routeRenderSavedPlans();alert("Plano restaurado: "+(plan.name||"Rota")+". Toque em Preparar e iniciar rota para continuar.");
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
  const groups=groupStops(), packages=stops.length, repeatedPackages=packages-groups.length;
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
    del.onclick=()=>{const members=new Set(g.items);stops=stops.filter(s=>!members.has(s));if(editingItems&&editingItems.some(item=>members.has(item)))cancelEditing();save();};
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
  }catch(err){showImportStatus("bad","Falha ao importar planilhas",err.message||"Não foi possível ler os arquivos.");}
  finally{btn.disabled=false;btn.textContent="Importar e agrupar pacotes";}
};
function startEditingGroup(group){
  editingItems=[...group.items];
  const first=group.items[0];
  $("stopNumber").value=first.stop||"";
  $("stopNumber").disabled=true;
  $("address").value=group.address||first.address||"";
  $("neighborhood").value=group.neighborhood||first.neighborhood||"";
  $("observation").value=[...new Set(group.items.map(item=>String(item.observation||"").trim()).filter(Boolean))].join(" / ");
  selectedAddressCandidate=null;
  $("formTitle").textContent=group.items.length>1?"Editar endereço (todos os pacotes agrupados)":"Editar endereço";
  $("validateButton").textContent="Salvar alterações";
  $("cancelEditButton").classList.remove("hidden");
  $("validationBox").classList.add("hidden");
  $("stopForm").scrollIntoView({behavior:"smooth",block:"start"});
}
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
$("clearButton").onclick=()=>{if(!stops.length)return;if(confirm("Apagar todos os pacotes desta rota?")){stops=[];save();}};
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
$("voiceGoogleMapsSearch").onclick=()=>startVoice("googleMapsAddressSearch","voiceGoogleMapsSearch","endereço para pesquisa Google Maps");
$("voiceStopNumber").onclick=()=>startVoice("stopNumber","voiceStopNumber","número da parada");
$("voiceNeighborhood").onclick=()=>startVoice("neighborhood","voiceNeighborhood","bairro");
$("exportButton").onclick=async()=>{
  const btn=$("exportButton");btn.disabled=true;btn.textContent="Gerando Excel...";
  try{
    if(!window.ExcelJS)throw new Error("A biblioteca Excel não carregou. Conecte-se à internet e atualize a página.");
    const workbook=new ExcelJS.Workbook();const sheet=workbook.addWorksheet("Sheet1");
    sheet.addRow(HEADERS);sheet.getRow(1).font={bold:true};sheet.views=[{state:"frozen",ySplit:1}];
    const groupedRows=exportGroupedRows(groupStops());
    groupedRows.forEach(values=>sheet.addRow(values));
    sheet.autoFilter={from:"A1",to:`J${Math.max(1,stops.length+1)}`};
    const out=await workbook.xlsx.writeBuffer();const blob=new Blob([out],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
    const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=`Shopee_Rota_Anapolis_${new Date().toISOString().slice(0,10)}.xlsx`;document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);
    btn.textContent="Planilha exportada";setTimeout(()=>btn.textContent="Exportar planilha Excel Shopee",1800);
  }catch(err){showValidation("bad","Erro ao exportar",err.message);btn.textContent="Exportar planilha Excel Shopee";}
  finally{btn.disabled=stops.length===0;}
};
function csvEscape(value){const s=String(value??"");return `"${s.replace(/"/g,'""')}"`;}
$("csvButton").onclick=()=>{
  const groups=groupStops();
  const rows=[HEADERS,...exportGroupedRows(groups)];
  const output="\uFEFF"+rows.map(row=>row.map(csvEscape).join(",")).join("\r\n");
  const blob=new Blob([output],{type:"text/csv;charset=utf-8"});const url=URL.createObjectURL(blob);const a=document.createElement("a");
  a.href=url;a.download=`Shopee_Rota_Circuit_${new Date().toISOString().slice(0,10)}.csv`;document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);
};
window.addEventListener("online",()=>$("connectionStatus").textContent="Conectado");
window.addEventListener("offline",()=>$("connectionStatus").textContent="Sem internet");
/* Roteirizador interno: execução, status e progresso persistidos neste aparelho. */
const ACTIVE_ROUTE_KEY="shopeeRouteActivePlan";const ROUTE_HISTORY_KEY="shopeeRouteHistory";
let activeRoute=null,routeMap=null,routeLine=null,routePastLine=null,routeStopsLayer=null,routeUserMarker=null,routeWatchId=null,routeCurrentPosition=null,routeSelectedId=null,routeNavigating=false,routeLastInstruction=-1,routeNavLeg=null,routeFollowMap=true,routeBackState=null,routeLastSpokenText='',routeLastRerouteAt=0,routeInstructionRerouting=false,routeHeading=0,routeLastGpsPoint=null,routeLastGpsAt=0;
let routeParcelLayer=null,routeParcelTimer=null,routeParcelController=null,routeParcelEnabled=true,routeParcelLastBounds="";
let routeAddressLabelsVisible=localStorage.getItem('shopeeRouteAddressLabels')!=='false',routeAddressLabelsControl=null,routeAddressBold=localStorage.getItem('shopeeRouteAddressBold')!=='false',routeMapDark=localStorage.getItem('shopeeRouteMapDark')==='true',routeMapTileLayer=null;
try{activeRoute=JSON.parse(localStorage.getItem(ACTIVE_ROUTE_KEY)||"null");if(activeRoute?.finishedAt)activeRoute=null;routeSelectedId=activeRoute?.stops?.find(s=>s.status==="pending")?.id||null;}catch(error){activeRoute=null;}
function routeSave(){if(activeRoute)localStorage.setItem(ACTIVE_ROUTE_KEY,JSON.stringify(activeRoute));}
function routeDistance(a,b){return distanceMeters(a,b);}
function routeCoord(item){
 const c=coordinates(item);if(c)return c;
 const lat=Number(item.lat),lng=Number(item.lng);
 return Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180&&(lat!==0||lng!==0)?{lat,lng}:null;
}
function routeGroupId(group,index){return "r"+index+"-"+normalizeAddress(group.address).replace(/[^a-z0-9]/g,"").slice(0,18);}
function routeCurrentStop(){return activeRoute?.stops.find(s=>s.id===routeSelectedId&&s.status==="pending")||activeRoute?.stops.find(s=>s.status==="pending")||null;}
function routeSelectStop(stop){if(!stop||stop.status!=="pending")return;routeSelectedId=stop.id;routeRender();routeFocusStop(stop);const navigating=routeNavigating;if(navigating){routeFollowMap=true;routeLastRerouteAt=Date.now();$("routeInstruction").textContent="Calculando caminho até "+stop.address;}routeFetchNavigationLeg(stop).then(()=>{if(navigating)routeUpdateGuidance();}).catch(error=>{if(navigating)alert(error.message||String(error));});}
function routePending(){return activeRoute?.stops.filter(s=>s.status==="pending")||[];}
function routeStats(){
 const all=activeRoute?.stops||[],done=all.filter(s=>s.status==="delivered").length,pending=all.filter(s=>s.status==="pending").length,packages=all.reduce((n,s)=>n+s.packages,0);
 $("routeDoneCount").textContent=done;$("routePendingCount").textContent=pending;$("routePackageCount").textContent=packages;
 $("routeSummary").textContent=all.length+" paradas • "+packages+" pacotes";
}
function routeRender(){
 if(!activeRoute)return;
 routeStats();
 const current=routeCurrentStop(),pending=routePending(),pos=current?activeRoute.stops.findIndex(s=>s.id===current.id)+1:0;
 $("routeStopPosition").textContent=current?("Parada "+(current.stopNumber||pos)+" • Ordem "+pos+" de "+activeRoute.stops.length):"Concluída";
 $("routeNextAddress").textContent=current?current.address:"Todas as paradas foram processadas";
 $("routeNextDetails").textContent=current?[current.neighborhood,current.observation,current.packages+" pacote(s)"].filter(Boolean).join(" • "):"Você concluiu ou resolveu todas as paradas.";
 $("routeDelivered").disabled=!current;$("routeFailed").disabled=!current;$("routeNext").disabled=!current;
 $("routeDistance").textContent=current&&routeCurrentPosition?("Aproximadamente "+Math.round(routeDistance(routeCurrentPosition,{lat:current.lat,lng:current.lng}))+" m da sua localização"):("GPS "+(routeCurrentPosition?"ativo":"aguardando"));
 const list=$("routeStopsList");list.replaceChildren();
 activeRoute.stops.forEach((stop,index)=>{
  const card=document.createElement("article");card.className="route-stop-row "+(stop.id===current?.id?"selected ":"")+(stop.status!=="pending"?"completed":"");
  const badge=document.createElement("span");badge.className="route-stop-number";badge.textContent=stop.stopNumber||String(index+1);badge.title="Parada original";
  const info=document.createElement("div");info.className="route-stop-info";
  const name=document.createElement("strong");name.textContent=stop.address;
  const details=document.createElement("p");details.textContent=[stop.neighborhood,stop.packages+" pacote(s)",stop.status==="delivered"?"Entregue":stop.status==="failed"?"Não entregue":"Pendente"].filter(Boolean).join(" • ");
  info.append(name,details);
  if(stop.observation){const note=document.createElement("p");note.textContent="Obs.: "+stop.observation;info.append(note);}
  const actions=document.createElement("div");actions.className="route-row-actions";
  const select=document.createElement("button");select.type="button";select.className="edit";select.textContent="Ir até";select.onclick=()=>routeSelectStop(stop);
  const edit=document.createElement("button");edit.type="button";edit.className="edit";edit.textContent="Editar";edit.onclick=()=>routeEditStop(stop);
  const adjust=document.createElement("button");adjust.type="button";adjust.className="edit";adjust.textContent="Ajustar no mapa";adjust.onclick=()=>routeBeginStopMapAdjustment(stop);
  const up=document.createElement("button");up.type="button";up.className="edit";up.textContent="↑";up.disabled=index===0;up.onclick=()=>routeMoveStop(index,-1);
  const down=document.createElement("button");down.type="button";down.className="edit";down.textContent="↓";down.disabled=index===activeRoute.stops.length-1;down.onclick=()=>routeMoveStop(index,1);
  if(stop.status==="delivered"||stop.status==="failed"){const undo=document.createElement("button");undo.type="button";undo.className="edit";undo.textContent=stop.status==="delivered"?"Desfazer entrega":"Desfazer não entrega";undo.onclick=()=>stop.status==="delivered"?routeUndoDelivered(stop):routeUndoFailed(stop);actions.append(undo);}actions.append(select,edit,adjust,up,down);card.append(badge,info,actions);list.append(card);
 });
 $("routeConnection").textContent=navigator.onLine?"Online":"Offline — dados salvos";
}
async function routeGetPosition(){
 if(!navigator.geolocation)throw new Error("Este aparelho não disponibiliza GPS pelo navegador.");
 return new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(p=>resolve({lat:p.coords.latitude,lng:p.coords.longitude}),e=>reject(new Error(e.code===1?"Permita o acesso à localização para iniciar a rota.":"Não consegui obter sua localização GPS. Ative a localização e tente novamente.")),{enableHighAccuracy:true,timeout:15000,maximumAge:10000}));
}
async function routeGeocode(address,neighborhood){
 const key=geoapifyKey();if(!key)throw new Error("Salve a chave Geoapify para localizar os endereços sem coordenadas.");
 const params=new URLSearchParams({text:[address,neighborhood,"Anápolis","Goiás","Brasil"].filter(Boolean).join(", "),format:"json",lang:"pt",limit:"1",filter:"countrycode:br",apiKey:key});
 const response=await fetch("https://api.geoapify.com/v1/geocode/search?"+params.toString());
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
async function routeFetchRoadLine(){return false;}
async function routePrepare(){
 const button=$("openRoutePlanner");button.disabled=true;button.textContent="Preparando endereços...";
 try{
  if(activeRoute&&!activeRoute.finishedAt){
   history.pushState({shopeeRoute:"screen"},"","#route-screen");routeBackState="screen";$("routeTitle").textContent="Retomar rota";$("routeScreen").classList.remove("hidden");document.querySelector("main").classList.add("hidden");
   try{await routeInitMap();}catch(mapError){console.warn("Mapa indisponível; mantendo execução pela lista.",mapError);}
   try{routeCurrentPosition=await routeGetPosition();const next=routeCurrentStop();if(next)await routeFetchNavigationLeg(next);}catch(error){console.warn("Não foi possível traçar o caminho até a próxima parada:",error);}
   routeStartGPS();routeRender();return;
  }
  const groups=groupStops();if(!groups.length)throw new Error("Cadastre ou importe os pacotes antes de montar uma rota.");
  if(!navigator.onLine)throw new Error("Para preparar a rota, conecte-se à internet. Depois de criada, a execução e os registros funcionam offline.");
  const start=await routeGetPosition(),routeStops=[];
  for(let i=0;i<groups.length;i++){
   const group=groups[i],first=group.items[0],c=coordinates(first)||coordinates(group);
   const coord=c||await routeGeocode(group.address,group.neighborhood);
   routeStops.push({id:routeGroupId(group,i),stopNumber:(group.stopNumbers||[]).join(", "),address:group.address||first.address,neighborhood:group.neighborhood||first.neighborhood||"",observation:[...new Set(group.items.map(x=>String(x.observation||"").trim()).filter(Boolean))].join(" / "),packages:group.items.length,lat:coord.lat,lng:coord.lng,status:"pending",sourceIndexes:group._sourceIndexes||[]});
   button.textContent="Localizando paradas "+(i+1)+"/"+groups.length+"...";
  }
  activeRoute={createdAt:new Date().toISOString(),start,stops:routeOptimizeNearest(routeStops,start),geometry:[],currentIndex:0};
  routeSelectedId=activeRoute.stops[0]?.id||null;routeSave();
  history.pushState({shopeeRoute:"screen"},"","#route-screen");routeBackState="screen";$("routeTitle").textContent="Rota em andamento";$("routeScreen").classList.remove("hidden");document.querySelector("main").classList.add("hidden");
  try{await routeInitMap();}catch(mapError){console.warn("Mapa indisponível; rota seguirá pela lista e GPS.",mapError);}
  routeCurrentPosition=start;try{if(routeCurrentStop())await routeFetchNavigationLeg(routeCurrentStop());}catch(error){console.warn("Não foi possível traçar o caminho até a próxima parada:",error);}
  routeStartGPS();routeRender();
 }catch(error){showValidation("bad","Não foi possível preparar a rota",error.message||String(error));}
 finally{button.disabled=stops.length===0;button.textContent="Preparar e iniciar rota";}
}
function routeParcelLabel(tags){
 const parts=[];
 if(tags["addr:housenumber"])parts.push(tags["addr:housenumber"]);
 if(tags["addr:lot"])parts.push("Lote "+tags["addr:lot"]);
 if(tags["addr:block"])parts.push("Quadra "+tags["addr:block"]);
 if(tags["addr:unit"])parts.push("Unid. "+tags["addr:unit"]);
 if(tags["addr:flats"])parts.push(tags["addr:flats"]);
 return parts.join(" • ");
}
async function routeLoadParcelLabels(){
 if(!routeMap||!routeParcelLayer||!routeParcelEnabled||routeMap.getZoom()<17)return;
 const b=routeMap.getBounds(),bounds=[b.getSouth(),b.getWest(),b.getNorth(),b.getEast()];
 const boundsKey=bounds.map(v=>v.toFixed(4)).join(",");
 if(boundsKey===routeParcelLastBounds)return;
 routeParcelLastBounds=boundsKey;
 if(routeParcelController)routeParcelController.abort();
 const controller=new AbortController();routeParcelController=controller;
 const query='[out:json][timeout:15];(nwr["addr:housenumber"]('+bounds.join(",")+');nwr["addr:lot"]('+bounds.join(",")+');nwr["addr:block"]('+bounds.join(",")+'););out center tags;';
 try{
  const response=await fetch("https://overpass-api.de/api/interpreter",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded;charset=UTF-8"},body:"data="+encodeURIComponent(query),signal:controller.signal});
  if(!response.ok)throw new Error("Consulta cartográfica indisponível");
  const data=await response.json();if(controller!==routeParcelController||!routeParcelEnabled)return;
  routeParcelLayer.clearLayers();const L=window.L;
  (data.elements||[]).forEach(el=>{
   const label=routeParcelLabel(el.tags||{});if(!label)return;
   const lat=el.lat??el.center?.lat,lng=el.lon??el.center?.lon;
   if(!Number.isFinite(lat)||!Number.isFinite(lng))return;
   const icon=L.divIcon({className:"route-parcel-label-wrap",html:'<span class="route-parcel-label"></span>',iconSize:null});
   const marker=L.marker([lat,lng],{icon,interactive:false,keyboard:false});
   marker.on("add",()=>{const node=marker.getElement()?.querySelector(".route-parcel-label");if(node)node.textContent=label;});
   marker.addTo(routeParcelLayer);
  });
 }catch(error){if(error.name!=="AbortError")console.warn("Números de imóveis OSM:",error);}
}
function routeScheduleParcelLabels(){
 if(!routeMap||!routeParcelEnabled)return;
 clearTimeout(routeParcelTimer);routeParcelTimer=setTimeout(()=>routeLoadParcelLabels(),650);
}
async function routeInitMap(){
 const L=await loadLeaflet();if(!routeMap){
  routeMap=L.map("routeMapCanvas",{zoomControl:true,scrollWheelZoom:true,rotate:!!L.Map.prototype.setBearing,bearing:0,rotateControl:false}).setView([activeRoute.start.lat,activeRoute.start.lng],13);
  routeMapTileLayer=L.tileLayer(routeMapDark?"https://basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png":"https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{attribution:routeMapDark?"© OpenStreetMap © CARTO":"© OpenStreetMap contributors",maxZoom:19,subdomains:"abcd"}).addTo(routeMap);
  routeMap.getContainer().classList.toggle("route-map-dark",routeMapDark);
  routePastLine=L.polyline([],{color:"#8b98a8",weight:6,opacity:.38,lineCap:"round",lineJoin:"round"}).addTo(routeMap);
  routeLine=L.geoJSON(null,{style:{color:"#1688ff",weight:7,opacity:.96,lineCap:"round",lineJoin:"round"}}).addTo(routeMap);
  routeStopsLayer=L.layerGroup().addTo(routeMap);
  routeParcelLayer=L.layerGroup().addTo(routeMap);
  routeUserMarker=L.marker([activeRoute.start.lat,activeRoute.start.lng],{icon:L.divIcon({className:"route-user-arrow-wrap",html:'<span class="route-user-arrow"></span>',iconSize:[34,34],iconAnchor:[17,17]}) ,zIndexOffset:1000}).addTo(routeMap).bindPopup("Sua localização");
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
  addRouteMapToggle(()=>routeParcelEnabled?"Números imóveis: ligados":"Números imóveis: desligados",()=>{routeParcelEnabled=!routeParcelEnabled;routeParcelLastBounds="";if(routeParcelLayer)routeParcelLayer.clearLayers();if(routeParcelEnabled)routeScheduleParcelLabels();});
  addRouteMapToggle(()=>routeMapDark?"Mapa: escuro":"Mapa: claro",()=>{
   routeMapDark=!routeMapDark;localStorage.setItem("shopeeRouteMapDark",String(routeMapDark));
   if(routeMapTileLayer)routeMap.removeLayer(routeMapTileLayer);
   routeMapTileLayer=L.tileLayer(routeMapDark?"https://basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png":"https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{attribution:routeMapDark?"© OpenStreetMap © CARTO":"© OpenStreetMap contributors",maxZoom:19,subdomains:"abcd"}).addTo(routeMap);
   routeMap.getContainer().classList.toggle("route-map-dark",routeMapDark);
   routeDraw();
  });
 }
 routeMap.on("moveend zoomend",()=>{routeParcelLastBounds="";routeScheduleParcelLabels();});
 routeDraw();setTimeout(()=>{routeMap.invalidateSize();routeScheduleParcelLabels();},150);
}
function routeDrawProgress(){
 if(!routeMap||!activeRoute||!routeLine)return;
 routeLine.clearLayers();if(routePastLine)routePastLine.setLatLngs([]);
 if(activeRoute.currentLegGeometry){
  const g=activeRoute.currentLegGeometry.geometry,raw=g?.coordinates||[],lines=g?.type==="MultiLineString"?raw:[raw],coords=lines.flat();
  if(coords.length>2&&routeCurrentPosition){let nearest=0,best=Infinity;coords.forEach((p,i)=>{const d=routeDistance(routeCurrentPosition,{lat:Number(p[1]),lng:Number(p[0])});if(d<best){best=d;nearest=i;}});const toLatLng=arr=>arr.map(p=>[Number(p[1]),Number(p[0])]);routePastLine?.setLatLngs(toLatLng(coords.slice(0,nearest+1)));routeLine.addData({type:"Feature",properties:{},geometry:{type:"LineString",coordinates:coords.slice(nearest)}});}else routeLine.addData(routeNavLeg||activeRoute.currentLegGeometry);
 }else if(activeRoute.geometry?.length)activeRoute.geometry.forEach(f=>routeLine.addData(f));
 else{const next=routeCurrentStop(),from=routeCurrentPosition||activeRoute.start;if(next&&from)routeLine.addData({type:"Feature",properties:{},geometry:{type:"LineString",coordinates:[[from.lng,from.lat],[next.lng,next.lat]]}});}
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
  try{const source=geoapifyKey()?"geoapify":googleMapsKey()?"google":null;if(!source)throw new Error("Configure Geoapify ou Google Maps para consultar o endereço.");const result=source==="geoapify"?await geoapifyReverse(pendingPoint):await reverseGeocodeMapPoint(pendingPoint);if(id!==request)return;pendingAddress=result;preview.textContent="Novo endereço: "+([result.address,result.neighborhood,result.city].filter(Boolean).join(" • ")||"Endereço não identificado");save.disabled=false;marker.openPopup();}
  catch(error){if(id===request)preview.textContent="Não foi possível consultar: "+(error.message||error);}
 });
 save.onclick=async()=>{
  if(!pendingPoint||!pendingAddress)return;save.disabled=true;save.textContent="Salvando...";
  stop.lat=pendingPoint.lat;stop.lng=pendingPoint.lng;if(pendingAddress.address)stop.address=pendingAddress.address;if(pendingAddress.neighborhood)stop.neighborhood=pendingAddress.neighborhood;
  activeRoute.geometry=[];activeRoute.currentLeg=null;activeRoute.currentLegFor=null;activeRoute.currentLegGeometry=null;activeRoute.instructions=[];
  marker.dragging.disable();routeSave();routeMap.closePopup();routeRender();routeDraw();await routeReoptimize();
 };
 cancel.onclick=()=>{request++;marker.dragging.disable();marker.setLatLng([original.lat,original.lng]);routeMap.closePopup();routeDraw();};
}
function routeDraw(){
 if(!routeMap||!activeRoute)return;
 routeDrawProgress();
 if(routeStopsLayer)routeStopsLayer.clearLayers();
 const bounds=[];
 activeRoute.stops.forEach((s,i)=>{
  const displayStop=s.stopNumber||String(i+1);const markerStateClass=(s.status==="delivered"?" delivered":s.status==="failed"?" failed":"")+(s.id===routeSelectedId?" selected":"");const markerContent=s.status==="failed"?'<span class="route-failed-x" aria-label="Não entregue">×</span>':displayStop;const numberIcon=window.L.divIcon({className:"route-number-marker-wrap",html:'<span class="route-number-marker'+markerStateClass+'">'+markerContent+'</span>',iconSize:[34,34],iconAnchor:[17,17]});
  const popup=document.createElement("div");popup.className="route-marker-popup";const title=document.createElement("strong");title.textContent="Parada "+displayStop+" • Ordem "+(i+1)+" — "+s.address;const meta=document.createElement("p");meta.textContent=s.packages+" pacote(s) • "+(s.status==="pending"?"Pendente":s.status==="delivered"?"Entregue":"Não entregue");const actions=document.createElement("div");actions.className="route-marker-actions";const go=document.createElement("button");go.type="button";go.textContent="Ir até";go.onclick=()=>{routeSelectStop(s);routeMap.closePopup();};const edit=document.createElement("button");edit.type="button";edit.textContent="Editar parada";edit.onclick=()=>{routeMap.closePopup();routeEditStop(s);};const move=document.createElement("button");move.type="button";move.textContent="Mover localização";move.onclick=()=>routeStartInlineStopMove(s,marker,displayStop);actions.append(go,edit,move);if(s.status==="delivered"||s.status==="failed"){const undo=document.createElement("button");undo.type="button";undo.textContent=s.status==="delivered"?"Desfazer entrega":"Desfazer não entrega";undo.onclick=()=>{routeMap.closePopup();if(s.status==="delivered")routeUndoDelivered(s);else routeUndoFailed(s);};actions.append(undo);}popup.append(title,meta,actions);const marker=window.L.marker([s.lat,s.lng],{icon:numberIcon,draggable:true}).addTo(routeStopsLayer||routeMap).bindPopup(popup);marker.dragging.disable();marker.__routeStopId=s.id;
  if(routeAddressLabelsVisible){
   const addressLabel=document.createElement("span");addressLabel.className="route-address-label";addressLabel.textContent=routeMarkerAddressLabel(s);
   if(addressLabel.textContent)marker.bindTooltip(addressLabel,{permanent:true,direction:"right",offset:[18,0],opacity:1,className:"route-address-tooltip"+(routeAddressBold?" route-address-bold":"")+(routeMapDark?" route-address-dark":""),pane:"tooltipPane"});
  }
  bounds.push([s.lat,s.lng]);
 });
 if(routeCurrentPosition)bounds.push([routeCurrentPosition.lat,routeCurrentPosition.lng]);
 if(bounds.length&&!routeNavigating&&!document.getElementById("routeScreen")?.classList.contains("navigation-fullscreen"))routeMap.fitBounds(bounds,{padding:[30,30],maxZoom:16});
}
function routeFocusStop(stop){
 if(routeMap){routeMap.setView([stop.lat,stop.lng],17,{animate:true});}
}
function routeBeginStopMapAdjustment(stop){
 if(!routeMap||!routeStopsLayer){alert("O mapa ainda não está pronto. Aguarde carregar e tente novamente.");return;}
 let targetMarker=null;routeStopsLayer.eachLayer(marker=>{if(marker.__routeStopId===stop.id)targetMarker=marker;});
 if(!targetMarker){routeDraw();routeStopsLayer.eachLayer(marker=>{if(marker.__routeStopId===stop.id)targetMarker=marker;});}
 if(!targetMarker){alert("Não encontrei o marcador desta parada no mapa.");return;}
 routeFocusStop(stop);routeStartInlineStopMove(stop,targetMarker,stop.stopNumber||String(activeRoute.stops.indexOf(stop)+1));
}
function routeStartGPS(){
 if(routeMap&&!routeMap.__manualPanBound){routeMap.on("dragstart",()=>{routeFollowMap=false;});routeMap.__manualPanBound=true;}
 if(!navigator.geolocation||routeWatchId!==null)return;
 routeWatchId=navigator.geolocation.watchPosition(p=>{
  const nextPosition={lat:p.coords.latitude,lng:p.coords.longitude};const gpsNow=Date.now(),gpsElapsed=routeLastGpsAt?Math.max(.2,(gpsNow-routeLastGpsAt)/1000):0,gpsMovement=routeLastGpsPoint?routeDistance(routeLastGpsPoint,nextPosition):0,gpsSpeed=Number(p.coords.speed)||0,estimatedSpeed=gpsElapsed>0?gpsMovement/gpsElapsed:0,effectiveSpeed=Math.max(gpsSpeed,estimatedSpeed);const hasGpsHeading=Number.isFinite(p.coords.heading)&&p.coords.heading!==null&&gpsSpeed>0.8;let nextHeading=hasGpsHeading?p.coords.heading:routeHeading;if(routeLastGpsPoint&&effectiveSpeed>1.0&&gpsMovement>3){const toRad=v=>v*Math.PI/180,toDeg=v=>v*180/Math.PI;const lat1=toRad(routeLastGpsPoint.lat),lat2=toRad(nextPosition.lat),dLng=toRad(nextPosition.lng-routeLastGpsPoint.lng);const course=(toDeg(Math.atan2(Math.sin(dLng)*Math.cos(lat2),Math.cos(lat1)*Math.sin(lat2)-Math.sin(lat1)*Math.cos(lat2)*Math.cos(dLng)))+360)%360;if(!hasGpsHeading)nextHeading=course;else{const delta=((course-nextHeading+540)%360)-180;if(Math.abs(delta)>35)nextHeading=course;}}if(effectiveSpeed>1.0&&Number.isFinite(nextHeading)){const delta=((nextHeading-routeHeading+540)%360)-180;routeHeading=(routeHeading+delta*0.38+360)%360;}routeLastGpsPoint=nextPosition;routeLastGpsAt=gpsNow;routeCurrentPosition=nextPosition;
  if(routeMap&&routeNavigating&&routeFollowMap&&typeof routeMap.setBearing==="function"&&effectiveSpeed>1.0)routeMap.setBearing(-routeHeading);
  if(routeUserMarker){routeUserMarker.setLatLng([routeCurrentPosition.lat,routeCurrentPosition.lng]);routeUserMarker.setIcon(window.L.divIcon({className:"route-user-arrow-wrap",html:'<span class="route-user-arrow" style="transform:rotate('+(routeMap&&typeof routeMap.setBearing==="function"&&routeNavigating&&routeFollowMap?0:routeHeading)+'deg)"></span>',iconSize:[34,34],iconAnchor:[17,17]}));}
  if(routeNavigating&&routeFollowMap&&routeMap){const center=routeMap.getCenter();if(routeMap.distance(center,[routeCurrentPosition.lat,routeCurrentPosition.lng])>12)routeMap.panTo([routeCurrentPosition.lat,routeCurrentPosition.lng],{animate:true,duration:.35});}
  if(routeNavigating){routeUpdateGuidance();routeDrawProgress();}
  routeRender();
 },e=>{$("routeDistance").textContent="GPS indisponível; confira a permissão de localização.";},{enableHighAccuracy:true,maximumAge:1500,timeout:15000});
}
function routeStopGPS(){if(routeWatchId!==null){navigator.geolocation.clearWatch(routeWatchId);routeWatchId=null;}}
function routeEnterFullscreen(){const screen=$("routeScreen");if(!screen||screen.classList.contains("hidden"))return;if(!screen.classList.contains("navigation-fullscreen")){history.pushState({shopeeRoute:"fullscreen"},"","#route-navigation");routeBackState="fullscreen";}screen.classList.add("navigation-fullscreen");screen.classList.remove("show-stop-list");const toggle=$("routeFullscreenToggle");if(toggle){toggle.textContent="↙ Sair da tela cheia";toggle.setAttribute("aria-label","Sair da tela cheia");}const reopen=$("routeReopenMap");if(reopen)reopen.hidden=true;[180,420,850].forEach(delay=>setTimeout(()=>{if(!screen.classList.contains("navigation-fullscreen"))return;if(routeMap){routeMap.invalidateSize({pan:false});const p=routeCurrentPosition;if(p&&routeFollowMap)routeMap.setView([p.lat,p.lng],17,{animate:false});}},delay));}
function routeExitFullscreen(){const screen=$("routeScreen");if(!screen)return;screen.classList.remove("navigation-fullscreen","show-stop-list");const toggle=$("routeFullscreenToggle");if(toggle){toggle.textContent="⛶ Tela cheia";toggle.setAttribute("aria-label","Voltar para tela cheia");}const reopen=$("routeReopenMap");if(reopen)reopen.hidden=false;if(routeMap)[180,420].forEach(delay=>setTimeout(()=>routeMap?.invalidateSize({pan:false}),delay));}
function routeSaveCurrentPlan(){
 if(!stops.length&&!activeRoute?.stops?.length){alert("Não há entregas para salvar.");return;}
 const suggested=new Date().toLocaleDateString("pt-BR");
 const name=prompt("Nome do plano (ou informe uma identificação):","Plano "+suggested);if(name===null)return;
 const plans=routeSavedPlans(),snapshot=JSON.parse(JSON.stringify(stops));
 const routeSnapshot=activeRoute?JSON.parse(JSON.stringify(activeRoute)):null;
 const totalDeliveries=snapshot.reduce((sum,item)=>sum+(Array.isArray(item.values)?1:1),0);
 const plan={id:"plan-"+Date.now()+"-"+Math.random().toString(36).slice(2,7),name:name.trim()||"Plano "+suggested,date:new Date().toLocaleDateString("sv-SE"),savedAt:new Date().toISOString(),stops:snapshot,activeRoute:routeSnapshot,totalDeliveries:routeSnapshot?.stops?.reduce((n,s)=>n+(Number(s.packages)||1),0)||totalDeliveries};
 plans.unshift(plan);localStorage.setItem(SAVED_ROUTES_KEY,JSON.stringify(plans));routeRenderSavedPlans();alert("Rota salva. Ela ficará disponível por 30 dias e será sincronizada quando houver internet.");
}
function routeRestoreSavedPlan(id){
 const plan=routeSavedPlans().find(item=>item.id===id);if(!plan)return;
 stops=JSON.parse(JSON.stringify(plan.stops||[]));save();
 if(plan.activeRoute){activeRoute=JSON.parse(JSON.stringify(plan.activeRoute));localStorage.setItem(ACTIVE_ROUTE_KEY,JSON.stringify(activeRoute));routeSelectedId=activeRoute.stops?.find(s=>s.status==="pending")?.id||null;}
 else{activeRoute=null;localStorage.removeItem(ACTIVE_ROUTE_KEY);}
 routeRenderSavedPlans();alert("Plano restaurado: "+(plan.name||"Rota")+". Toque em Preparar e iniciar rota para continuar.");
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
  const groups=groupStops(), packages=stops.length, repeatedPackages=packages-groups.length;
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
    del.onclick=()=>{const members=new Set(g.items);stops=stops.filter(s=>!members.has(s));if(editingItems&&editingItems.some(item=>members.has(item)))cancelEditing();save();};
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
  }catch(err){showImportStatus("bad","Falha ao importar planilhas",err.message||"Não foi possível ler os arquivos.");}
  finally{btn.disabled=false;btn.textContent="Importar e agrupar pacotes";}
};
function startEditingGroup(group){
  editingItems=[...group.items];
  const first=group.items[0];
  $("stopNumber").value=first.stop||"";
  $("stopNumber").disabled=true;
  $("address").value=group.address||first.address||"";
  $("neighborhood").value=group.neighborhood||first.neighborhood||"";
  $("observation").value=[...new Set(group.items.map(item=>String(item.observation||"").trim()).filter(Boolean))].join(" / ");
  selectedAddressCandidate=null;
  $("formTitle").textContent=group.items.length>1?"Editar endereço (todos os pacotes agrupados)":"Editar endereço";
  $("validateButton").textContent="Salvar alterações";
  $("cancelEditButton").classList.remove("hidden");
  $("validationBox").classList.add("hidden");
  $("stopForm").scrollIntoView({behavior:"smooth",block:"start"});
}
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
$("clearButton").onclick=()=>{if(!stops.length)return;if(confirm("Apagar todos os pacotes desta rota?")){stops=[];save();}};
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
$("voiceGoogleMapsSearch").onclick=()=>startVoice("googleMapsAddressSearch","voiceGoogleMapsSearch","endereço para pesquisa Google Maps");
$("voiceStopNumber").onclick=()=>startVoice("stopNumber","voiceStopNumber","número da parada");
$("voiceNeighborhood").onclick=()=>startVoice("neighborhood","voiceNeighborhood","bairro");
$("exportButton").onclick=async()=>{
  const btn=$("exportButton");btn.disabled=true;btn.textContent="Gerando Excel...";
  try{
    if(!window.ExcelJS)throw new Error("A biblioteca Excel não carregou. Conecte-se à internet e atualize a página.");
    const workbook=new ExcelJS.Workbook();const sheet=workbook.addWorksheet("Sheet1");
    sheet.addRow(HEADERS);sheet.getRow(1).font={bold:true};sheet.views=[{state:"frozen",ySplit:1}];
    const groupedRows=exportGroupedRows(groupStops());
    groupedRows.forEach(values=>sheet.addRow(values));
    sheet.autoFilter={from:"A1",to:`J${Math.max(1,stops.length+1)}`};
    const out=await workbook.xlsx.writeBuffer();const blob=new Blob([out],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
    const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=`Shopee_Rota_Anapolis_${new Date().toISOString().slice(0,10)}.xlsx`;document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);
    btn.textContent="Planilha exportada";setTimeout(()=>btn.textContent="Exportar planilha Excel Shopee",1800);
  }catch(err){showValidation("bad","Erro ao exportar",err.message);btn.textContent="Exportar planilha Excel Shopee";}
  finally{btn.disabled=stops.length===0;}
};
function csvEscape(value){const s=String(value??"");return `"${s.replace(/"/g,'""')}"`;}
$("csvButton").onclick=()=>{
  const groups=groupStops();
  const rows=[HEADERS,...exportGroupedRows(groups)];
  const output="\uFEFF"+rows.map(row=>row.map(csvEscape).join(",")).join("\r\n");
  const blob=new Blob([output],{type:"text/csv;charset=utf-8"});const url=URL.createObjectURL(blob);const a=document.createElement("a");
  a.href=url;a.download=`Shopee_Rota_Circuit_${new Date().toISOString().slice(0,10)}.csv`;document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);
};
window.addEventListener("online",()=>$("connectionStatus").textContent="Conectado");
window.addEventListener("offline",()=>$("connectionStatus").textContent="Sem internet");
/* Roteirizador interno: execução, status e progresso persistidos neste aparelho. */
const ACTIVE_ROUTE_KEY="shopeeRouteActivePlan";const ROUTE_HISTORY_KEY="shopeeRouteHistory";
let activeRoute=null,routeMap=null,routeLine=null,routePastLine=null,routeStopsLayer=null,routeUserMarker=null,routeWatchId=null,routeCurrentPosition=null,routeSelectedId=null,routeNavigating=false,routeLastInstruction=-1,routeNavLeg=null,routeFollowMap=true,routeBackState=null,routeLastSpokenText='',routeLastRerouteAt=0,routeInstructionRerouting=false,routeHeading=0,routeLastGpsPoint=null,routeLastGpsAt=0;
let routeParcelLayer=null,routeParcelTimer=null,routeParcelController=null,routeParcelEnabled=true,routeParcelLastBounds="";
let routeAddressLabelsVisible=localStorage.getItem('shopeeRouteAddressLabels')!=='false',routeAddressLabelsControl=null,routeAddressBold=localStorage.getItem('shopeeRouteAddressBold')!=='false',routeMapDark=localStorage.getItem('shopeeRouteMapDark')==='true',routeMapTileLayer=null;
try{activeRoute=JSON.parse(localStorage.getItem(ACTIVE_ROUTE_KEY)||"null");if(activeRoute?.finishedAt)activeRoute=null;routeSelectedId=activeRoute?.stops?.find(s=>s.status==="pending")?.id||null;}catch(error){activeRoute=null;}
function routeSave(){if(activeRoute)localStorage.setItem(ACTIVE_ROUTE_KEY,JSON.stringify(activeRoute));}
function routeDistance(a,b){return distanceMeters(a,b);}
function routeCoord(item){
 const c=coordinates(item);if(c)return c;
 const lat=Number(item.lat),lng=Number(item.lng);
 return Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180&&(lat!==0||lng!==0)?{lat,lng}:null;
}
function routeGroupId(group,index){return "r"+index+"-"+normalizeAddress(group.address).replace(/[^a-z0-9]/g,"").slice(0,18);}
function routeCurrentStop(){return activeRoute?.stops.find(s=>s.id===routeSelectedId&&s.status==="pending")||activeRoute?.stops.find(s=>s.status==="pending")||null;}
function routeSelectStop(stop){if(!stop||stop.status!=="pending")return;routeSelectedId=stop.id;routeRender();routeFocusStop(stop);const navigating=routeNavigating;if(navigating){routeFollowMap=true;routeLastRerouteAt=Date.now();$("routeInstruction").textContent="Calculando caminho até "+stop.address;}routeFetchNavigationLeg(stop).then(()=>{if(navigating)routeUpdateGuidance();}).catch(error=>{if(navigating)alert(error.message||String(error));});}
function routePending(){return activeRoute?.stops.filter(s=>s.status==="pending")||[];}
function routeStats(){
 const all=activeRoute?.stops||[],done=all.filter(s=>s.status==="delivered").length,pending=all.filter(s=>s.status==="pending").length,packages=all.reduce((n,s)=>n+s.packages,0);
 $("routeDoneCount").textContent=done;$("routePendingCount").textContent=pending;$("routePackageCount").textContent=packages;
 $("routeSummary").textContent=all.length+" paradas • "+packages+" pacotes";
}
function routeRender(){
 if(!activeRoute)return;
 routeStats();
 const current=routeCurrentStop(),pending=routePending(),pos=current?activeRoute.stops.findIndex(s=>s.id===current.id)+1:0;
 $("routeStopPosition").textContent=current?("Parada "+(current.stopNumber||pos)+" • Ordem "+pos+" de "+activeRoute.stops.length):"Concluída";
 $("routeNextAddress").textContent=current?current.address:"Todas as paradas foram processadas";
 $("routeNextDetails").textContent=current?[current.neighborhood,current.observation,current.packages+" pacote(s)"].filter(Boolean).join(" • "):"Você concluiu ou resolveu todas as paradas.";
 $("routeDelivered").disabled=!current;$("routeFailed").disabled=!current;$("routeNext").disabled=!current;
 $("routeDistance").textContent=current&&routeCurrentPosition?("Aproximadamente "+Math.round(routeDistance(routeCurrentPosition,{lat:current.lat,lng:current.lng}))+" m da sua localização"):("GPS "+(routeCurrentPosition?"ativo":"aguardando"));
 const list=$("routeStopsList");list.replaceChildren();
 activeRoute.stops.forEach((stop,index)=>{
  const card=document.createElement("article");card.className="route-stop-row "+(stop.id===current?.id?"selected ":"")+(stop.status!=="pending"?"completed":"");
  const badge=document.createElement("span");badge.className="route-stop-number";badge.textContent=stop.stopNumber||String(index+1);badge.title="Parada original";
  const info=document.createElement("div");info.className="route-stop-info";
  const name=document.createElement("strong");name.textContent=stop.address;
  const details=document.createElement("p");details.textContent=[stop.neighborhood,stop.packages+" pacote(s)",stop.status==="delivered"?"Entregue":stop.status==="failed"?"Não entregue":"Pendente"].filter(Boolean).join(" • ");
  info.append(name,details);
  if(stop.observation){const note=document.createElement("p");note.textContent="Obs.: "+stop.observation;info.append(note);}
  const actions=document.createElement("div");actions.className="route-row-actions";
  const select=document.createElement("button");select.type="button";select.className="edit";select.textContent="Ir até";select.onclick=()=>routeSelectStop(stop);
  const edit=document.createElement("button");edit.type="button";edit.className="edit";edit.textContent="Editar";edit.onclick=()=>routeEditStop(stop);
  const adjust=document.createElement("button");adjust.type="button";adjust.className="edit";adjust.textContent="Ajustar no mapa";adjust.onclick=()=>routeBeginStopMapAdjustment(stop);
  const up=document.createElement("button");up.type="button";up.className="edit";up.textContent="↑";up.disabled=index===0;up.onclick=()=>routeMoveStop(index,-1);
  const down=document.createElement("button");down.type="button";down.className="edit";down.textContent="↓";down.disabled=index===activeRoute.stops.length-1;down.onclick=()=>routeMoveStop(index,1);
  if(stop.status==="delivered"||stop.status==="failed"){const undo=document.createElement("button");undo.type="button";undo.className="edit";undo.textContent=stop.status==="delivered"?"Desfazer entrega":"Desfazer não entrega";undo.onclick=()=>stop.status==="delivered"?routeUndoDelivered(stop):routeUndoFailed(stop);actions.append(undo);}actions.append(select,edit,adjust,up,down);card.append(badge,info,actions);list.append(card);
 });
 $("routeConnection").textContent=navigator.onLine?"Online":"Offline — dados salvos";
}
async function routeGetPosition(){
 if(!navigator.geolocation)throw new Error("Este aparelho não disponibiliza GPS pelo navegador.");
 return new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(p=>resolve({lat:p.coords.latitude,lng:p.coords.longitude}),e=>reject(new Error(e.code===1?"Permita o acesso à localização para iniciar a rota.":"Não consegui obter sua localização GPS. Ative a localização e tente novamente.")),{enableHighAccuracy:true,timeout:15000,maximumAge:10000}));
}
async function routeGeocode(address,neighborhood){
 const key=geoapifyKey();if(!key)throw new Error("Salve a chave Geoapify para localizar os endereços sem coordenadas.");
 const params=new URLSearchParams({text:[address,neighborhood,"Anápolis","Goiás","Brasil"].filter(Boolean).join(", "),format:"json",lang:"pt",limit:"1",filter:"countrycode:br",apiKey:key});
 const response=await fetch("https://api.geoapify.com/v1/geocode/search?"+params.toString());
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
async function routeFetchRoadLine(){return false;}
async function routePrepare(){
 const button=$("openRoutePlanner");button.disabled=true;button.textContent="Preparando endereços...";
 try{
  if(activeRoute&&!activeRoute.finishedAt){
   history.pushState({shopeeRoute:"screen"},"","#route-screen");routeBackState="screen";$("routeTitle").textContent="Retomar rota";$("routeScreen").classList.remove("hidden");document.querySelector("main").classList.add("hidden");
   try{await routeInitMap();}catch(mapError){console.warn("Mapa indisponível; mantendo execução pela lista.",mapError);}
   try{routeCurrentPosition=await routeGetPosition();const next=routeCurrentStop();if(next)await routeFetchNavigationLeg(next);}catch(error){console.warn("Não foi possível traçar o caminho até a próxima parada:",error);}
   routeStartGPS();routeRender();return;
  }
  const groups=groupStops();if(!groups.length)throw new Error("Cadastre ou importe os pacotes antes de montar uma rota.");
  if(!navigator.onLine)throw new Error("Para preparar a rota, conecte-se à internet. Depois de criada, a execução e os registros funcionam offline.");
  const start=await routeGetPosition(),routeStops=[];
  for(let i=0;i<groups.length;i++){
   const group=groups[i],first=group.items[0],c=coordinates(first)||coordinates(group);
   const coord=c||await routeGeocode(group.address,group.neighborhood);
   routeStops.push({id:routeGroupId(group,i),stopNumber:(group.stopNumbers||[]).join(", "),address:group.address||first.address,neighborhood:group.neighborhood||first.neighborhood||"",observation:[...new Set(group.items.map(x=>String(x.observation||"").trim()).filter(Boolean))].join(" / "),packages:group.items.length,lat:coord.lat,lng:coord.lng,status:"pending",sourceIndexes:group._sourceIndexes||[]});
   button.textContent="Localizando paradas "+(i+1)+"/"+groups.length+"...";
  }
  activeRoute={createdAt:new Date().toISOString(),start,stops:routeOptimizeNearest(routeStops,start),geometry:[],currentIndex:0};
  routeSelectedId=activeRoute.stops[0]?.id||null;routeSave();
  history.pushState({shopeeRoute:"screen"},"","#route-screen");routeBackState="screen";$("routeTitle").textContent="Rota em andamento";$("routeScreen").classList.remove("hidden");document.querySelector("main").classList.add("hidden");
  try{await routeInitMap();}catch(mapError){console.warn("Mapa indisponível; rota seguirá pela lista e GPS.",mapError);}
  routeCurrentPosition=start;try{if(routeCurrentStop())await routeFetchNavigationLeg(routeCurrentStop());}catch(error){console.warn("Não foi possível traçar o caminho até a próxima parada:",error);}
  routeStartGPS();routeRender();
 }catch(error){showValidation("bad","Não foi possível preparar a rota",error.message||String(error));}
 finally{button.disabled=stops.length===0;button.textContent="Preparar e iniciar rota";}
}
function routeParcelLabel(tags){
 const parts=[];
 if(tags["addr:housenumber"])parts.push(tags["addr:housenumber"]);
 if(tags["addr:lot"])parts.push("Lote "+tags["addr:lot"]);
 if(tags["addr:block"])parts.push("Quadra "+tags["addr:block"]);
 if(tags["addr:unit"])parts.push("Unid. "+tags["addr:unit"]);
 if(tags["addr:flats"])parts.push(tags["addr:flats"]);
 return parts.join(" • ");
}
async function routeLoadParcelLabels(){
 if(!routeMap||!routeParcelLayer||!routeParcelEnabled||routeMap.getZoom()<17)return;
 const b=routeMap.getBounds(),bounds=[b.getSouth(),b.getWest(),b.getNorth(),b.getEast()];
 const boundsKey=bounds.map(v=>v.toFixed(4)).join(",");
 if(boundsKey===routeParcelLastBounds)return;
 routeParcelLastBounds=boundsKey;
 if(routeParcelController)routeParcelController.abort();
 const controller=new AbortController();routeParcelController=controller;
 const query='[out:json][timeout:15];(nwr["addr:housenumber"]('+bounds.join(",")+');nwr["addr:lot"]('+bounds.join(",")+');nwr["addr:block"]('+bounds.join(",")+'););out center tags;';
 try{
  const response=await fetch("https://overpass-api.de/api/interpreter",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded;charset=UTF-8"},body:"data="+encodeURIComponent(query),signal:controller.signal});
  if(!response.ok)throw new Error("Consulta cartográfica indisponível");
  const data=await response.json();if(controller!==routeParcelController||!routeParcelEnabled)return;
  routeParcelLayer.clearLayers();const L=window.L;
  (data.elements||[]).forEach(el=>{
   const label=routeParcelLabel(el.tags||{});if(!label)return;
   const lat=el.lat??el.center?.lat,lng=el.lon??el.center?.lon;
   if(!Number.isFinite(lat)||!Number.isFinite(lng))return;
   const icon=L.divIcon({className:"route-parcel-label-wrap",html:'<span class="route-parcel-label"></span>',iconSize:null});
   const marker=L.marker([lat,lng],{icon,interactive:false,keyboard:false});
   marker.on("add",()=>{const node=marker.getElement()?.querySelector(".route-parcel-label");if(node)node.textContent=label;});
   marker.addTo(routeParcelLayer);
  });
 }catch(error){if(error.name!=="AbortError")console.warn("Números de imóveis OSM:",error);}
}
function routeScheduleParcelLabels(){
 if(!routeMap||!routeParcelEnabled)return;
 clearTimeout(routeParcelTimer);routeParcelTimer=setTimeout(()=>routeLoadParcelLabels(),650);
}
async function routeInitMap(){
 const L=await loadLeaflet();if(!routeMap){
  routeMap=L.map("routeMapCanvas",{zoomControl:true,scrollWheelZoom:true,rotate:!!L.Map.prototype.setBearing,bearing:0,rotateControl:false}).setView([activeRoute.start.lat,activeRoute.start.lng],13);
  routeMapTileLayer=L.tileLayer(routeMapDark?"https://basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png":"https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{attribution:routeMapDark?"© OpenStreetMap © CARTO":"© OpenStreetMap contributors",maxZoom:19,subdomains:"abcd"}).addTo(routeMap);
  routeMap.getContainer().classList.toggle("route-map-dark",routeMapDark);
  routePastLine=L.polyline([],{color:"#8b98a8",weight:6,opacity:.38,lineCap:"round",lineJoin:"round"}).addTo(routeMap);
  routeLine=L.geoJSON(null,{style:{color:"#1688ff",weight:7,opacity:.96,lineCap:"round",lineJoin:"round"}}).addTo(routeMap);
  routeStopsLayer=L.layerGroup().addTo(routeMap);
  routeParcelLayer=L.layerGroup().addTo(routeMap);
  routeUserMarker=L.marker([activeRoute.start.lat,activeRoute.start.lng],{icon:L.divIcon({className:"route-user-arrow-wrap",html:'<span class="route-user-arrow"></span>',iconSize:[34,34],iconAnchor:[17,17]}) ,zIndexOffset:1000}).addTo(routeMap).bindPopup("Sua localização");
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
  addRouteMapToggle(()=>routeParcelEnabled?"Números imóveis: ligados":"Números imóveis: desligados",()=>{routeParcelEnabled=!routeParcelEnabled;routeParcelLastBounds="";if(routeParcelLayer)routeParcelLayer.clearLayers();if(routeParcelEnabled)routeScheduleParcelLabels();});
  addRouteMapToggle(()=>routeMapDark?"Mapa: escuro":"Mapa: claro",()=>{
   routeMapDark=!routeMapDark;localStorage.setItem("shopeeRouteMapDark",String(routeMapDark));
   if(routeMapTileLayer)routeMap.removeLayer(routeMapTileLayer);
   routeMapTileLayer=L.tileLayer(routeMapDark?"https://basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png":"https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{attribution:routeMapDark?"© OpenStreetMap © CARTO":"© OpenStreetMap contributors",maxZoom:19,subdomains:"abcd"}).addTo(routeMap);
   routeMap.getContainer().classList.toggle("route-map-dark",routeMapDark);
   routeDraw();
  });
 }
 routeMap.on("moveend zoomend",()=>{routeParcelLastBounds="";routeScheduleParcelLabels();});
 routeDraw();setTimeout(()=>{routeMap.invalidateSize();routeScheduleParcelLabels();},150);
}
function routeDrawProgress(){
 if(!routeMap||!activeRoute||!routeLine)return;
 routeLine.clearLayers();if(routePastLine)routePastLine.setLatLngs([]);
 if(activeRoute.currentLegGeometry){
  const g=activeRoute.currentLegGeometry.geometry,raw=g?.coordinates||[],lines=g?.type==="MultiLineString"?raw:[raw],coords=lines.flat();
  if(coords.length>2&&routeCurrentPosition){let nearest=0,best=Infinity;coords.forEach((p,i)=>{const d=routeDistance(routeCurrentPosition,{lat:Number(p[1]),lng:Number(p[0])});if(d<best){best=d;nearest=i;}});const toLatLng=arr=>arr.map(p=>[Number(p[1]),Number(p[0])]);routePastLine?.setLatLngs(toLatLng(coords.slice(0,nearest+1)));routeLine.addData({type:"Feature",properties:{},geometry:{type:"LineString",coordinates:coords.slice(nearest)}});}else routeLine.addData(routeNavLeg||activeRoute.currentLegGeometry);
 }else if(activeRoute.geometry?.length)activeRoute.geometry.forEach(f=>routeLine.addData(f));
 else{const next=routeCurrentStop(),from=routeCurrentPosition||activeRoute.start;if(next&&from)routeLine.addData({type:"Feature",properties:{},geometry:{type:"LineString",coordinates:[[from.lng,from.lat],[next.lng,next.lat]]}});}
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
  try{const source=geoapifyKey()?"geoapify":googleMapsKey()?"google":null;if(!source)throw new Error("Configure Geoapify ou Google Maps para consultar o endereço.");const result=source==="geoapify"?await geoapifyReverse(pendingPoint):await reverseGeocodeMapPoint(pendingPoint);if(id!==request)return;pendingAddress=result;preview.textContent="Novo endereço: "+([result.address,result.neighborhood,result.city].filter(Boolean).join(" • ")||"Endereço não identificado");save.disabled=false;marker.openPopup();}
  catch(error){if(id===request)preview.textContent="Não foi possível consultar: "+(error.message||error);}
 });
 save.onclick=async()=>{
  if(!pendingPoint||!pendingAddress)return;save.disabled=true;save.textContent="Salvando...";
  stop.lat=pendingPoint.lat;stop.lng=pendingPoint.lng;if(pendingAddress.address)stop.address=pendingAddress.address;if(pendingAddress.neighborhood)stop.neighborhood=pendingAddress.neighborhood;
  activeRoute.geometry=[];activeRoute.currentLeg=null;activeRoute.currentLegFor=null;activeRoute.currentLegGeometry=null;activeRoute.instructions=[];
  marker.dragging.disable();routeSave();routeMap.closePopup();routeRender();routeDraw();await routeReoptimize();
 };
 cancel.onclick=()=>{request++;marker.dragging.disable();marker.setLatLng([original.lat,original.lng]);routeMap.closePopup();routeDraw();};
}
function routeDraw(){
 if(!routeMap||!activeRoute)return;
 routeDrawProgress();
 if(routeStopsLayer)routeStopsLayer.clearLayers();
 const bounds=[];
 activeRoute.stops.forEach((s,i)=>{
  const displayStop=s.stopNumber||String(i+1);const markerStateClass=(s.status==="delivered"?" delivered":s.status==="failed"?" failed":"")+(s.id===routeSelectedId?" selected":"");const markerContent=s.status==="failed"?'<span class="route-failed-x" aria-label="Não entregue">×</span>':displayStop;const numberIcon=window.L.divIcon({className:"route-number-marker-wrap",html:'<span class="route-number-marker'+markerStateClass+'">'+markerContent+'</span>',iconSize:[34,34],iconAnchor:[17,17]});
  const popup=document.createElement("div");popup.className="route-marker-popup";const title=document.createElement("strong");title.textContent="Parada "+displayStop+" • Ordem "+(i+1)+" — "+s.address;const meta=document.createElement("p");meta.textContent=s.packages+" pacote(s) • "+(s.status==="pending"?"Pendente":s.status==="delivered"?"Entregue":"Não entregue");const actions=document.createElement("div");actions.className="route-marker-actions";const go=document.createElement("button");go.type="button";go.textContent="Ir até";go.onclick=()=>{routeSelectStop(s);routeMap.closePopup();};const edit=document.createElement("button");edit.type="button";edit.textContent="Editar parada";edit.onclick=()=>{routeMap.closePopup();routeEditStop(s);};const move=document.createElement("button");move.type="button";move.textContent="Mover localização";move.onclick=()=>routeStartInlineStopMove(s,marker,displayStop);actions.append(go,edit,move);if(s.status==="delivered"||s.status==="failed"){const undo=document.createElement("button");undo.type="button";undo.textContent=s.status==="delivered"?"Desfazer entrega":"Desfazer não entrega";undo.onclick=()=>{routeMap.closePopup();if(s.status==="delivered")routeUndoDelivered(s);else routeUndoFailed(s);};actions.append(undo);}popup.append(title,meta,actions);const marker=window.L.marker([s.lat,s.lng],{icon:numberIcon,draggable:true}).addTo(routeStopsLayer||routeMap).bindPopup(popup);marker.dragging.disable();marker.__routeStopId=s.id;
  if(routeAddressLabelsVisible){
   const addressLabel=document.createElement("span");addressLabel.className="route-address-label";addressLabel.textContent=routeMarkerAddressLabel(s);
   if(addressLabel.textContent)marker.bindTooltip(addressLabel,{permanent:true,direction:"right",offset:[18,0],opacity:1,className:"route-address-tooltip"+(routeAddressBold?" route-address-bold":"")+(routeMapDark?" route-address-dark":""),pane:"tooltipPane"});
  }
  bounds.push([s.lat,s.lng]);
 });
 if(routeCurrentPosition)bounds.push([routeCurrentPosition.lat,routeCurrentPosition.lng]);
 if(bounds.length&&!routeNavigating&&!document.getElementById("routeScreen")?.classList.contains("navigation-fullscreen"))routeMap.fitBounds(bounds,{padding:[30,30],maxZoom:16});
}
function routeFocusStop(stop){
 if(routeMap){routeMap.setView([stop.lat,stop.lng],17,{animate:true});}
}
function routeBeginStopMapAdjustment(stop){
 if(!routeMap||!routeStopsLayer){alert("O mapa ainda não está pronto. Aguarde carregar e tente novamente.");return;}
 let targetMarker=null;routeStopsLayer.eachLayer(marker=>{if(marker.__routeStopId===stop.id)targetMarker=marker;});
 if(!targetMarker){routeDraw();routeStopsLayer.eachLayer(marker=>{if(marker.__routeStopId===stop.id)targetMarker=marker;});}
 if(!targetMarker){alert("Não encontrei o marcador desta parada no mapa.");return;}
 routeFocusStop(stop);routeStartInlineStopMove(stop,targetMarker,stop.stopNumber||String(activeRoute.stops.indexOf(stop)+1));
}
function routeStartGPS(){
 if(routeMap&&!routeMap.__manualPanBound){routeMap.on("dragstart",()=>{routeFollowMap=false;});routeMap.__manualPanBound=true;}
 if(!navigator.geolocation||routeWatchId!==null)return;
 routeWatchId=navigator.geolocation.watchPosition(p=>{
  const nextPosition={lat:p.coords.latitude,lng:p.coords.longitude};const gpsNow=Date.now(),gpsElapsed=routeLastGpsAt?Math.max(.2,(gpsNow-routeLastGpsAt)/1000):0,gpsMovement=routeLastGpsPoint?routeDistance(routeLastGpsPoint,nextPosition):0,gpsSpeed=Number(p.coords.speed)||0,estimatedSpeed=gpsElapsed>0?gpsMovement/gpsElapsed:0,effectiveSpeed=Math.max(gpsSpeed,estimatedSpeed);const hasGpsHeading=Number.isFinite(p.coords.heading)&&p.coords.heading!==null&&gpsSpeed>0.8;let nextHeading=hasGpsHeading?p.coords.heading:routeHeading;if(routeLastGpsPoint&&effectiveSpeed>1.0&&gpsMovement>3){const toRad=v=>v*Math.PI/180,toDeg=v=>v*180/Math.PI;const lat1=toRad(routeLastGpsPoint.lat),lat2=toRad(nextPosition.lat),dLng=toRad(nextPosition.lng-routeLastGpsPoint.lng);const course=(toDeg(Math.atan2(Math.sin(dLng)*Math.cos(lat2),Math.cos(lat1)*Math.sin(lat2)-Math.sin(lat1)*Math.cos(lat2)*Math.cos(dLng)))+360)%360;if(!hasGpsHeading)nextHeading=course;else{const delta=((course-nextHeading+540)%360)-180;if(Math.abs(delta)>35)nextHeading=course;}}if(effectiveSpeed>1.0&&Number.isFinite(nextHeading)){const delta=((nextHeading-routeHeading+540)%360)-180;routeHeading=(routeHeading+delta*0.38+360)%360;}routeLastGpsPoint=nextPosition;routeLastGpsAt=gpsNow;routeCurrentPosition=nextPosition;
  if(routeMap&&routeNavigating&&routeFollowMap&&typeof routeMap.setBearing==="function"&&effectiveSpeed>1.0)routeMap.setBearing(-routeHeading);
  if(routeUserMarker){routeUserMarker.setLatLng([routeCurrentPosition.lat,routeCurrentPosition.lng]);routeUserMarker.setIcon(window.L.divIcon({className:"route-user-arrow-wrap",html:'<span class="route-user-arrow" style="transform:rotate('+(routeMap&&typeof routeMap.setBearing==="function"&&routeNavigating&&routeFollowMap?0:routeHeading)+'deg)"></span>',iconSize:[34,34],iconAnchor:[17,17]}));}
  if(routeNavigating&&routeFollowMap&&routeMap){const center=routeMap.getCenter();if(routeMap.distance(center,[routeCurrentPosition.lat,routeCurrentPosition.lng])>12)routeMap.panTo([routeCurrentPosition.lat,routeCurrentPosition.lng],{animate:true,duration:.35});}
  if(routeNavigating){routeUpdateGuidance();routeDrawProgress();}
  routeRender();
 },e=>{$("routeDistance").textContent="GPS indisponível; confira a permissão de localização.";},{enableHighAccuracy:true,maximumAge:1500,timeout:15000});
}
function routeStopGPS(){if(routeWatchId!==null){navigator.geolocation.clearWatch(routeWatchId);routeWatchId=null;}}
function routeEnterFullscreen(){const screen=$("routeScreen");if(!screen||screen.classList.contains("hidden"))return;if(!screen.classList.contains("navigation-fullscreen")){history.pushState({shopeeRoute:"fullscreen"},"","#route-navigation");routeBackState="fullscreen";}screen.classList.add("navigation-fullscreen");screen.classList.remove("show-stop-list");const toggle=$("routeFullscreenToggle");if(toggle){toggle.textContent="↙ Sair da tela cheia";toggle.setAttribute("aria-label","Sair da tela cheia");}const reopen=$("routeReopenMap");if(reopen)reopen.hidden=true;[180,420,850].forEach(delay=>setTimeout(()=>{if(!screen.classList.contains("navigation-fullscreen"))return;if(routeMap){routeMap.invalidateSize({pan:false});const p=routeCurrentPosition;if(p&&routeFollowMap)routeMap.setView([p.lat,p.lng],17,{animate:false});}},delay));}
function routeExitFullscreen(){const screen=$("routeScreen");if(!screen)return;screen.classList.remove("navigation-fullscreen","show-stop-list");const toggle=$("routeFullscreenToggle");if(toggle){toggle.textContent="⛶ Tela cheia";toggle.setAttribute("aria-label","Voltar para tela cheia");}const reopen=$("routeReopenMap");if(reopen)reopen.hidden=false;if(routeMap)[180,420].forEach(delay=>setTimeout(()=>routeMap?.invalidateSize({pan:false}),delay));}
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
 let startY=0,lastY=0,dragging=false;
 const setCollapsed=collapsed=>{card.classList.toggle("is-collapsed",collapsed);handle.setAttribute("aria-expanded",String(!collapsed));};
 handle.addEventListener("pointerdown",event=>{startY=event.clientY;lastY=startY;dragging=true;handle.setPointerCapture?.(event.pointerId);});
 handle.addEventListener("pointermove",event=>{if(dragging)lastY=event.clientY;});
 const finish=()=>{if(!dragging)return;dragging=false;const delta=lastY-startY;if(delta>35)setCollapsed(true);else if(delta< -35)setCollapsed(false);};
 handle.addEventListener("pointerup",finish);handle.addEventListener("pointercancel",finish);
 handle.addEventListener("click",()=>{if(Math.abs(lastY-startY)<12)setCollapsed(!card.classList.contains("is-collapsed"));});
}
function routeInstallMapControls(){const screen=$("routeScreen"),top=screen?.querySelector(".route-topline");if(!top)return;if(!$("routeShowStops")){const stops=document.createElement("button");stops.id="routeShowStops";stops.type="button";stops.className="subtle";stops.textContent="☷ Paradas";stops.onclick=()=>{screen.classList.toggle("show-stop-list");stops.textContent=screen.classList.contains("show-stop-list")?"Fechar paradas":"☷ Paradas";};top.append(stops);}if(!$("routeHistoryButton")){const historyButton=document.createElement("button");historyButton.id="routeHistoryButton";historyButton.type="button";historyButton.className="subtle";historyButton.textContent="◷ Histórico";historyButton.onclick=routeOpenHistory;top.append(historyButton);}if(!$("routeFullscreenToggle")){const fullscreen=document.createElement("button");fullscreen.id="routeFullscreenToggle";fullscreen.type="button";fullscreen.className="subtle";fullscreen.textContent="⛶ Tela cheia";fullscreen.onclick=()=>{if(screen.classList.contains("navigation-fullscreen"))routeExitFullscreen();else routeEnterFullscreen();};top.append(fullscreen);}if(!$("routeRecenterMap")){const recenter=document.createElement("button");recenter.id="routeRecenterMap";recenter.type="button";recenter.className="subtle";recenter.textContent="◎ Centralizar";recenter.onclick=()=>{routeFollowMap=true;const p=routeCurrentPosition||activeRoute?.start;if(p&&routeMap)routeMap.setView([p.lat,p.lng],17,{animate:true});};top.append(recenter);}if(!$("routeReopenMap")){const reopen=document.createElement("button");reopen.id="routeReopenMap";reopen.type="button";reopen.className="route-reopen-map";reopen.textContent="⌖  ABRIR MAPA";reopen.setAttribute("aria-label","Voltar para o mapa em tela cheia");reopen.onclick=routeEnterFullscreen;screen.append(reopen);}}
function routeOpenGoogleMaps(stop){
 const destination=Number.isFinite(Number(stop.lat))&&Number.isFinite(Number(stop.lng))
  ?Number(stop.lat)+","+Number(stop.lng)
  :stop.address;
 const url="https://www.google.com/maps/dir/?api=1&destination="+encodeURIComponent(destination)+"&travelmode=driving&dir_action=navigate";
 window.location.href=url;
}
async function routeStartNavigation(){
 if(!activeRoute)return;
 try{
  const stop=routeCurrentStop();if(!stop)throw new Error("Não há paradas pendentes.");
  const choice=prompt("Como deseja navegar?\n1 - Navegar dentro do Gama Drive\n2 - Abrir no Google Maps","1");
  if(choice===null)return;
  if(choice.trim()==="2"){routeOpenGoogleMaps(stop);return;}
  if(choice.trim()!=="1")throw new Error("Escolha 1 para navegar no aplicativo ou 2 para abrir o Google Maps.");
  routeCurrentPosition=await routeGetPosition();
  routeNavigating=true;routeFollowMap=true;
  routeEnterFullscreen();
  $("routeStartNavigation").disabled=true;$("routeStopNavigation").disabled=false;
  $("routeGuidanceLabel").textContent="CALCULANDO ROTA";
  $("routeInstruction").textContent="Calculando caminho pelas ruas...";
  routeStartGPS();if(routeMap){routeMap.setView([routeCurrentPosition.lat,routeCurrentPosition.lng],17,{animate:false});if(typeof routeMap.setBearing==="function")routeMap.setBearing(-routeHeading);if(routeUserMarker)routeUserMarker.setLatLng([routeCurrentPosition.lat,routeCurrentPosition.lng]);}
  await routeFetchNavigationLeg(stop);
  routeLastInstruction=-1;routeUpdateGuidance();
 }catch(error){routePauseNavigation();alert(error.message||String(error));}
}
function routePauseNavigation(){
 routeNavigating=false;$("routeStartNavigation").disabled=false;$("routeStopNavigation").disabled=true;
 $("routeInstruction").textContent="Navegação pausada";$("routeInstructionDistance").textContent="Toque em Iniciar rota para continuar";routeFollowMap=true;
}
async function routeFetchNavigationLeg(stop){
 const key=geoapifyKey();if(!key)throw new Error("A navegação interna precisa da chave Geoapify salva nas configurações.");
 if(!navigator.onLine)throw new Error("Conecte-se à internet para calcular a rota pelas ruas.");
 const from=routeCurrentPosition||activeRoute.start;
 const params=new URLSearchParams({waypoints:from.lat+","+from.lng+"|"+stop.lat+","+stop.lng,mode:"drive",details:"instruction_details",lang:"pt-BR",apiKey:key});
 const response=await fetch("https://api.geoapify.com/v1/routing?"+params);
 if(!response.ok){let detail="";try{const e=await response.json();detail=e.message||e.error||"";}catch(_){}throw new Error(detail||"Geoapify não conseguiu calcular o caminho (HTTP "+response.status+").");}
 const data=await response.json(),feature=data.features?.[0];
 if(!feature)throw new Error("O serviço não retornou um caminho para esta parada.");
 routeNavLeg=feature;activeRoute.currentLeg=feature;activeRoute.currentLegFor=stop.id;
 activeRoute.instructions=[];
 const geometry=feature.geometry||{};
 const rawCoordinates=geometry.coordinates||[];
 const lines=geometry.type==="MultiLineString"?rawCoordinates:[rawCoordinates];
 (feature.properties?.legs||[]).forEach((leg,legIndex)=>{
  const line=lines[Math.min(legIndex,lines.length-1)]||lines[0]||[];
  (leg.steps||[]).forEach(step=>{
   const point=line[Number(step.from_index)]||line[Number(step.to_index)]||line[0];
   const detail=step.instruction;
   const instruction=typeof detail==="string"?detail:(detail?.text||detail?.transition_instruction||detail?.pre_transition_instruction||detail?.post_transition_instruction||"Siga pela rota indicada");
   if(point&&Number.isFinite(Number(point[0]))&&Number.isFinite(Number(point[1])))activeRoute.instructions.push({...step,instructionText:instruction,_point:{lat:Number(point[1]),lng:Number(point[0])}});
  });
 });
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
 const stop=routeCurrentStop();if(!stop){$("routeInstruction").textContent="Rota concluída";return;}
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
 $("routeGuidanceLabel").textContent="NAVEGAÇÃO";
 $("routeInstruction").textContent=instruction;
 $("routeInstructionDistance").textContent=(step?"Em "+(stepDistance<1000?Math.round(stepDistance)+" m":(stepDistance/1000).toFixed(1).replace(".",",")+" km")+" • ":"")+"Faltam "+remainingLabel+(etaMinutes?" • cerca de "+etaMinutes+" min":" até a parada");
 if(nextIndex!==routeLastInstruction){routeLastInstruction=nextIndex;routeSpeakInstruction(instruction);}
 if(distance<35){$("routeInstruction").textContent="Você chegou à parada";$("routeGuidanceLabel").textContent="DESTINO";routeSpeakInstruction("Você chegou ao destino");}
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
   $("routeInstruction").textContent="Calculando caminho para a próxima parada...";
   $("routeGuidanceLabel").textContent="CALCULANDO ROTA";
   try{await routeFetchNavigationLeg(next);routeNavigating=true;routeFollowMap=true;routeUpdateGuidance();}
   catch(error){routePauseNavigation();alert("A entrega foi registrada, mas não consegui calcular a próxima rota: "+(error.message||String(error)));}
  }else{$("routeInstruction").textContent="Próxima parada: "+next.address;try{await routeFetchNavigationLeg(next);}catch(error){console.warn("Não foi possível atualizar o traçado:",error);}}
 }else{
  routePauseNavigation();$("routeNextAddress").textContent="Rota concluída";$("routeNextDetails").textContent="Todas as paradas foram processadas.";
  $("routeGuidanceLabel").textContent="CONCLUÍDA";$("routeInstruction").textContent="Você concluiu todas as paradas."; 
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
  $("routeInstruction").textContent="Entrega desfeita. Calculando caminho para esta parada...";
  $("routeGuidanceLabel").textContent="RETOMANDO PARADA";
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
  $("routeInstruction").textContent="Não entrega desfeita. Calculando caminho para esta parada...";
  $("routeGuidanceLabel").textContent="RETOMANDO PARADA";
  try{await routeFetchNavigationLeg(stop);routeNavigating=true;routeFollowMap=true;routeUpdateGuidance();}
  catch(error){routePauseNavigation();alert("A parada voltou para pendente, mas não consegui recalcular a navegação: "+(error.message||String(error)));}
 }
}

function routeMoveStop(index,delta){
 const target=index+delta;if(target<0||target>=activeRoute.stops.length)return;
 const [item]=activeRoute.stops.splice(index,1);activeRoute.stops.splice(target,0,item);
 routeSelectedId=item.id;activeRoute.geometry=[];routeSave();routeRender();routeDraw();
}
function routeEditStop(stop){
 const address=prompt("Endereço da parada:",stop.address);if(address===null)return;
 const neighborhood=prompt("Bairro:",stop.neighborhood);if(neighborhood===null)return;
 const observation=prompt("Complemento / observação:",stop.observation);if(observation===null)return;
 stop.address=address.trim()||stop.address;stop.neighborhood=neighborhood.trim();stop.observation=observation.trim();
 if(navigator.onLine)routeGeocode(stop.address,stop.neighborhood).then(c=>{stop.lat=c.lat;stop.lng=c.lng;activeRoute.geometry=[];routeSave();routeDraw();}).catch(()=>{});
 routeSave();routeRender();
}
function routeAdjustStopOnMap(stop){
 if(!navigator.onLine){alert("Conecte-se à internet para localizar o endereço no mapa.");return;}
 editingRouteStopOnMap=stop;
 selectedAddressCandidate={_mapSelected:true,display_name:stop.address,_lat:stop.lat,_lng:stop.lng,_neighborhood:stop.neighborhood||"",_city:"Anápolis"};
 const source=geoapifyKey()?"geoapify":googleMapsKey()?"google":null;
 if(!source){editingRouteStopOnMap=null;alert("Configure a chave Geoapify ou Google Maps para ajustar a parada no mapa.");return;}
 openAddressMap(source);
}
async function routeReoptimize(){
 if(!activeRoute)return;
 try{
  if(!navigator.onLine)throw new Error("Conecte-se à internet para recalcular a sequência da rota.");
  if(!routeCurrentPosition)routeCurrentPosition=await routeGetPosition();
  const done=activeRoute.stops.filter(s=>s.status!=="pending"),currentOrder=routePending(),currentDistance=routeSequenceDistance(currentOrder,routeCurrentPosition),candidate=routeOptimizeShorter(currentOrder,routeCurrentPosition),candidateDistance=routeSequenceDistance(candidate,routeCurrentPosition);
  const accepted=candidateDistance<=currentDistance+1;
  const optimized=accepted?candidate:currentOrder;
  activeRoute.stops=done.concat(optimized);activeRoute.start=routeCurrentPosition;activeRoute.geometry=[];activeRoute.currentLeg=null;activeRoute.currentLegFor=null;activeRoute.currentLegGeometry=null;routeNavLeg=null;activeRoute.instructions=[];routeLastInstruction=-1;
  routeSelectedId=optimized[0]?.id||null;routeSave();routeRender();routeDraw();
  if(routeNavigating&&optimized[0]){routeFollowMap=true;await routeFetchNavigationLeg(optimized[0]);routeUpdateGuidance();}
  alert(accepted?"Rota reotimizada. Os números das paradas foram preservados.":"A sequência atual já é igual ou mais curta pela distância estimada. Ela foi mantida.");
 }catch(error){alert(error.message||String(error));}
}
$("openRoutePlanner")?.addEventListener("click",routePrepare);
$("closeRouteScreen")?.addEventListener("click",()=>{routePauseNavigation();routeExitFullscreen();routeStopGPS();$("routeScreen").classList.add("hidden");document.querySelector("main").classList.remove("hidden");});
$("routeStartNavigation")?.addEventListener("click",routeStartNavigation);
document.getElementById("saveCurrentRoute")?.addEventListener("click",routeSaveCurrentPlan);
routeInstallMapControls();
routeInstallStopCardSheet();
$("routeStopNavigation")?.addEventListener("click",routePauseNavigation);
$("routeDelivered")?.addEventListener("click",()=>routeMark("delivered"));
$("routeFailed")?.addEventListener("click",()=>routeMark("failed"));
$("routeNext")?.addEventListener("click",async()=>{const pending=routePending(),current=routeCurrentStop(),index=pending.findIndex(s=>s.id===current?.id),next=pending[index+1]||pending[0];if(!next)return;const wasNavigating=routeNavigating;routeSelectedId=next.id;routeRender();routeFocusStop(next);if(wasNavigating){$("routeInstruction").textContent="Calculando caminho para a próxima parada...";$("routeGuidanceLabel").textContent="CALCULANDO ROTA";try{await routeFetchNavigationLeg(next);routeNavigating=true;routeFollowMap=true;routeUpdateGuidance();}catch(error){routePauseNavigation();alert(error.message||String(error));}}});
$("rebuildRoute")?.addEventListener("click",routeReoptimize);
$("finishRoute")?.addEventListener("click",()=>{if(!activeRoute)return;if(!confirm("Finalizar esta rota? O histórico ficará salvo neste aparelho."))return;activeRoute.finishedAt=new Date().toISOString();try{const historyItems=JSON.parse(localStorage.getItem(ROUTE_HISTORY_KEY)||"[]");historyItems.unshift({id:activeRoute.createdAt||String(Date.now()),createdAt:activeRoute.createdAt,finishedAt:activeRoute.finishedAt,stops:activeRoute.stops.map(s=>({address:s.address,packages:s.packages,status:s.status,neighborhood:s.neighborhood})),total:activeRoute.stops.length,delivered:activeRoute.stops.filter(s=>s.status==="delivered").length,failed:activeRoute.stops.filter(s=>s.status==="failed").length});localStorage.setItem(ROUTE_HISTORY_KEY,JSON.stringify(historyItems.slice(0,50)));}catch(e){console.warn("Não foi possível salvar o histórico",e);}routeSave();routePauseNavigation();routeStopGPS();const clear=confirm("Rota finalizada. Deseja também LIMPAR a relação de paradas deste aparelho?\n\nOK = limpar paradas e rota atual.\nCancelar = manter a relação salva.\n\nO histórico permanecerá salvo.");if(clear){stops=[];localStorage.setItem("shopeeRouteStops",JSON.stringify(stops));localStorage.removeItem(ACTIVE_ROUTE_KEY);activeRoute=null;routeSelectedId=null;render();$("routeScreen").classList.add("hidden");document.querySelector("main").classList.remove("hidden");routeExitFullscreen();}else{$("routeTitle").textContent="Rota finalizada";$("routeDelivered").disabled=true;$("routeFailed").disabled=true;$("routeNext").disabled=true;}});
window.addEventListener("online",()=>{if(activeRoute){$("routeConnection").textContent="Online";if(!activeRoute.geometry?.length)routeFetchRoadLine();}});
window.addEventListener("offline",()=>{if(activeRoute)$("routeConnection").textContent="Offline — dados salvos";});
$("openRoutePlanner")?.toggleAttribute("disabled",stops.length===0);

render();routeRenderSavedPlans();
// Atualiza a interface quando outro celular altera a rota compartilhada.
window.addEventListener("shopee-route-sync-apply",event=>{
 const data=event.detail||{};
 if(Array.isArray(data.stops))stops=data.stops;
 activeRoute=data.activeRoute||null;
 routeSelectedId=activeRoute?.stops?.find(s=>s.status==="pending")?.id||null;
 render();routeRenderSavedPlans();
 if(activeRoute){routeRender();if(routeMap)routeDraw();}
});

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
 let startY=0,lastY=0,dragging=false;
 const setCollapsed=collapsed=>{card.classList.toggle("is-collapsed",collapsed);handle.setAttribute("aria-expanded",String(!collapsed));};
 handle.addEventListener("pointerdown",event=>{startY=event.clientY;lastY=startY;dragging=true;handle.setPointerCapture?.(event.pointerId);});
 handle.addEventListener("pointermove",event=>{if(dragging)lastY=event.clientY;});
 const finish=()=>{if(!dragging)return;dragging=false;const delta=lastY-startY;if(delta>35)setCollapsed(true);else if(delta< -35)setCollapsed(false);};
 handle.addEventListener("pointerup",finish);handle.addEventListener("pointercancel",finish);
 handle.addEventListener("click",()=>{if(Math.abs(lastY-startY)<12)setCollapsed(!card.classList.contains("is-collapsed"));});
}
function routeInstallMapControls(){const screen=$("routeScreen"),top=screen?.querySelector(".route-topline");if(!top)return;if(!$("routeShowStops")){const stops=document.createElement("button");stops.id="routeShowStops";stops.type="button";stops.className="subtle";stops.textContent="☷ Paradas";stops.onclick=()=>{screen.classList.toggle("show-stop-list");stops.textContent=screen.classList.contains("show-stop-list")?"Fechar paradas":"☷ Paradas";};top.append(stops);}if(!$("routeHistoryButton")){const historyButton=document.createElement("button");historyButton.id="routeHistoryButton";historyButton.type="button";historyButton.className="subtle";historyButton.textContent="◷ Histórico";historyButton.onclick=routeOpenHistory;top.append(historyButton);}if(!$("routeFullscreenToggle")){const fullscreen=document.createElement("button");fullscreen.id="routeFullscreenToggle";fullscreen.type="button";fullscreen.className="subtle";fullscreen.textContent="⛶ Tela cheia";fullscreen.onclick=()=>{if(screen.classList.contains("navigation-fullscreen"))routeExitFullscreen();else routeEnterFullscreen();};top.append(fullscreen);}if(!$("routeRecenterMap")){const recenter=document.createElement("button");recenter.id="routeRecenterMap";recenter.type="button";recenter.className="subtle";recenter.textContent="◎ Centralizar";recenter.onclick=()=>{routeFollowMap=true;const p=routeCurrentPosition||activeRoute?.start;if(p&&routeMap)routeMap.setView([p.lat,p.lng],17,{animate:true});};top.append(recenter);}if(!$("routeReopenMap")){const reopen=document.createElement("button");reopen.id="routeReopenMap";reopen.type="button";reopen.className="route-reopen-map";reopen.textContent="⌖  ABRIR MAPA";reopen.setAttribute("aria-label","Voltar para o mapa em tela cheia");reopen.onclick=routeEnterFullscreen;screen.append(reopen);}}
function routeOpenGoogleMaps(stop){
 const destination=Number.isFinite(Number(stop.lat))&&Number.isFinite(Number(stop.lng))
  ?Number(stop.lat)+","+Number(stop.lng)
  :stop.address;
 const url="https://www.google.com/maps/dir/?api=1&destination="+encodeURIComponent(destination)+"&travelmode=driving&dir_action=navigate";
 window.location.href=url;
}
async function routeStartNavigation(){
 if(!activeRoute)return;
 try{
  const stop=routeCurrentStop();if(!stop)throw new Error("Não há paradas pendentes.");
  const choice=prompt("Como deseja navegar?\n1 - Navegar dentro do Gama Drive\n2 - Abrir no Google Maps","1");
  if(choice===null)return;
  if(choice.trim()==="2"){routeOpenGoogleMaps(stop);return;}
  if(choice.trim()!=="1")throw new Error("Escolha 1 para navegar no aplicativo ou 2 para abrir o Google Maps.");
  routeCurrentPosition=await routeGetPosition();
  routeNavigating=true;routeFollowMap=true;
  routeEnterFullscreen();
  $("routeStartNavigation").disabled=true;$("routeStopNavigation").disabled=false;
  $("routeGuidanceLabel").textContent="CALCULANDO ROTA";
  $("routeInstruction").textContent="Calculando caminho pelas ruas...";
  routeStartGPS();if(routeMap){routeMap.setView([routeCurrentPosition.lat,routeCurrentPosition.lng],17,{animate:false});if(typeof routeMap.setBearing==="function")routeMap.setBearing(-routeHeading);if(routeUserMarker)routeUserMarker.setLatLng([routeCurrentPosition.lat,routeCurrentPosition.lng]);}
  await routeFetchNavigationLeg(stop);
  routeLastInstruction=-1;routeUpdateGuidance();
 }catch(error){routePauseNavigation();alert(error.message||String(error));}
}
function routePauseNavigation(){
 routeNavigating=false;$("routeStartNavigation").disabled=false;$("routeStopNavigation").disabled=true;
 $("routeInstruction").textContent="Navegação pausada";$("routeInstructionDistance").textContent="Toque em Iniciar rota para continuar";routeFollowMap=true;
}
async function routeFetchNavigationLeg(stop){
 const key=geoapifyKey();if(!key)throw new Error("A navegação interna precisa da chave Geoapify salva nas configurações.");
 if(!navigator.onLine)throw new Error("Conecte-se à internet para calcular a rota pelas ruas.");
 const from=routeCurrentPosition||activeRoute.start;
 const params=new URLSearchParams({waypoints:from.lat+","+from.lng+"|"+stop.lat+","+stop.lng,mode:"drive",details:"instruction_details",lang:"pt-BR",apiKey:key});
 const response=await fetch("https://api.geoapify.com/v1/routing?"+params);
 if(!response.ok){let detail="";try{const e=await response.json();detail=e.message||e.error||"";}catch(_){}throw new Error(detail||"Geoapify não conseguiu calcular o caminho (HTTP "+response.status+").");}
 const data=await response.json(),feature=data.features?.[0];
 if(!feature)throw new Error("O serviço não retornou um caminho para esta parada.");
 routeNavLeg=feature;activeRoute.currentLeg=feature;activeRoute.currentLegFor=stop.id;
 activeRoute.instructions=[];
 const geometry=feature.geometry||{};
 const rawCoordinates=geometry.coordinates||[];
 const lines=geometry.type==="MultiLineString"?rawCoordinates:[rawCoordinates];
 (feature.properties?.legs||[]).forEach((leg,legIndex)=>{
  const line=lines[Math.min(legIndex,lines.length-1)]||lines[0]||[];
  (leg.steps||[]).forEach(step=>{
   const point=line[Number(step.from_index)]||line[Number(step.to_index)]||line[0];
   const detail=step.instruction;
   const instruction=typeof detail==="string"?detail:(detail?.text||detail?.transition_instruction||detail?.pre_transition_instruction||detail?.post_transition_instruction||"Siga pela rota indicada");
   if(point&&Number.isFinite(Number(point[0]))&&Number.isFinite(Number(point[1])))activeRoute.instructions.push({...step,instructionText:instruction,_point:{lat:Number(point[1]),lng:Number(point[0])}});
  });
 });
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
 const stop=routeCurrentStop();if(!stop){$("routeInstruction").textContent="Rota concluída";return;}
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
 $("routeGuidanceLabel").textContent="NAVEGAÇÃO";
 $("routeInstruction").textContent=instruction;
 $("routeInstructionDistance").textContent=(step?"Em "+(stepDistance<1000?Math.round(stepDistance)+" m":(stepDistance/1000).toFixed(1).replace(".",",")+" km")+" • ":"")+"Faltam "+remainingLabel+(etaMinutes?" • cerca de "+etaMinutes+" min":" até a parada");
 if(nextIndex!==routeLastInstruction){routeLastInstruction=nextIndex;routeSpeakInstruction(instruction);}
 if(distance<35){$("routeInstruction").textContent="Você chegou à parada";$("routeGuidanceLabel").textContent="DESTINO";routeSpeakInstruction("Você chegou ao destino");}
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
   $("routeInstruction").textContent="Calculando caminho para a próxima parada...";
   $("routeGuidanceLabel").textContent="CALCULANDO ROTA";
   try{await routeFetchNavigationLeg(next);routeNavigating=true;routeFollowMap=true;routeUpdateGuidance();}
   catch(error){routePauseNavigation();alert("A entrega foi registrada, mas não consegui calcular a próxima rota: "+(error.message||String(error)));}
  }else{$("routeInstruction").textContent="Próxima parada: "+next.address;try{await routeFetchNavigationLeg(next);}catch(error){console.warn("Não foi possível atualizar o traçado:",error);}}
 }else{
  routePauseNavigation();$("routeNextAddress").textContent="Rota concluída";$("routeNextDetails").textContent="Todas as paradas foram processadas.";
  $("routeGuidanceLabel").textContent="CONCLUÍDA";$("routeInstruction").textContent="Você concluiu todas as paradas."; 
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
  $("routeInstruction").textContent="Entrega desfeita. Calculando caminho para esta parada...";
  $("routeGuidanceLabel").textContent="RETOMANDO PARADA";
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
  $("routeInstruction").textContent="Não entrega desfeita. Calculando caminho para esta parada...";
  $("routeGuidanceLabel").textContent="RETOMANDO PARADA";
  try{await routeFetchNavigationLeg(stop);routeNavigating=true;routeFollowMap=true;routeUpdateGuidance();}
  catch(error){routePauseNavigation();alert("A parada voltou para pendente, mas não consegui recalcular a navegação: "+(error.message||String(error)));}
 }
}

function routeMoveStop(index,delta){
 const target=index+delta;if(target<0||target>=activeRoute.stops.length)return;
 const [item]=activeRoute.stops.splice(index,1);activeRoute.stops.splice(target,0,item);
 routeSelectedId=item.id;activeRoute.geometry=[];routeSave();routeRender();routeDraw();
}
function routeEditStop(stop){
 const address=prompt("Endereço da parada:",stop.address);if(address===null)return;
 const neighborhood=prompt("Bairro:",stop.neighborhood);if(neighborhood===null)return;
 const observation=prompt("Complemento / observação:",stop.observation);if(observation===null)return;
 stop.address=address.trim()||stop.address;stop.neighborhood=neighborhood.trim();stop.observation=observation.trim();
 if(navigator.onLine)routeGeocode(stop.address,stop.neighborhood).then(c=>{stop.lat=c.lat;stop.lng=c.lng;activeRoute.geometry=[];routeSave();routeDraw();}).catch(()=>{});
 routeSave();routeRender();
}
function routeAdjustStopOnMap(stop){
 if(!navigator.onLine){alert("Conecte-se à internet para localizar o endereço no mapa.");return;}
 editingRouteStopOnMap=stop;
 selectedAddressCandidate={_mapSelected:true,display_name:stop.address,_lat:stop.lat,_lng:stop.lng,_neighborhood:stop.neighborhood||"",_city:"Anápolis"};
 const source=geoapifyKey()?"geoapify":googleMapsKey()?"google":null;
 if(!source){editingRouteStopOnMap=null;alert("Configure a chave Geoapify ou Google Maps para ajustar a parada no mapa.");return;}
 openAddressMap(source);
}
async function routeReoptimize(){
 if(!activeRoute)return;
 try{
  if(!navigator.onLine)throw new Error("Conecte-se à internet para recalcular a sequência da rota.");
  if(!routeCurrentPosition)routeCurrentPosition=await routeGetPosition();
  const done=activeRoute.stops.filter(s=>s.status!=="pending"),currentOrder=routePending(),currentDistance=routeSequenceDistance(currentOrder,routeCurrentPosition),candidate=routeOptimizeShorter(currentOrder,routeCurrentPosition),candidateDistance=routeSequenceDistance(candidate,routeCurrentPosition);
  const accepted=candidateDistance<=currentDistance+1;
  const optimized=accepted?candidate:currentOrder;
  activeRoute.stops=done.concat(optimized);activeRoute.start=routeCurrentPosition;activeRoute.geometry=[];activeRoute.currentLeg=null;activeRoute.currentLegFor=null;activeRoute.currentLegGeometry=null;routeNavLeg=null;activeRoute.instructions=[];routeLastInstruction=-1;
  routeSelectedId=optimized[0]?.id||null;routeSave();routeRender();routeDraw();
  if(routeNavigating&&optimized[0]){routeFollowMap=true;await routeFetchNavigationLeg(optimized[0]);routeUpdateGuidance();}
  alert(accepted?"Rota reotimizada. Os números das paradas foram preservados.":"A sequência atual já é igual ou mais curta pela distância estimada. Ela foi mantida.");
 }catch(error){alert(error.message||String(error));}
}
$("openRoutePlanner")?.addEventListener("click",routePrepare);
$("closeRouteScreen")?.addEventListener("click",()=>{routePauseNavigation();routeExitFullscreen();routeStopGPS();$("routeScreen").classList.add("hidden");document.querySelector("main").classList.remove("hidden");});
$("routeStartNavigation")?.addEventListener("click",routeStartNavigation);
routeInstallMapControls();
routeInstallStopCardSheet();
$("routeStopNavigation")?.addEventListener("click",routePauseNavigation);
$("routeDelivered")?.addEventListener("click",()=>routeMark("delivered"));
$("routeFailed")?.addEventListener("click",()=>routeMark("failed"));
$("routeNext")?.addEventListener("click",async()=>{const pending=routePending(),current=routeCurrentStop(),index=pending.findIndex(s=>s.id===current?.id),next=pending[index+1]||pending[0];if(!next)return;const wasNavigating=routeNavigating;routeSelectedId=next.id;routeRender();routeFocusStop(next);if(wasNavigating){$("routeInstruction").textContent="Calculando caminho para a próxima parada...";$("routeGuidanceLabel").textContent="CALCULANDO ROTA";try{await routeFetchNavigationLeg(next);routeNavigating=true;routeFollowMap=true;routeUpdateGuidance();}catch(error){routePauseNavigation();alert(error.message||String(error));}}});
$("rebuildRoute")?.addEventListener("click",routeReoptimize);
$("finishRoute")?.addEventListener("click",()=>{if(!activeRoute)return;if(!confirm("Finalizar esta rota? O histórico ficará salvo neste aparelho."))return;activeRoute.finishedAt=new Date().toISOString();try{const historyItems=JSON.parse(localStorage.getItem(ROUTE_HISTORY_KEY)||"[]");historyItems.unshift({id:activeRoute.createdAt||String(Date.now()),createdAt:activeRoute.createdAt,finishedAt:activeRoute.finishedAt,stops:activeRoute.stops.map(s=>({address:s.address,packages:s.packages,status:s.status,neighborhood:s.neighborhood})),total:activeRoute.stops.length,delivered:activeRoute.stops.filter(s=>s.status==="delivered").length,failed:activeRoute.stops.filter(s=>s.status==="failed").length});localStorage.setItem(ROUTE_HISTORY_KEY,JSON.stringify(historyItems.slice(0,50)));}catch(e){console.warn("Não foi possível salvar o histórico",e);}routeSave();routePauseNavigation();routeStopGPS();const clear=confirm("Rota finalizada. Deseja também LIMPAR a relação de paradas deste aparelho?\n\nOK = limpar paradas e rota atual.\nCancelar = manter a relação salva.\n\nO histórico permanecerá salvo.");if(clear){stops=[];localStorage.setItem("shopeeRouteStops",JSON.stringify(stops));localStorage.removeItem(ACTIVE_ROUTE_KEY);activeRoute=null;routeSelectedId=null;render();$("routeScreen").classList.add("hidden");document.querySelector("main").classList.remove("hidden");routeExitFullscreen();}else{$("routeTitle").textContent="Rota finalizada";$("routeDelivered").disabled=true;$("routeFailed").disabled=true;$("routeNext").disabled=true;}});
window.addEventListener("online",()=>{if(activeRoute){$("routeConnection").textContent="Online";if(!activeRoute.geometry?.length)routeFetchRoadLine();}});
window.addEventListener("offline",()=>{if(activeRoute)$("routeConnection").textContent="Offline — dados salvos";});
$("openRoutePlanner")?.toggleAttribute("disabled",stops.length===0);

render();routeRenderSavedPlans();
// Atualiza a interface quando outro celular altera a rota compartilhada.
window.addEventListener("shopee-route-sync-apply",event=>{
 const data=event.detail||{};
 if(Array.isArray(data.stops))stops=data.stops;
 activeRoute=data.activeRoute||null;
 routeSelectedId=activeRoute?.stops?.find(s=>s.status==="pending")?.id||null;
 render();
 if(activeRoute){routeRender();if(routeMap)routeDraw();}
});
