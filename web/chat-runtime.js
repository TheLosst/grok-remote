/* Grok Remote session kernel.
   The hub is a bridge to one Grok Build ACP process. This module is the
   client contract that process never had: one room per session, exact
   sessionId only, tools/thoughts/jobs off the reply column, attach as
   a state instead of a pile of booleans. */
(function(root){
"use strict";
const TERM=/completed|failed|error|cancelled|canceled|timed.?out/i;
const LIVE=/pending|in_progress|inprogress|running/i;
function str(v){return String(v==null?"":v)}
function esc(t){
  return str(t).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
}
function fmtTok(n){
  n=+n||0;
  if(n>=1e6)return (n/1e6).toFixed(2)+"M";
  if(n>=1e3)return (n/1e3).toFixed(n>=10000?0:1)+"k";
  return String(Math.round(n));
}
function blobKept(src,keep){
  if(!src)return true;
  if(keep&&typeof keep.has==="function"&&keep.has(src))return true;
  try{
    const raw=typeof localStorage!=="undefined"?localStorage.getItem("grok_remote_checkpoints"):"";
    if(raw&&raw.indexOf(src)!==-1)return true;
  }catch(e){}
  return false;
}
function releaseFeedBlobs(root,keep){
  if(!root||typeof root.querySelectorAll!=="function")return 0;
  const nodes=[];
  if(root.matches&&root.matches("img,video"))nodes.push(root);
  root.querySelectorAll("img,video").forEach(n=>nodes.push(n));
  const owner=typeof document!=="undefined"?document:null;
  const bySrc=new Map();
  nodes.forEach(el=>{
    const src=el.getAttribute("src")||"";
    if(src.indexOf("blob:")!==0)return;
    if(!bySrc.has(src))bySrc.set(src,[]);
    bySrc.get(src).push(el);
  });
  let freed=0;
  bySrc.forEach((els,src)=>{
    if(blobKept(src,keep))return;
    if(owner&&typeof owner.querySelectorAll==="function"){
      const live=[...owner.querySelectorAll("img,video")].some(n=>!els.includes(n)&&(n.getAttribute("src")||"")===src);
      if(live)return;
    }
    els.forEach(el=>{try{el.removeAttribute("src")}catch(e){}});
    try{URL.revokeObjectURL(src)}catch(e){}
    freed++;
  });
  return freed;
}
function jobLive(j){
  if(!j)return false;
  if(/stalled|idle|cancelled|canceled/i.test(str(j.phase)))return false;
  if(j.running)return true;
  if((j.asks||[]).some(a=>a&&!a.acked))return true;
  return (j.tools||[]).some(t=>t&&!TERM.test(str(t.status)));
}
function idsMatch(a,b){
  const x=str(a).trim(),y=str(b).trim();
  return !!x&&x===y;
}
function makeRoom(sid){
  return {
    sid:str(sid),
    attach:"none",
    gen:0,
    phase:"idle",
    tools:Object.create(null),
    pendingTools:new Set(),
    dismissed:new Set(),
    curUser:null,
    curAgent:null,
    curThought:null,
    curThoughtRow:null,
    userWireBuf:""
  };
}
function createChatRuntime(opts){
  opts=opts||{};
  const rooms=new Map();
  const state={
    openSid:"",
    gen:0,
    jobs:[],
    railClosed:false,
    homeTitle:"",
    prepend:null,
    railFollow:true,
    railObserver:null
  };
  function room(sid){
    const id=str(sid||state.openSid);
    if(!id)return makeRoom("");
    let r=rooms.get(id);
    if(r)return r;
    r=makeRoom(id);rooms.set(id,r);
    return r;
  }
  function belongs(sessionId){
    return idsMatch(state.openSid,sessionId);
  }
  function accept(sessionId,flags){
    flags=flags||{};
    const history=!!flags.history;
    if(!str(state.openSid))return false;
    if(!sessionId)return !!history;
    return belongs(sessionId);
  }
  function open(sid,gen){
    const id=str(sid);
    state.openSid=id;
    state.gen=gen||state.gen+1;
    state.railClosed=false;
    state.railFollow=true;
    const r=room(id);
    r.sid=id;
    r.gen=state.gen;
    r.attach="loading";
    r.curUser=null;r.curAgent=null;r.curThought=null;r.curThoughtRow=null;
    r.userWireBuf="";
    r.pendingTools=new Set();
    return r;
  }
  function warming(sid){
    const r=room(sid||state.openSid);
    if(r.attach==="loading")r.attach="warming";
    return r;
  }
  function ready(sid){
    const r=room(sid||state.openSid);
    r.attach="ready";
    return r;
  }
  function fail(sid){
    const r=room(sid||state.openSid);
    r.attach="error";
    return r;
  }
  function cursors(sid){
    const r=room(sid||state.openSid);
    return {
      curUser:r.curUser,
      curAgent:r.curAgent,
      curThought:r.curThought,
      curThoughtRow:r.curThoughtRow,
      userWireBuf:r.userWireBuf,
      pendingTools:r.pendingTools,
      toolMap:r.tools
    };
  }
  function saveCursors(bag,sid){
    const r=room(sid||state.openSid);
    if(!bag)return r;
    if("curUser" in bag)r.curUser=bag.curUser;
    if("curAgent" in bag)r.curAgent=bag.curAgent;
    if("curThought" in bag)r.curThought=bag.curThought;
    if("curThoughtRow" in bag)r.curThoughtRow=bag.curThoughtRow;
    if("userWireBuf" in bag)r.userWireBuf=bag.userWireBuf;
    return r;
  }
  function extraJobs(openSid){
    const want=str(openSid||state.openSid);
    return (state.jobs||[]).filter(j=>jobLive(j)&&!idsMatch(j.sid,want));
  }
  function noteTool(sid,id,status){
    const r=room(sid);
    const tid=str(id);
    if(!tid)return r.pendingTools;
    const st=str(status).toLowerCase();
    if(!st||LIVE.test(st))r.pendingTools.add(tid);
    if(TERM.test(st))r.pendingTools.delete(tid);
    return r.pendingTools;
  }
  function doc(){return typeof document!=="undefined"?document:null}
  function listEl(){const d=doc();return d&&d.getElementById("agentRailList")}
  function railEl(){const d=doc();return d&&d.getElementById("agentRail")}
  let ignoreRailScrollUntil=0;
  function railNearBottom(list){
    if(!list)return true;
    return list.scrollHeight-list.scrollTop-list.clientHeight<64;
  }
  function paintRailJump(){
    const btn=doc()&&doc().getElementById("btnAgentRailLatest");
    if(!btn)return;
    const list=listEl();
    const overflow=!!(list&&list.clientHeight>8&&list.scrollHeight>list.clientHeight+24);
    btn.hidden=!(overflow&&!railNearBottom(list));
  }
  function stickAgentRail(){
    const list=listEl();
    if(!list||state.railFollow===false)return;
    if(list.clientHeight<8)return;
    ignoreRailScrollUntil=Date.now()+100;
    try{list.scrollTop=list.scrollHeight}catch(e){}
    list._railTop=list.scrollTop;
    paintRailJump();
  }
  function onRailScroll(){
    const list=listEl();
    if(!list||list.clientHeight<8)return;
    const top=list.scrollTop;
    const prev=list._railTop;
    list._railTop=top;
    if(Date.now()<ignoreRailScrollUntil){
      if(typeof prev==="number"&&top<prev-8){
        state.railFollow=false;
        ignoreRailScrollUntil=0;
      }
      paintRailJump();
      return;
    }
    state.railFollow=railNearBottom(list);
    paintRailJump();
  }
  function observeAct(act){
    const ro=state.railObserver;
    if(!ro||!act||act._railObserved)return;
    act._railObserved=true;
    try{ro.observe(act)}catch(e){}
  }
  function watchRail(){
    const list=listEl();
    if(!list||list._railWatch)return;
    list._railWatch=true;
    list.addEventListener("scroll",onRailScroll,{passive:true});
    if(typeof ResizeObserver==="undefined")return;
    const ro=new ResizeObserver(()=>{
      if(state.railFollow!==false)stickAgentRail();
      else paintRailJump();
    });
    state.railObserver=ro;
    try{ro.observe(list)}catch(e){}
    observeAct(homeCard()&&homeCard().querySelector(".agent-home-act"));
  }
  function wide(){
    try{return typeof window!=="undefined"&&window.matchMedia("(min-width:900px)").matches}catch(e){return false}
  }
  function uxHide(){
    const u=(typeof window!=="undefined"&&window.ux)||opts.ux||{};
    return u;
  }
  function viewVisible(el){
    if(!el||el.classList.contains("dismissed"))return false;
    const u=uxHide();
    if(el.classList.contains("thought-row")&&u.hideThink)return false;
    if(el.classList.contains("agent-job"))return true;
    if(el.classList.contains("tool")){
      if(u.hideTools)return false;
      const k=el.getAttribute("data-tool-kind")||"";
      if(u.hideEdit&&(k==="edit"||k==="write"||k==="multi_edit"))return false;
      if(u.hideRead&&(k==="read"||k==="search"||k==="grep"||k==="glob"))return false;
    }
    return true;
  }
  function decorate(el){
    if(!el||!doc()||el.querySelector(".agent-x"))return el;
    const x=doc().createElement("button");
    x.type="button";x.className="agent-x";x.title="Remove";x.setAttribute("aria-label","Remove");x.textContent="×";
    x.onclick=e=>{e.preventDefault();e.stopPropagation();dismiss(el)};
    const head=el.querySelector(".tool-head, .nm, .agent-job-head");
    (head||el).appendChild(x);
    return el;
  }
  function isHome(el){return !!(el&&(el.classList.contains("agent-home")||el.getAttribute("data-home")==="1"))}
  function homeCard(){
    const list=listEl();
    return list?list.querySelector(".agent-home"):null;
  }
  function ensureHome(){
    const list=listEl();
    const d=doc();
    if(!list||!d)return null;
    let home=homeCard();
    if(home)return home;
    home=d.createElement("div");
    home.className="agent-job agent-home";
    home.setAttribute("data-home","1");
    home.innerHTML='<div class="agent-job-head"><span class="chev">▾</span><span class="tt">This chat</span><span class="st"></span></div><div class="agent-job-body"><div class="agent-home-act"></div></div>';
    home.querySelector(".agent-job-head").onclick=e=>{
      if(e.target.closest(".agent-x"))return;
      home.classList.toggle("collapsed");
    };
    decorate(home);
    list.appendChild(home);
    observeAct(home.querySelector(".agent-home-act"));
    watchRail();
    return home;
  }
  function homeAct(){
    const home=ensureHome();
    return home?home.querySelector(".agent-home-act"):null;
  }
  function setHomeTitle(t){
    state.homeTitle=str(t||"").trim();
    const tt=homeCard()&&homeCard().querySelector(".tt");
    if(tt)tt.textContent=state.homeTitle||"This chat";
  }
  function syncHome(){
    const home=homeCard();
    if(!home)return;
    const act=home.querySelector(".agent-home-act");
    const bits=act?[...act.children].filter(viewVisible):[];
    home.hidden=!bits.length;
    if(!bits.length)return;
    const tt=home.querySelector(".tt");
    if(tt)tt.textContent=state.homeTitle||"This chat";
    const last=bits[bits.length-1];
    const active=doc()&&doc().activeElement;
    const focusIn=!!(active&&act.contains(active));
    bits.forEach(el=>{
      const on=el===last;
      el.classList.toggle("is-latest",on);
      if(on)el.setAttribute("aria-current","true");
      else el.removeAttribute("aria-current");
      if(!focusIn)el.tabIndex=on?0:-1;
    });
    const st=home.querySelector(".st");
    if(st){
      const live=bits.some(el=>{
        if(!el.classList.contains("tool"))return false;
        const s=el.querySelector(".st");
        return s&&/run|pend|progress|start/i.test(s.textContent||"");
      });
      const thinkLast=!!(last&&last.classList.contains("thought-row")&&!last.classList.contains("settled"));
      st.textContent=live?"working":(thinkLast?"thinking":"");
    }
  }
  function visible(){
    const list=listEl();
    if(!list)return[];
    return [...list.children].filter(el=>el.classList.contains("agent-job")&&viewVisible(el)&&!el.hidden);
  }
  function sync(maybeOpen){
    const rail=railEl();
    const d=doc();
    if(!rail||!d)return;
    syncHome();
    const nEl=d.getElementById("agentRailN");
    const tab=d.getElementById("btnAgentRailTab");
    const n=visible().length;
    if(nEl){nEl.hidden=!n;nEl.textContent=n>99?"99+":String(n)}
    if(!n){
      rail.hidden=true;
      rail.dataset.open="0";
      if(tab)tab.setAttribute("aria-expanded","false");
      return;
    }
    const wasHidden=rail.hidden;
    rail.hidden=false;
    if(maybeOpen&&!state.railClosed&&wide())rail.dataset.open="1";
    if(tab)tab.setAttribute("aria-expanded",rail.dataset.open==="1"?"true":"false");
    watchRail();
    if(state.railFollow===false){paintRailJump();return}
    if(wasHidden)requestAnimationFrame(()=>stickAgentRail());
    else stickAgentRail();
  }
  function setOpen(on){
    const rail=railEl();
    if(!rail||rail.hidden)return;
    rail.dataset.open=on?"1":"0";
    state.railClosed=!on;
    const tab=doc()&&doc().getElementById("btnAgentRailTab");
    if(tab)tab.setAttribute("aria-expanded",on?"true":"false");
    if(on)requestAnimationFrame(()=>stickAgentRail());
  }
  function railRows(){
    const act=homeCard()&&homeCard().querySelector(".agent-home-act");
    if(!act)return [];
    return [...act.children].filter(viewVisible);
  }
  function focusRailRow(el){
    if(!el)return;
    railRows().forEach(n=>{n.tabIndex=n===el?0:-1});
    try{el.focus()}catch(e){}
  }
  function onRailKey(e){
    if(e.altKey||e.metaKey||e.ctrlKey)return;
    if(e.target!==e.currentTarget)return;
    const rows=railRows();
    const i=rows.indexOf(e.currentTarget);
    let n=null;
    if(e.key==="ArrowDown")n=rows[i+1];
    else if(e.key==="ArrowUp")n=rows[i-1];
    else if(e.key==="Home")n=rows[0];
    else if(e.key==="End")n=rows[rows.length-1];
    else if(e.key==="Enter"||e.key===" "){
      e.preventDefault();
      e.currentTarget.classList.toggle("collapsed");
      return;
    }else return;
    if(!n||n===e.currentTarget)return;
    e.preventDefault();
    focusRailRow(n);
  }
  function armRailRow(el){
    if(!el||el._railKey)return;
    el._railKey=true;
    if(!el.hasAttribute("tabindex"))el.tabIndex=-1;
    el.addEventListener("keydown",onRailKey);
  }
  function place(el,opts){
    opts=opts||{};
    if(!el)return el;
    decorate(el);
    if(el.classList.contains("tool")||el.classList.contains("thought-row"))armRailRow(el);
    el.classList.remove("dismissed");
    if(state.prepend){state.prepend.push(el);return el}
    const list=listEl();
    if(!list){
      const feed=doc()&&doc().getElementById("feed");
      if(feed)feed.appendChild(el);
      return el;
    }
    const nest=el.classList.contains("tool")||el.classList.contains("thought-row");
    if(nest){
      const act=homeAct();
      if(act){
        if(opts.front){
          const list=listEl();
          const before=act.offsetHeight||0;
          act.insertBefore(el,act.firstChild);
          const grew=(act.offsetHeight||0)-before;
          if(list&&grew>0){
            ignoreRailScrollUntil=Date.now()+100;
            try{list.scrollTop+=grew;list._railTop=list.scrollTop}catch(e){}
          }
        }else if(el.parentNode!==act)act.appendChild(el);
        sync(true);
        return el;
      }
    }
    if(el.parentNode!==list)list.appendChild(el);
    sync(true);
    return el;
  }
  function placeBatch(els,opts){
    (els||[]).forEach(el=>place(el,opts));
  }
  function notifyRailCleared(){
    const d=doc();
    if(!d||typeof CustomEvent!=="function"||typeof d.dispatchEvent!=="function")return;
    try{d.dispatchEvent(new CustomEvent("agent-rail-cleared"))}catch(e){}
  }
  function dismiss(el){
    if(!el)return;
    if(isHome(el)){clear();return}
    const d=doc();
    const active=d&&d.activeElement;
    const had=!!(active&&(active===el||(el.contains&&el.contains(active))));
    el.classList.add("dismissed");
    const r=room();
    if(r.curThoughtRow===el){r.curThought=null;r.curThoughtRow=null}
    sync();
    if(had){
      const rows=railRows();
      if(rows.length)focusRailRow(rows[rows.length-1]);
    }
  }
  function clear(){
    const ro=state.railObserver;
    if(ro){try{ro.disconnect()}catch(e){}}
    const list=listEl();
    if(list)list.innerHTML="";
    state.railClosed=false;
    state.railFollow=true;
    const rail=railEl();
    if(rail){rail.hidden=true;rail.dataset.open="0"}
    const nEl=doc()&&doc().getElementById("agentRailN");
    if(nEl){nEl.hidden=true;nEl.textContent="0"}
    const r=room();
    r.tools=Object.create(null);
    r.curThought=null;r.curThoughtRow=null;
    r.curUser=null;r.curAgent=null;
    r.userWireBuf="";
    r.pendingTools=new Set();
    paintRailJump();
    notifyRailCleared();
  }
  function gather(){
    const feed=doc()&&doc().getElementById("feed");
    if(!feed)return;
    [...feed.children].filter(el=>el.classList&&(el.classList.contains("tool")||el.classList.contains("thought-row"))).forEach(place);
  }
  function paintJobs(hooks){
    hooks=hooks||{};
    const list=listEl();
    if(!list)return extraJobs();
    /* Other chats are sessions, not extra agents in this room. Keep this
       rail to the open chat's agent (thoughts/tools nested in the home card). */
    [...list.querySelectorAll(".agent-job")].forEach(card=>{
      if(isHome(card))return;
      card.remove();
    });
    sync();
    return extraJobs();
  }
  function setJobs(jobs,hooks){
    state.jobs=Array.isArray(jobs)?jobs:[];
    return paintJobs(hooks);
  }
  function bind(hooks){
    const d=doc();
    if(!d)return;
    const tab=d.getElementById("btnAgentRailTab");
    const hide=d.getElementById("btnAgentRailHide");
    const wipe=d.getElementById("btnAgentRailClear");
    const pan=d.getElementById("agentRailPan");
    if(tab&&!tab._wired){tab.onclick=e=>{e.stopPropagation();setOpen(true)};tab._wired=true}
    if(hide&&!hide._wired){hide.onclick=e=>{e.stopPropagation();setOpen(false)};hide._wired=true}
    if(wipe&&!wipe._wired){
      wipe.onclick=e=>{e.stopPropagation();clear()};
      wipe._wired=true;
    }
    if(pan&&!pan._wired){pan.addEventListener("click",e=>e.stopPropagation());pan._wired=true}
    const latest=d.getElementById("btnAgentRailLatest");
    if(latest&&!latest._wired){
      latest.onclick=e=>{
        e.preventDefault();
        e.stopPropagation();
        state.railFollow=true;
        stickAgentRail();
      };
      latest._wired=true;
    }
    watchRail();
    if(hooks)state.hooks=hooks;
  }
  return {
    rooms,state,room,belongs,accept,idsMatch,open,warming,ready,fail,
    cursors,saveCursors,extraJobs,jobLive,noteTool,
    place,placeBatch,dismiss,clear,gather,sync,setOpen,setJobs,paintJobs,bind,visible,setHomeTitle,
    beginPrepend(){state.prepend=[]},
    takePrepend(){const n=state.prepend||[];state.prepend=null;return n}
  };
}
const grokChat=createChatRuntime();
root.esc=esc;
root.fmtTok=fmtTok;
root.releaseFeedBlobs=releaseFeedBlobs;
if(typeof window!=="undefined")window.grokChat=grokChat;
if(typeof module!=="undefined"&&module.exports){
  module.exports={createChatRuntime,grokChat,idsMatch,esc,fmtTok,releaseFeedBlobs};
}
})(typeof window!=="undefined"?window:typeof globalThis!=="undefined"?globalThis:this);
