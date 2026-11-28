const HEADERS = ["AT ID","Sequence","Stop","SPX TN","Destination Address","Bairro","City","Zipcode/Postal code","Latitude","Longitude"];
const $ = id => document.getElementById(id);
let stops = JSON.parse(localStorage.getItem("shopeeRouteStops") || "[]");
let pendingCandidate = null;
let selectedGoogleCandidate = null;
const GOOGLE_KEY_STORAGE="shopeeRouteGoogleMapsKey";
let googleAutocomplete = null;
let googleLoaderPromise = null;

function googleKey(){return localStorage.getItem(GOOGLE_KEY_STORAGE)||"";}
function setGoogleStatus(message,bad=false){
  const el=$("googleKeyStatus");if(!el)return;
  el.textContent=message;el.classList.toggle("bad",bad);
}
async function loadGooglePlaces(key){
  if(googleLoaderPromise&&window.google?.maps?.importLibrary)return googleLoaderPromise;
  googleLoaderPromise=new Promise((resolve,reject)=>{
    if(window.google?.maps?.importLibrary){resolve();return;}
    const old=document.getElementById("googleMapsScript");if(old)old.remove();
    const script=document.createElement("script");script.id="googleMapsScript";
    script.src="https://maps.googleapis.com/maps/api/js?key="+encodeURIComponent(key)+"&v=weekly&loading=async";
    script.async=true;script.defer=true;
    script.onload=resolve;script.onerror=()=>reject(new Error("Não foi possível carregar o Google Maps. Confira a chave, as APIs ativadas e as restrições."));
    document.head.appendChild(script);
  });
  return googleLoaderPromise;
}
function googleAddressData(components){
  const find=type=>components?.find(c=>c.types?.includes(type))?.longText||"";
  return {
    number:find("street_number"),street:find("route"),
    neighborhood:find("sublocality_level_1")||find("neighborhood")||find("sublocality")||find("sublocality_level_2")||find("sublocality_level_3"),
    city:find("locality")||find("administrative_area_level_2")||find("postal_town"),
    state:find("administrative_area_level_1"),country:find("country"),postal:find("postal_code")
  };
}
async function initializeGooglePlaces(){
  const key=googleKey();if(!key)return;
  try{
    await loadGooglePlaces(key);
    const places=await google.maps.importLibrary("places");
    const mount=$("googlePlaceMount");if(!mount)return;
    mount.replaceChildren();
    const input=document.createElement("input");
    input.type="search";
    input.id="googleAddressSearch";
    input.placeholder="Digite rua, número ou local em Anápolis";
    input.autocomplete="off";
    input.setAttribute("aria-label","Buscar endereço no Google Maps");
    const results=document.createElement("div");
    results.id="googleAddressResults";
    results.className="google-address-results";
    mount.append(input,results);
    let requestId=0;
    let debounce=null;
    let sessionToken=new places.AutocompleteSessionToken();
    const hideResults=()=>{results.replaceChildren();results.classList.remove("visible");};
    const showGoogleError=error=>{
      hideResults();
      const message=error?.message||String(error||"Erro desconhecido");
      setGoogleStatus("Falha na busca do Google Maps: "+message,true);
    };
    input.addEventListener("input",()=>{
      selectedGoogleCandidate=null;
      const value=input.value.trim();
      const thisRequest=++requestId;
      clearTimeout(debounce);
      if(value.length<3){hideResults();return;}
      debounce=setTimeout(async()=>{
        try{
          setGoogleStatus("Buscando endereços no Google Maps...");
          const response=await places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
            input:value,
            includedRegionCodes:["br"],
            locationBias:{center:{lat:-16.3281,lng:-48.9530},radius:25000},
            sessionToken
          });
          if(thisRequest!==requestId)return;
          hideResults();
          const suggestions=response.suggestions||[];
          if(!suggestions.length){
            setGoogleStatus("O Google Maps não encontrou sugestões para esse texto.",true);
            return;
          }
          suggestions.forEach(suggestion=>{
            const prediction=suggestion.placePrediction;
            if(!prediction)return;
            const option=document.createElement("button");
            option.type="button";
            option.className="google-address-option";
            option.textContent=prediction.text?.toString()||"Endereço sugerido pelo Google";
            option.addEventListener("click",async()=>{
              try{
                input.value=prediction.text?.toString()||value;
                hideResults();
                setGoogleStatus("Carregando endereço do Google Maps...");
                const place=prediction.toPlace();
                await place.fetchFields({fields:["formattedAddress","addressComponents","location","displayName"]});
                const data=googleAddressData(place.addressComponents||[]);
                const state=normalize(data.state),country=normalize(data.country),city=normalize(data.city);
                if(!city.includes("anapolis")||!state.includes("goias")||!country.includes("brasil")){
                  selectedGoogleCandidate=null;
                  setGoogleStatus("O resultado não pertence a Anápolis-GO. Escolha um endereço dentro do município.",true);
                  return;
                }
                const formatted=place.formattedAddress||prediction.text?.toString()||value;
                $("address").value=formatted;
                $("neighborhood").value=data.neighborhood||"";
                $("address").dispatchEvent(new Event("change",{bubbles:true}));
                $("neighborhood").dispatchEvent(new Event("change",{bubbles:true}));
                selectedGoogleCandidate={
                  _google:true,display_name:formatted,
                  _postal:data.postal||"",
                  _lat:place.location?.lat?.()??"",
                  _lng:place.location?.lng?.()??"",
                  _neighborhood:data.neighborhood||"",
                  _houseNumberVerified:!!data.number,
                  _requestedHouseNumber:data.number||""
                };
                sessionToken=new places.AutocompleteSessionToken();
                setGoogleStatus("Endereço selecionado pelo Google Maps. Agora toque em Verificar endereço.");
              }catch(error){showGoogleError(error);}
            });
            results.appendChild(option);
          });
          results.classList.add("visible");
          setGoogleStatus("Selecione uma das sugestões do Google Maps.");
        }catch(error){if(thisRequest===requestId)showGoogleError(error);}
      },300);
    });
    input.addEventListener("keydown",event=>{
      if(event.key==="Escape")hideResults();
      if(event.key==="Enter"&&results.classList.contains("visible")){
        const first=results.querySelector("button");
        if(first){event.preventDefault();first.click();}
      }
    });
    document.addEventListener("click",event=>{
      if(!mount.contains(event.target))hideResults();
    });
    setGoogleStatus("Google Maps carregado. Digite pelo menos 3 letras para buscar.");
  }catch(error){setGoogleStatus("Falha ao iniciar Google Maps: "+(error.message||error),true);}
}
$("saveGoogleKey")?.addEventListener("click",()=>{
  const value=$("googleMapsKey").value.trim();
  if(!value){setGoogleStatus("Cole a chave de API antes de salvar.",true);return;}
  localStorage.setItem(GOOGLE_KEY_STORAGE,value);googleLoaderPromise=null;selectedGoogleCandidate=null;
  initializeGooglePlaces();
});
if($("googleMapsKey"))$("googleMapsKey").value=googleKey();
if(googleKey())initializeGooglePlaces();

// Se o usuário editar manualmente os campos após escolher uma sugestão,
// descarta os dados vinculados à seleção para evitar CEP/coordenadas desatualizados.
$("address")?.addEventListener("input",()=>{selectedGoogleCandidate=null;});
$("neighborhood")?.addEventListener("input",()=>{selectedGoogleCandidate=null;});

function save(){ localStorage.setItem("shopeeRouteStops", JSON.stringify(stops)); render(); }
function normalizeAddress(value){
  return (value||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase()
    .replace(/[.,;#]/g," ").replace(/\s+/g," ").trim();
}
function groupStops(){
  const map=new Map();
  stops.forEach(s=>{
    const key=normalizeAddress(s.address);
    if(!key)return;
    if(!map.has(key))map.set(key,{...s,stopNumbers:[],items:[]});
    const g=map.get(key);if(s.stop!==undefined&&s.stop!==null&&String(s.stop).trim())g.stopNumbers.push(String(s.stop));g.items.push(s);
  });
  return [...map.values()].sort((a,b)=>{
    const an=Number(a.stopNumbers[0]),bn=Number(b.stopNumbers[0]);
    return (Number.isFinite(an)?an:999999)-(Number.isFinite(bn)?bn:999999);
  });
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
    const originalStops=group.stopNumbers.join(" / ");
    values[2]=`${originalStops||"Parada não informada"} (${group.items.length} ${group.items.length===1?"pacote":"pacotes"})`;
    values[3]=combined(3);
    values[4]=group.address||firstValue(4);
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
    const sub=document.createElement("p");sub.className="subline";sub.textContent=`Pacotes: ${g.items.length} • Parada(s) Shopee: ${g.stopNumbers.length?g.stopNumbers.join(", "):"não informada(s)"}`;
    info.append(title,desc,sub);
    if(g.items.length>1){const tag=document.createElement("span");tag.className="group-tag";tag.textContent=`${g.items.length} pacotes agrupados nesta parada`;info.append(tag);}
    const del=document.createElement("button"); del.className="remove"; del.type="button"; del.textContent="Remover grupo"; del.setAttribute("aria-label",`Remover grupo ${g.address}`);
    del.onclick=()=>{const key=normalizeAddress(g.address);stops=stops.filter(s=>normalizeAddress(s.address)!==key);save();};
    el.append(num,info,del); $("stopsList").append(el);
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
async function lookupAddress(){
  if(!selectedGoogleCandidate){
    throw new Error("Busque o endereço no campo do Google Maps e selecione uma sugestão antes de verificar.");
  }
  return selectedGoogleCandidate;
}

$("importButton").onclick=async()=>{
  const file=$("shopeeFile").files[0];
  if(!file){showImportStatus("bad","Selecione a planilha","Escolha o arquivo .xlsx exportado pela Shopee.");return;}
  const btn=$("importButton");btn.disabled=true;btn.textContent="Lendo planilha...";
  try{
    if(!window.ExcelJS)throw new Error("A biblioteca Excel não carregou. Conecte-se à internet e tente novamente.");
    const buffer=await file.arrayBuffer();const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(buffer);
    const sheet=workbook.getWorksheet("Sheet1")||workbook.worksheets[0];
    if(!sheet)throw new Error("Não encontrei uma aba com dados nessa planilha.");
    const headerRow=sheet.getRow(1);
    const headers=HEADERS.map((_,i)=>String(headerRow.getCell(i+1).text||headerRow.getCell(i+1).value||"").trim());
    if(HEADERS.some((h,i)=>headers[i]!==h))throw new Error("Essa planilha não tem os 10 cabeçalhos esperados do modelo Shopee. Confira se selecionou o arquivo correto.");
    const imported=[];
    for(let rowNo=2;rowNo<=sheet.rowCount;rowNo++){
      const row=sheet.getRow(rowNo);
      const values=HEADERS.map((_,i)=>{const cell=row.getCell(i+1);return cell.text!==undefined&&cell.text!==""?cell.text:(cell.value??"");});
      const address=String(values[4]??"").trim();if(!address)continue;
      imported.push({stop:String(values[2]??"").trim(),address,neighborhood:String(values[5]??"").trim(),city:String(values[6]??"Anápolis").trim()||"Anápolis",values});
    }
    if(!imported.length)throw new Error("Não encontrei nenhuma linha com Destination Address preenchido.");
    const unique= new Set(imported.map(p=>normalizeAddress(p.address))).size;
    if(!confirm(`A planilha contém ${imported.length} pacotes e ${unique} endereços únicos. Isso substituirá a rota atual. Continuar?`))return;
    stops=imported;save();
    showImportStatus("good","Planilha importada",`${imported.length} pacotes carregados e agrupados em ${unique} paradas únicas. Os endereços repetidos foram reunidos, mesmo quando os números de parada Shopee aparecem em linhas diferentes.`);
  }catch(err){showImportStatus("bad","Falha ao importar planilha",err.message||"Não foi possível ler o arquivo.");}
  finally{btn.disabled=false;btn.textContent="Importar e agrupar pacotes";}
};
$("stopForm").addEventListener("submit",async e=>{
  e.preventDefault();
  const stop=$("stopNumber").value.trim(), address=$("address").value.trim(), neighborhood=$("neighborhood").value.trim();
  if(!stop||!address)return;
  if(stops.some(s=>String(s.stop)===stop)){showValidation("bad","Número já cadastrado","Já existe um registro com esse número de parada. Escolha outro número.");return;}
  $("validateButton").disabled=true;$("validateButton").textContent="Verificando...";$("validationBox").classList.add("hidden");
  try{
    const candidate=await lookupAddress(address,neighborhood);
    if(!candidate){showValidation("bad","Endereço não confirmado em Anápolis","Não encontrei um resultado que confirme simultaneamente Anápolis, Goiás e Brasil. Não vou cadastrar um endereço de outro município. Confira o logradouro e o bairro e tente novamente.");return;}
    pendingCandidate={stop,address,neighborhood,candidate};
    selectedGoogleCandidate=null;
    const box=$("validationBox");box.className="validation good";box.replaceChildren();
    const strong=document.createElement("strong");strong.textContent=candidate._requestedHouseNumber&&!candidate._houseNumberVerified?"Rua localizada, mas número não confirmado":"Confirme se este é o endereço correto";
    const p=document.createElement("p");p.textContent=candidate.display_name;
    const q=document.createElement("p");q.textContent=candidate._requestedHouseNumber&&!candidate._houseNumberVerified?`Você informou o número ${candidate._requestedHouseNumber}, mas o mapa não confirmou esse número. Confira manualmente se o imóvel é o correto antes de adicionar.`:"Resultado localizado em Anápolis-GO. Confira o número, a rua e o bairro antes de confirmar.";
    const yes=document.createElement("button");yes.className="confirm";yes.textContent="Confirmar e adicionar pacote";yes.onclick=confirmStop;
    const no=document.createElement("button");no.className="cancel";no.textContent="Não é esse endereço";no.onclick=()=>{pendingCandidate=null;box.classList.add("hidden");};
    box.append(strong,p,q,yes,no);
  }catch(err){showValidation("bad","Não foi possível verificar",err.message||"Verifique sua conexão e tente novamente.");}
  finally{$("validateButton").disabled=false;$("validateButton").textContent="Verificar endereço";}
});
function confirmStop(){
  if(!pendingCandidate)return;
  const {stop,address,neighborhood}=pendingCandidate;
  const {candidate}=pendingCandidate;
  const finalAddress=candidate._google?address:(candidate._requestedHouseNumber&&candidate._houseNumberVerified?address:address);
  const finalNeighborhood=candidate._neighborhood||neighborhood;
  const values=["","",stop,"",finalAddress,finalNeighborhood,"Anápolis",candidate._postal||"",candidate._lat??"",candidate._lng??""];
  stops.push({stop,address:finalAddress,neighborhood:finalNeighborhood,city:"Anápolis",values});
  pendingCandidate=null;$("validationBox").classList.add("hidden");$("stopForm").reset();save();$("stopNumber").focus();
}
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
render();