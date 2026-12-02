/* Shopee Route: Firebase Realtime Database shared route. */
(()=>{
 "use strict";
 const CONFIG="shopeeRouteFirebaseConfig",SHARE="shopeeRouteSharedKey",K={stops:"shopeeRouteStops",active:"shopeeRouteActivePlan",history:"shopeeRouteHistory"};
 const $=id=>document.getElementById(id);let db=null,ref=null,listener=null,last=null,guard=false,timer=null,uid=null,ready=false;
 const status=(a,b,bad=false)=>{if($("syncStatus"))$("syncStatus").textContent=a;if($("syncMessage")){$("syncMessage").textContent=b;$("syncMessage").classList.toggle("bad",bad);}};
 const parse=(k,d)=>{try{return JSON.parse(localStorage.getItem(k)||"")}catch(_){return d}};
 const copy=v=>JSON.parse(JSON.stringify(v)),eq=(a,b)=>JSON.stringify(a??null)===JSON.stringify(b??null);
 const strip=v=>{if(!v||typeof v!=="object")return v;const x={...v};delete x._syncUpdatedAt;return x;};
 const key=()=>{const b=new Uint8Array(32);crypto.getRandomValues(b);return btoa(String.fromCharCode(...b)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");};
 const enc=v=>btoa(unescape(encodeURIComponent(JSON.stringify(v)))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
 const dec=v=>JSON.parse(decodeURIComponent(escape(atob(v.replace(/-/g,"+").replace(/_/g,"/")))));
 function local(){
  let stops=parse(K.stops,[]);if(!Array.isArray(stops))stops=[];let changed=false;
  stops=stops.map(s=>{if(!s._syncId){s={...s,_syncId:key()};changed=true;}return s;});
  if(changed&&!guard)localStorage.setItem(K.stops,JSON.stringify(stops));
  let active=parse(K.active,null);if(active?.finishedAt)active=null;
  const history=parse(K.history,[]);
  return {stops,activeRoute:active,history:Array.isArray(history)?history:[]};
 }
 function pack(x){
  const stops={};x.stops.forEach(s=>stops[s._syncId]=copy(s));
  const activeRoute=x.activeRoute?{meta:Object.fromEntries(Object.entries(x.activeRoute).filter(([k])=>k!=="stops")),stops:Object.fromEntries((x.activeRoute.stops||[]).map(s=>[String(s.id),copy(s)]))}:null;
  const history={};x.history.forEach((h,i)=>history[String(h.id||h.finishedAt||h.createdAt||i)]=copy(h));
  return {stops,activeRoute,history,updatedAt:Date.now()};
 }
 function mergeMap(base,local,remote){
  const out={...(remote||{})},ids=new Set([...Object.keys(base||{}),...Object.keys(local||{}),...Object.keys(remote||{})]);
  for(const id of ids){const b=base?.[id],l=local?.[id],r=remote?.[id];if(eq(strip(b),strip(l)))continue;
   if(!l){out[id]={_deleted:true,_syncUpdatedAt:Date.now()};continue;}
   const stamp=Number(l._syncUpdatedAt)||Date.now(),remoteStamp=Number(r?._syncUpdatedAt)||0;
   if(!r||!eq(strip(b),strip(r))||stamp>=remoteStamp)out[id]={...copy(l),_syncUpdatedAt:stamp};
  }return out;
 }
 function mergeMeta(base,local,remote){if(!local)return remote||null;if(!base)return local;const out={...(remote||{})};for(const [k,v] of Object.entries(local))if(k!=="stops"&&!eq(base[k],v))out[k]=copy(v);return out;}
 function merge(base,local,remote){
  const out={stops:mergeMap(base?.stops,local.stops,remote?.stops),history:mergeMap(base?.history,local.history,remote?.history),activeRoute:null,updatedAt:Date.now()};
  const b=base?.activeRoute||null,l=local.activeRoute||null,r=remote?.activeRoute||null;
  if(!l)out.activeRoute=(b&&r&&eq(b,r))?null:r;
  else if(!r||!b||b.meta?.createdAt!==l.meta?.createdAt)out.activeRoute=l;
  else out.activeRoute={meta:mergeMeta(b.meta||{},l.meta||{},r.meta||{}),stops:mergeMap(b.stops||{},l.stops||{},r.stops||{})};
  return out;
 }
 function unpack(s){
  const values=m=>Object.values(m||{}).filter(v=>v&&!v._deleted).map(v=>{const x={...v};delete x._syncUpdatedAt;return x;});
  return {stops:values(s?.stops),activeRoute:s?.activeRoute?.meta?{...s.activeRoute.meta,stops:values(s.activeRoute.stops)}:null,history:values(s?.history)};
 }
 function apply(s){
  const x=unpack(s);guard=true;try{localStorage.setItem(K.stops,JSON.stringify(x.stops));if(x.activeRoute)localStorage.setItem(K.active,JSON.stringify(x.activeRoute));else localStorage.removeItem(K.active);localStorage.setItem(K.history,JSON.stringify(x.history));}finally{guard=false;}
  last=copy(s);window.dispatchEvent(new CustomEvent("shopee-route-sync-apply",{detail:x}));
 }
 async function sdk(){
  for(const src of ["https://www.gstatic.com/firebasejs/10.12.5/firebase-app-compat.js","https://www.gstatic.com/firebasejs/10.12.5/firebase-auth-compat.js","https://www.gstatic.com/firebasejs/10.12.5/firebase-database-compat.js"]){
   if(document.querySelector('script[src="'+src+'"]'))continue;
   await new Promise((ok,no)=>{const s=document.createElement("script");s.src=src;s.onload=ok;s.onerror=()=>no(new Error("Falha ao carregar o Firebase; verifique a internet."));document.head.appendChild(s);});
  }
 }
 async function init(c){
  if(ready)return;if(!c?.apiKey||!c?.databaseURL||!c?.projectId||!c?.appId)throw Error("Configuração incompleta: confira apiKey, databaseURL, projectId e appId.");
  status("Conectando...","Autenticando este aparelho no Firebase.");await sdk();if(!firebase.apps.length)firebase.initializeApp(c);
  const auth=firebase.auth();await auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL);if(!auth.currentUser)await auth.signInAnonymously();
  uid=auth.currentUser.uid;db=firebase.database();ready=true;
 }
 function listen(k){
  if(listener&&ref)ref.off("value",listener);localStorage.setItem(SHARE,k);ref=db.ref("sharedRoutes/"+k);
  listener=snap=>{const v=snap.val();if(!v){status("Link inválido","A rota compartilhada não existe ou foi removida.",true);return;}const remote=v.state||pack({stops:[],activeRoute:null,history:[]});if(!last||!eq(last,remote)){apply(remote);status("Sincronizado","Alterações dos outros aparelhos recebidas.");}};
  ref.on("value",listener,e=>status("Erro de sincronização",e.message||String(e),true));
 }
 async function push(){
  if(!ready||!ref||guard)return;const mine=pack(local()),base=last||pack({stops:[],activeRoute:null,history:[]});
  try{const r=await ref.child("state").transaction(cur=>merge(base,mine,cur||{}),undefined,false);if(r.committed)last=copy(r.snapshot.val());}
  catch(e){status("Sincronização pendente",e.message||String(e),true);}
 }
 function queue(){if(guard||!ref)return;clearTimeout(timer);timer=setTimeout(push,250);}
 async function create(){
  const c=parse(CONFIG,null);await init(c);const k=key(),state=pack(local());status("Criando link...","Preparando a rota compartilhada.");
  await db.ref("sharedRoutes/"+k).set({createdAt:Date.now(),ownerUid:uid,state});last=copy(state);listen(k);
  const u=new URL(location.href);u.hash="sr-share="+k+"&sr-config="+enc(c);$("shareLinkOutput").value=u.toString();$("shareLinkArea").classList.remove("hidden");
  status("Compartilhado","Envie o link ao segundo celular. As alterações serão sincronizadas automaticamente.");
 }
 async function join(k,c){await init(c||parse(CONFIG,null));const s=await db.ref("sharedRoutes/"+k).once("value");if(!s.exists())throw Error("Rota não encontrada. Confira se o link está completo.");last=copy(s.val().state||pack({stops:[],activeRoute:null,history:[]}));apply(last);listen(k);status("Entrando...","Rota compartilhada carregada neste aparelho.");}
 function link(){const p=new URLSearchParams(location.hash.replace(/^#/,""));return {key:p.get("sr-share"),config:p.get("sr-config")?dec(p.get("sr-config")):null};}
 function bind(){
  const c=parse(CONFIG,null);if(c&&$("firebaseConfigInput"))$("firebaseConfigInput").value=JSON.stringify(c,null,2);
  $("saveSyncConfig")?.addEventListener("click",()=>{try{const v=JSON.parse($("firebaseConfigInput").value);if(!v.apiKey||!v.databaseURL||!v.projectId||!v.appId)throw Error("Confira apiKey, databaseURL, projectId e appId.");localStorage.setItem(CONFIG,JSON.stringify(v));status("Configuração salva","Agora gere o link para compartilhar a rota.");}catch(e){status("Configuração inválida",e.message,true);}});
  $("createShareButton")?.addEventListener("click",async()=>{const b=$("createShareButton");b.disabled=true;try{await create();}catch(e){status("Falha ao compartilhar",e.message||String(e),true);}finally{b.disabled=false;}});
  $("copyShareLink")?.addEventListener("click",async()=>{try{await navigator.clipboard.writeText($("shareLinkOutput").value);status("Link copiado","Envie o link ao segundo celular.");}catch(_){ $("shareLinkOutput").focus();$("shareLinkOutput").select();status("Copie o link","Selecione e copie o endereço.");}});
 }
 function hook(){
  const set=Storage.prototype.setItem,remove=Storage.prototype.removeItem;
  Storage.prototype.setItem=function(k,v){set.call(this,k,v);if(this===localStorage&&Object.values(K).includes(k))queue();};
  Storage.prototype.removeItem=function(k){remove.call(this,k);if(this===localStorage&&Object.values(K).includes(k))queue();};
  addEventListener("online",queue);
 }
 async function boot(){
  bind();hook();const l=link();
  if(l.key){try{if(l.config)localStorage.setItem(CONFIG,JSON.stringify(l.config));await join(l.key,l.config);}catch(e){status("Não foi possível entrar",e.message||String(e),true);}}
  else{const k=localStorage.getItem(SHARE),c=parse(CONFIG,null);if(k&&c){try{await init(c);const s=await db.ref("sharedRoutes/"+k).once("value");if(!s.exists())throw Error("O compartilhamento salvo não existe mais.");last=copy(s.val().state||pack({stops:[],activeRoute:null,history:[]}));apply(last);listen(k);}catch(e){status("Sincronização indisponível",e.message||String(e),true);}}else status("Não configurado","Configure o Firebase e gere um link para usar a mesma rota em dois celulares.");}
 }
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",boot);else boot();
})();
