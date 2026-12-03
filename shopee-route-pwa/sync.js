/* Shopee Route — sincronização autenticada pela sessão do Gama Drive. */
(()=>{
 "use strict";
 const API="https://gama-admin.vercel.app/api/client";
 const FIREBASE_API_KEY="AIzaSyCIcfhVNB8_feV77PGZO1LkEGiVHCLeWL0";
 const AUTH_KEY="shopeeRouteAuth";
 const LICENSE_KEY="shopeeRouteLicense";
 const KEYS={stops:"shopeeRouteStops",active:"shopeeRouteActivePlan",history:"shopeeRouteHistory"};
 const $=id=>document.getElementById(id);
 let idToken="",licenseKey="",baseState=null,version=0,ready=false,initialized=false,booting=false,guard=false,busy=false,timer=null,pollTimer=null;
 const status=(label,message,bad=false)=>{
  if($("syncStatus"))$("syncStatus").textContent=label;
  if($("syncMessage")){$("syncMessage").textContent=message;$("syncMessage").classList.toggle("bad",bad);}
 };
 const parse=(key,fallback)=>{try{const value=JSON.parse(localStorage.getItem(key)||"null");return value===null?fallback:value;}catch(_){return fallback;}};
 const copy=value=>JSON.parse(JSON.stringify(value));
 const equal=(a,b)=>JSON.stringify(a??null)===JSON.stringify(b??null);
 const strip=value=>{if(!value||typeof value!=="object")return value;const out={...value};delete out._syncUpdatedAt;return out;};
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
 async function post(action,data={},token=""){
  const headers={"Content-Type":"application/json"};
  if(token)headers.Authorization="Bearer "+token;
  const response=await fetch(API,{method:"POST",headers,body:JSON.stringify({action,data})});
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
 async function api(action,data={}){
  if(!idToken)await refreshToken();
  try{return await post(action,{...data,licenseKey},idToken);}
  catch(error){
   if(/401|autenticação|token|sessão/i.test(error.message)){
    await refreshToken();return post(action,{...data,licenseKey},idToken);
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
 async function pushState(state,baseVersion){
  return api("syncShopeeRoute",{operation:"put",state,baseVersion});
 }
 async function push(){
  if(!ready||busy||!navigator.onLine)return;
  busy=true;
  try{
   let mine=merge(baseState||empty(),pack(),baseState||empty());
   if(equal(mine,baseState||empty())){status("Sincronizado","Não há alterações pendentes para enviar.");return;}
   for(let attempt=0;attempt<4;attempt++){
    const result=await pushState(mine,version);
    if(result.conflict){
     const remote=result.state||empty();
     const merged=merge(baseState||empty(),mine,remote);
     baseState=remote;version=Number(result.version)||0;mine=merged;
     continue;
    }
    version=Number(result.version)||version+1;
    baseState=copy(mine);
    if(!equal(pack(),mine))apply(mine);
    status("Sincronizado","Rotas, pacotes e progresso salvos na sua conta Gama Drive.");
    return;
   }
   status("Sincronização pendente","Houve muitas alterações simultâneas. Tente novamente em alguns segundos.",true);
  }catch(error){status("Falha na sincronização",error.message||String(error),true);}
  finally{busy=false;}
 }
 async function pull(){
  if(!ready||busy||!navigator.onLine)return;
  busy=true;
  try{
   const remote=await getRemote();
   const mine=pack();
   if(remote.version!==version){
    const merged=merge(baseState||empty(),mine,remote.state||empty());
    baseState=copy(remote.state||empty());version=remote.version;
    if(!equal(merged,mine))apply(merged);
    if(!equal(merged,remote.state||empty()))await pushStateLoop(merged);
    else status("Sincronizado","Atualizações recebidas do outro celular.");
   }else{
    const pending=merge(baseState||empty(),mine,baseState||empty());
    if(!equal(pending,baseState||empty()))await pushStateLoop(pending);
   }
  }catch(error){status("Reconectando...",error.message||String(error),true);}
  finally{busy=false;}
 }
 async function pushStateLoop(state){
  let mine=state;
  for(let attempt=0;attempt<4;attempt++){
   const result=await pushState(mine,version);
   if(result.conflict){
    const remote=result.state||empty();
    mine=merge(baseState||empty(),mine,remote);
    baseState=remote;version=Number(result.version)||0;continue;
   }
   version=Number(result.version)||version+1;baseState=copy(mine);
   if(!equal(pack(),mine))apply(mine);
   status("Sincronizado","Alterações dos dois celulares foram mescladas.");
   return;
  }
  throw new Error("Muitas alterações simultâneas. Tente novamente.");
 }
 function queue(){
  if(!ready||guard)return;
  clearTimeout(timer);timer=setTimeout(push,450);
 }
 function hookStorage(){
  const originalSet=Storage.prototype.setItem,originalRemove=Storage.prototype.removeItem;
  Storage.prototype.setItem=function(key,value){
   originalSet.call(this,key,value);
   if(this===localStorage&&Object.values(KEYS).includes(key))queue();
  };
  Storage.prototype.removeItem=function(key){
   originalRemove.call(this,key);
   if(this===localStorage&&Object.values(KEYS).includes(key))queue();
  };
  addEventListener("online",async()=>{status("Reconectando...","Internet voltou. Atualizando a rota.");if(initialized){await pull();await push();}else boot();});
  addEventListener("offline",()=>status("Offline","As alterações ficam salvas neste aparelho e serão sincronizadas quando a internet voltar."));
 }
 async function boot(){
  if(booting||initialized)return;
  booting=true;
  try{
   await authenticate();
   window.dispatchEvent(new Event("shopee-route-auth-ready"));
   const local=pack(),remote=await getRemote();
   baseState=copy(remote.state||empty());version=remote.version;
   const merged=merge(empty(),local,remote.state||empty());
   if(!equal(merged,remote.state||empty()))apply(merged);
   if(!equal(merged,remote.state||empty()))await pushStateLoop(merged);
   else status("Sincronizado","Conta Gama Drive conectada. A rota será atualizada nos dois celulares.");
   initialized=true;
   if(!pollTimer)pollTimer=setInterval(pull,4500);
  }catch(error){
   status("Aguardando conexão",error.message||"Abra o Shopee Route pelo Gama Drive.",true);
  }finally{booting=false;}
 }
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",boot);
 else boot();
})();