/* Shopee Route — sincronização autenticada pela sessão do Gama Drive. */
(()=>{
 "use strict";
 const API="https://gama-admin.vercel.app/api/client";
 const FIREBASE_API_KEY="AIzaSyCIcfhVNB8_feV77PGZO1LkEGiVHCLeWL0";
 const AUTH_KEY="shopeeRouteAuth";
 const LICENSE_KEY="shopeeRouteLicense";
 const PENDING_KEY="shopeeRouteSyncPending";
 const KEYS={stops:"shopeeRouteStops",active:"shopeeRouteActivePlan",history:"shopeeRouteHistory"};
 const $=id=>document.getElementById(id);
 let idToken="",licenseKey="",baseState=null,version=0,ready=false,initialized=false,booting=false,bootDone=false,guard=false,busy=false,flushRunning=false,changeCounter=0,timer=null,pollTimer=null;
 const status=(label,message,bad=false)=>{
  if($("syncStatus"))$("syncStatus").textContent=label;
  if($("syncMessage")){$("syncMessage").textContent=message;$("syncMessage").classList.toggle("bad",bad);}
 };
 /* O botão de salvar no topo (ao lado de "Monte sua rota.") é o único botão de salvar na nuvem. */
 const setSaveDisabled=disabled=>{
  const hero=$("saveCloudHeroButton");if(hero)hero.disabled=disabled;
 };
 /* O botão mostra o andamento do salvamento no próprio rótulo, porque não há mais caixa da nuvem na tela. */
 const setHeroLabel=text=>{const h=$("saveCloudHeroButton");const s=h&&h.querySelector("span");if(s)s.textContent=text;};
 const parse=(key,fallback)=>{try{const value=JSON.parse(localStorage.getItem(key)||"null");return value===null?fallback:value;}catch(_){return fallback;}};
 const copy=value=>JSON.parse(JSON.stringify(value));
 const equal=(a,b)=>JSON.stringify(a??null)===JSON.stringify(b??null);
 const strip=value=>{if(!value||typeof value!=="object")return value;const out={...value};delete out._syncUpdatedAt;return out;};
 const stripDeep=value=>{
  if(Array.isArray(value))return value.map(stripDeep);
  if(!value||typeof value!=="object")return value;
  const out={};
  for(const [key,item] of Object.entries(value)){if(key!=="_syncUpdatedAt")out[key]=stripDeep(item);}
  return out;
 };
 const mapHasChanges=(a,b)=>{
  const ids=new Set([...Object.keys(a||{}),...Object.keys(b||{})]);
  for(const id of ids){if(!equal(stripDeep(a?.[id]),stripDeep(b?.[id])))return true;}
  return false;
 };
 const empty=()=>({stops:{},activeRoute:null,history:{}});
 const pack=()=>{
  let stops=parse(KEYS.stops,[]);
  if(!Array.isArray(stops))stops=[];
  let changed=false;
  stops=stops.map(stop=>{
   if(!stop._syncId){stop={...stop,_syncId:randomKey()};changed=true;}
   return stop;
  });
  if(changed&&!guard)localStorage.setItem(KEYS.stops,JSON.stringify(stops));
  const savedActive=parse(KEYS.active,null);
  const active=savedActive?.finishedAt?null:savedActive;
  const history=parse(KEYS.history,[]);
  const stopMap={};stops.forEach(stop=>stopMap[stop._syncId]=copy(stop));
  const activeRoute=active?{
   meta:Object.fromEntries(Object.entries(active).filter(([key])=>key!=="stops")),
   stops:Object.fromEntries((active.stops||[]).map(stop=>[String(stop.id),copy(stop)]))
  }:null;
  const historyMap={};(Array.isArray(history)?history:[]).forEach((item,index)=>{
   const id=String(item.id||item.finishedAt||item.createdAt||index);
   historyMap[id]=copy(item);
  });
  return {stops:stopMap,activeRoute,history:historyMap};
 };
 function randomKey(){
  const bytes=new Uint8Array(18);crypto.getRandomValues(bytes);
  return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
 }
 const values=map=>Object.values(map||{}).filter(item=>item&&!item._deleted).map(item=>{
  const out={...item};delete out._syncUpdatedAt;return out;
 });
 function mergeMap(base,local,remote){
  const out={...(remote||{})};
  const ids=new Set([...Object.keys(base||{}),...Object.keys(local||{}),...Object.keys(remote||{})]);
  for(const id of ids){
   const before=base?.[id],mine=local?.[id],theirs=remote?.[id];
   if(equal(strip(before),strip(mine)))continue;
   if(!mine){out[id]={_deleted:true,_syncUpdatedAt:Date.now()};continue;}
   const mineStamp=Number(mine._syncUpdatedAt)||Date.now();
   const theirStamp=Number(theirs?._syncUpdatedAt)||0;
   if(!theirs||!equal(strip(before),strip(theirs))||mineStamp>=theirStamp)out[id]={...copy(mine),_syncUpdatedAt:mineStamp};
  }
  return out;
 }
 function merge(base,local,remote){
  const out={
   stops:mergeMap(base?.stops,local.stops,remote?.stops),
   history:mergeMap(base?.history,local.history,remote?.history),
   activeRoute:null
  };
  const before=base?.activeRoute||null,mine=local.activeRoute||null,theirs=remote?.activeRoute||null;
  if(!mine)out.activeRoute=(before&&theirs&&equal(before,theirs))?null:theirs;
  else if(!theirs)out.activeRoute=mine;
  else if(!before)out.activeRoute=theirs;
  else if(before.meta?.createdAt!==mine.meta?.createdAt)out.activeRoute=mine;
  else{
   const meta={...(theirs.meta||{})};
   for(const [key,value] of Object.entries(mine.meta||{})){
    if(!equal(before.meta?.[key],value))meta[key]=copy(value);
   }
   out.activeRoute={meta,stops:mergeMap(before.stops||{},mine.stops||{},theirs.stops||{})};
  }
  return out;
 }
 function unpack(state){
  return {
   stops:values(state?.stops),
   activeRoute:state?.activeRoute?.meta?{...state.activeRoute.meta,stops:values(state.activeRoute.stops)}:null,
   history:values(state?.history)
  };
 }
 function applyDeletions(state){
  const out=copy(state||empty());
  const ids=parse("shopeeRouteDeletedStops",[]);
  if(!out.stops||typeof out.stops!=="object")out.stops={};
  for(const id of new Set(Array.isArray(ids)?ids.map(String):[])){
   if(out.stops[id]&&!out.stops[id]._deleted)out.stops[id]={_deleted:true,_syncUpdatedAt:Date.now()};
  }
  return out;
 }
 function apply(state){
  const local=unpack(state);guard=true;
  try{
   localStorage.setItem(KEYS.stops,JSON.stringify(local.stops));
   if(local.activeRoute)localStorage.setItem(KEYS.active,JSON.stringify(local.activeRoute));
   else localStorage.removeItem(KEYS.active);
   localStorage.setItem(KEYS.history,JSON.stringify(local.history));
  }finally{guard=false;}
  window.dispatchEvent(new CustomEvent("shopee-route-sync-apply",{detail:local}));
 }
 async function post(action,data={},token="",keepalive=false){
  const headers={"Content-Type":"application/json"};
  if(token)headers.Authorization="Bearer "+token;
  const requestBody=JSON.stringify({action,data});
  const useKeepalive=!!keepalive&&new TextEncoder().encode(requestBody).length<=40000;
  const response=await fetch(API,{method:"POST",headers,body:requestBody,keepalive:useKeepalive});
  const body=await response.json().catch(()=>({}));
  if(!response.ok||body.error)throw new Error(body.error||("Servidor respondeu "+response.status+"."));
  return body.result||{};
 }
 async function exchangeCustomToken(customToken){
  const response=await fetch("https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key="+FIREBASE_API_KEY,{
   method:"POST",headers:{"Content-Type":"application/json"},
   body:JSON.stringify({token:customToken,returnSecureToken:true})
  });
  const body=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(body.error?.message||"Não foi possível validar o acesso do Gama Drive.");
  localStorage.setItem(AUTH_KEY,JSON.stringify({refreshToken:body.refreshToken,uid:body.localId}));
  return body.idToken;
 }
 async function refreshToken(){
  const saved=parse(AUTH_KEY,null);
  if(!saved?.refreshToken)throw new Error("Abra o Shopee Route pelo menu Mais do Gama Drive para conectar sua conta.");
  const response=await fetch("https://securetoken.googleapis.com/v1/token?key="+FIREBASE_API_KEY,{
   method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},
   body:"grant_type=refresh_token&refresh_token="+encodeURIComponent(saved.refreshToken)
  });
  const body=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error("Sua sessão expirou. Abra novamente pelo Gama Drive.");
  localStorage.setItem(AUTH_KEY,JSON.stringify({refreshToken:body.refresh_token||saved.refreshToken,uid:body.user_id||saved.uid}));
  idToken=body.id_token;return idToken;
 }
 async function api(action,data={},keepalive=false){
  if(!idToken)await refreshToken();
  try{return await post(action,{...data,licenseKey},idToken,keepalive);}
  catch(error){
   if(/401|autenticação|token|sessão/i.test(error.message)){
    await refreshToken();return post(action,{...data,licenseKey},idToken,keepalive);
   }
   throw error;
  }
 }
 // Ponte autenticada para usar a Geoapify sem publicar a chave no aplicativo.
 window.shopeeRouteGeoapifyRequest = data => api("geoapifyProxy", data || {});
 window.shopeeRouteGeoapifyTileUrl = async (style = "osm-bright-smooth") => {
  const result = await api("geoapifyProxyToken", {});
  if (!result.token) throw new Error("O servidor não liberou o acesso ao mapa Geoapify.");
  return API + "?geoapifyTile=1&style=" + encodeURIComponent(style) + "&token=" + encodeURIComponent(result.token) + "&z={z}&x={x}&y={y}";
 };
 async function redeemHandoff(){
  const params=new URLSearchParams(location.hash.replace(/^#/,""));
  const code=params.get("gama");
  if(!code)return false;
  status("Conectando...","Validando o acesso enviado pelo Gama Drive.");
  const result=await post("redeemShopeeRouteHandoff",{code});
  if(!result.customToken||!result.licenseKey)throw new Error("O Gama Drive não confirmou o acesso.");
  licenseKey=result.licenseKey;localStorage.setItem(LICENSE_KEY,licenseKey);
  idToken=await exchangeCustomToken(result.customToken);
  history.replaceState(null,"",location.pathname+location.search);
  return true;
 }
 async function authenticate(){
  const hasHandoff=await redeemHandoff();
  if(!hasHandoff){
   licenseKey=localStorage.getItem(LICENSE_KEY)||"";
   await refreshToken();
  }
  if(!licenseKey)throw new Error("Abra o Shopee Route pelo menu Mais do Gama Drive para conectar sua licença.");
  ready=true;
 }
 async function getRemote(){
  const result=await api("syncShopeeRoute",{operation:"get"});
  return {state:result.state||empty(),version:Number(result.version)||0};
 }
 async function pushState(state,baseVersion,keepalive=false){
  return api("syncShopeeRoute",{operation:"put",state,baseVersion},keepalive);
 }
 async function saveToCloud(){
  if(busy)return;
  if(!initialized||!ready){
   status("Aguardando conta","Entre no Shopee Route pelo Gama Drive antes de salvar.",true);
   return;
  }
  if(!navigator.onLine){
   status("Sem conexão","Conecte-se à internet para salvar a cópia na nuvem.",true);
   return;
  }
  busy=true;setSaveDisabled(true);setHeroLabel("Salvando");
  const startCounter=changeCounter;
  let saved=false;
  status("Salvando...","Enviando uma cópia completa deste aparelho para sua conta Gama Drive.");
  try{
   const state=applyDeletions(pack());
   const result=await pushState(state,version,false);
   version=Number(result.version)||version+1;baseState=copy(state);
   if(changeCounter===startCounter){
    localStorage.removeItem(PENDING_KEY);localStorage.removeItem("shopeeRouteDeletedStops");
    saved=true;
    status("Salvo na nuvem","Cópia atualizada. Ao entrar em outro aparelho, esta versão será carregada.");
    setHeroLabel("Salvo ✓");setTimeout(()=>setHeroLabel("Salvar"),2500);
   }else{
    localStorage.setItem(PENDING_KEY,"1");
    status("Alterações pendentes","A cópia foi enviada, mas houve novas alterações durante o envio. Elas serão sincronizadas em seguida.");
   }
  }catch(error){
   const conflict=/conflito|versão|version|alterad|desatualiz/i.test(error.message||"");
   status(conflict?"Nuvem alterada":"Não foi possível salvar",
    conflict?"A cópia da nuvem mudou desde seu último acesso. Entre novamente para carregar a versão atual antes de salvar. Nenhum dado foi sobrescrito.":(error.message||"Verifique a conexão e tente novamente."),
    true);
  }finally{
   busy=false;setSaveDisabled(!initialized||!navigator.onLine);
   if(!saved)setHeroLabel("Salvar");
  }
 }
 async function boot(){
  if(booting||initialized)return;
  booting=true;
  try{
   await authenticate();
   window.dispatchEvent(new Event("shopee-route-auth-ready"));
   const remote=await getRemote();
   const cloud=remote.state||empty();
   version=remote.version;baseState=copy(cloud);
   const localSnapshot=pack();
   const hasLocalData=Object.keys(localSnapshot.stops||{}).length>0||Object.keys(localSnapshot.history||{}).length>0||!!localSnapshot.activeRoute;
   const hasCloudData=remote.version>0||Object.keys(cloud.stops||{}).length>0||Object.keys(cloud.history||{}).length>0||!!cloud.activeRoute;
   const hasPending=!!localStorage.getItem(PENDING_KEY);
   const deletedIds=parse("shopeeRouteDeletedStops",[]);
   const deletionCount=Array.isArray(deletedIds)?new Set(deletedIds.map(String)).size:0;
   if(hasLocalData){
    const merged=merge(empty(),localSnapshot,cloud);
    if(localSnapshot.activeRoute)merged.activeRoute=copy(localSnapshot.activeRoute);
    const finalState=applyDeletions(merged);
    const needsPush=mapHasChanges(finalState.stops,cloud.stops)||mapHasChanges(finalState.history,cloud.history)||!equal(stripDeep(finalState.activeRoute),stripDeep(cloud.activeRoute))||deletionCount>0;
    apply(finalState);
    if(needsPush||hasPending)localStorage.setItem(PENDING_KEY,"1");
    else localStorage.removeItem(PENDING_KEY);
    status(needsPush?"Sincronizando alterações pendentes":"Dados carregados",needsPush?"As alterações locais e as exclusões serão enviadas à nuvem.":"Os dados locais correspondem à cópia da nuvem.");
   }else if(hasPending){
    apply(applyDeletions(cloud));
    status("Sincronizando alterações pendentes","As exclusões pendentes serão enviadas à nuvem.");
   }else if(hasCloudData){
    apply(cloud);
    status("Dados da nuvem carregados","Esta é a cópia salva na sua conta Gama Drive. Alterações locais são sincronizadas automaticamente.");
   }else{
    status("Conta conectada","Ainda não há dados salvos na nuvem. Os dados deste aparelho foram mantidos; toque em Salvar na nuvem para criar a primeira cópia.");
   }
   initialized=true;bootDone=true;
   setSaveDisabled(!navigator.onLine);
   if(localStorage.getItem(PENDING_KEY))autoSync();
  }catch(error){
   status("Aguardando conexão",error.message||"Abra o Shopee Route pelo Gama Drive.",true);
  }finally{booting=false;}
 }
 let autoTimer=null,autoRunning=false,autoAgain=false;
 async function autoSync(){
  if(!bootDone||!initialized||!ready||!navigator.onLine)return;
  if(!localStorage.getItem(PENDING_KEY))return;
  if(autoRunning){autoAgain=true;return;}
  autoRunning=true;
  try{
   do{
    autoAgain=false;
    const startCounter=changeCounter;
    const remote=await getRemote();
    const merged=merge(baseState||empty(),pack(),remote.state||empty());
    const finalState=applyDeletions(merged);
    const result=await pushState(finalState,remote.version,false);
    version=Number(result.version)||remote.version+1;
    baseState=copy(finalState);
    if(changeCounter===startCounter){
     localStorage.removeItem(PENDING_KEY);localStorage.removeItem("shopeeRouteDeletedStops");
     status("Sincronizado","Histórico e alterações da rota salvos automaticamente neste aparelho e na nuvem.");
    }else{
     localStorage.setItem(PENDING_KEY,"1");autoAgain=true;
    }
   }while(autoAgain&&navigator.onLine);
  }catch(error){
   status("Sincronização pendente","Os dados continuam salvos neste aparelho. A nuvem será atualizada quando a conexão estiver disponível. "+(error.message||""),true);
  }finally{autoRunning=false;}
 }
 async function flushAutoSync(){
  clearTimeout(autoTimer);
  if(flushRunning||autoRunning)return;
  if(!bootDone||!initialized||!ready||!navigator.onLine)return;
  if(!localStorage.getItem(PENDING_KEY))return;
  flushRunning=true;autoRunning=true;
  try{
   const startCounter=changeCounter;
   const base=baseState||empty();
   const merged=merge(base,pack(),base);
   const finalState=applyDeletions(merged);
   const result=await pushState(finalState,version,true);
   version=Number(result.version)||version+1;
   baseState=copy(finalState);
   if(changeCounter===startCounter){
    localStorage.removeItem(PENDING_KEY);localStorage.removeItem("shopeeRouteDeletedStops");
    status("Sincronizado","As alterações pendentes foram enviadas à nuvem.");
   }else{
    localStorage.setItem(PENDING_KEY,"1");
   }
  }catch(error){
   status("Sincronização pendente","O envio de saída não foi confirmado. Os dados continuam salvos neste aparelho. "+(error.message||""),true);
  }finally{autoRunning=false;flushRunning=false;}
 }
 window.shopeeRouteSyncNow=autoSync;
 window.addEventListener("shopee-route-local-change",()=>{
  changeCounter++;
  localStorage.setItem(PENDING_KEY,"1");
  clearTimeout(autoTimer);autoTimer=setTimeout(autoSync,500);
 });
 window.addEventListener("pagehide",flushAutoSync);
 document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="hidden")flushAutoSync();});
 const heroButton=$("saveCloudHeroButton");
 if(heroButton)heroButton.addEventListener("click",saveToCloud);
 addEventListener("online",()=>{if(!initialized)boot();else{setSaveDisabled(!ready);autoSync();}});
 addEventListener("offline",()=>{
  setSaveDisabled(true);
  status("Offline","As alterações ficam neste aparelho. Para enviar à nuvem, reconecte-se e toque em Salvar na nuvem.");
 });
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",boot);
 else boot();
})();