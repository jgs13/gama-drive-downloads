/* Shopee Route — recursos extras no estilo Spoke/Circuit. Carregar DEPOIS de circuit.js. */
(()=>{
"use strict";
const $=id=>document.getElementById(id),sheet=window.shopeeSheet;
const mk=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e;};
const rebind=(id,fn)=>{const o=$(id);if(!o)return;const n=o.cloneNode(true);o.replaceWith(n);n.addEventListener("click",fn);};
function detailsSheet(){
 const s=routeCurrentStop();if(!s)return;
 sheet("Detalhes da parada",(sh,close)=>{
  let prio=s.priority||"normal";
  sh.append(mk("label",null,"Prioridade"));
  const pr=mk("div","route-prio");
  const pb=[["first","⬆ Primeira"],["normal","Normal"],["last","⬇ Última"]].map(([v,t])=>{
   const b=mk("button","route-edit-option"+(v===prio?" chosen":""),t);b.type="button";
   b.onclick=()=>{prio=v;pb.forEach(x=>x.classList.toggle("chosen",x===b));};pr.append(b);return b;
  });
  sh.append(pr,mk("label",null,"Chegar entre"));
  const win=mk("div","route-prio");win.style.gridTemplateColumns="1fr 1fr";
  const a=mk("input","route-edit-input"),z=mk("input","route-edit-input");a.type=z.type="time";a.value=s.windowStart||"";z.value=s.windowEnd||"";win.append(a,z);
  const pk=mk("input","route-edit-input");pk.type="number";pk.min="1";pk.value=s.packages;
  const nt=mk("textarea","route-edit-input");nt.rows=3;nt.value=s.observation||"";nt.placeholder="Instruções de entrega";
  const row=mk("div","route-edit-footer"),no=mk("button","route-edit-cancel","Cancelar"),ok=mk("button","route-edit-save","Salvar");
  no.type=ok.type="button";no.onclick=close;
  ok.onclick=()=>{s.priority=prio;s.windowStart=a.value;s.windowEnd=z.value;s.packages=Math.max(1,Number(pk.value)||1);s.observation=nt.value.trim();routeSave();routeRender();close();};
  row.append(no,ok);sh.append(win,mk("label",null,"Pacotes"),pk,mk("label",null,"Notas"),nt,row);
 });
}
const acts=document.querySelector(".route-actions");
if(acts){const d=mk("button","secondary route-wide","⚙ Detalhes da parada");d.type="button";d.onclick=detailsSheet;acts.append(d);}
const baseShort=window.routeOptimizeShorter;
window.routeOptimizeShorter=(list,start)=>{
 const first=list.filter(s=>s.priority==="first"),last=list.filter(s=>s.priority==="last"),mid=list.filter(s=>s.priority!=="first"&&s.priority!=="last");
 const from=first.length?{lat:first[first.length-1].lat,lng:first[first.length-1].lng}:start;
 return [...first,...baseShort(mid,from),...last];
};
const baseRender=window.routeRender;
window.routeRender=function(){
 baseRender();
 if(!activeRoute)return;
 const rows=$("routeStopsList").children,e=window.shopeeEta();
 activeRoute.stops.forEach((s,i)=>{
  const info=rows[i]?.querySelector(".route-stop-info");if(!info)return;
  if(s.priority==="first"||s.priority==="last")info.append(mk("p",null,s.priority==="first"?"⬆ Prioridade: primeira":"⬇ Prioridade: última"));
  if(s.windowStart||s.windowEnd)info.append(mk("p",null,"Chegar entre "+(s.windowStart||"--:--")+" e "+(s.windowEnd||"--:--")));
  if(s.windowEnd&&e.map[s.id]){const[h,m]=s.windowEnd.split(":"),d=new Date();d.setHours(+h,+m,0,0);if(e.map[s.id]>d.getTime())info.append(mk("p","route-late","⚠ Pode chegar depois de "+s.windowEnd));}
 });
};
const foot=document.querySelector(".route-footer-actions");
if(foot){
 const b=mk("button","secondary route-wide","⇪ Compartilhar rota");b.type="button";
 b.onclick=async()=>{
  if(!activeRoute)return;
  const text="Rota Shopee — "+routePending().length+" paradas pendentes\n"+routePending().map((s,i)=>(i+1)+". "+s.address+(s.neighborhood?" — "+s.neighborhood:"")).join("\n");
  try{if(navigator.share)await navigator.share({title:"Rota Shopee",text});else{await navigator.clipboard.writeText(text);alert("Rota copiada.");}}catch(_){}
 };
 foot.append(b);
}
const imp=$("importButton");
if(imp){
 const b=mk("button","secondary","Colar lista de endereços");b.type="button";imp.after(b);
 b.onclick=()=>sheet("Colar endereços",(sh,close)=>{
  const ta=mk("textarea","paste-list");ta.placeholder="Um endereço por linha\nEx.: Rua 15, 120, Jundiaí";
  const st=mk("p","hint","");const row=mk("div","route-edit-footer"),no=mk("button","route-edit-cancel","Cancelar"),ok=mk("button","route-edit-save","Adicionar à rota");
  no.type=ok.type="button";no.onclick=close;
  ok.onclick=async()=>{
   const lines=ta.value.split("\n").map(x=>x.trim()).filter(Boolean);if(!lines.length)return;
   if(!navigator.onLine){st.textContent="Conecte-se à internet para localizar os endereços.";return;}
   ok.disabled=true;let done=0,fail=0;
   for(const l of lines){
    st.textContent="Localizando "+(done+fail+1)+"/"+lines.length+"...";
    try{const c=await routeGeocode(l,"");const n=window.shopeeNextStopNumber();stops.push({stop:n,address:l,neighborhood:"",city:"Anápolis",observation:"",values:["","",n,"",l,"","Anápolis","",c.lat,c.lng],_lat:c.lat,_lng:c.lng});done++;}catch(_){fail++;}
   }
   save();st.textContent=done+" adicionados"+(fail?", "+fail+" não encontrados":"")+".";
   if(!fail)setTimeout(close,900);else ok.disabled=false;
  };
  row.append(no,ok);sh.append(ta,st,row);
 });
}
})();