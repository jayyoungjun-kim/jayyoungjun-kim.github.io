(()=>{
 const API='https://jay-portfolio-admin-auth.jay-portfolio-content-admin.workers.dev';
 const path=location.pathname==='/'?'index.html':location.pathname.slice(1);
 if(!/^[a-z0-9][a-z0-9-]{0,79}\.html$/.test(path))return;
 const file=(p,r)=>API+'/live/file?path='+encodeURIComponent(p)+'&revision='+r;
 let socket,retryTimer,reconnectTimer,nextRevisionCheck=0,wanted='',applied=document.querySelector('meta[name="portfolio-revision"]')?.content||'',lastHTML=document.querySelector('.contents')?.innerHTML||'',working=false,stopped=false;
 async function show(revision){
  wanted=revision;if(working||revision===applied)return;working=true;
  try{
   const response=await fetch(file(path,revision));
   if(wanted!==revision)return;
   if(response.status===404){
    const container=document.querySelector('.contents');
    if(container)container.textContent='페이지를 찾을 수 없습니다.';
    lastHTML=null;
    applied=revision;
    return;
   }
   if(!response.ok)throw Error();
   const doc=new DOMParser().parseFromString(await response.text(),'text/html'),next=doc.querySelector('.contents');
   if(!next)throw Error();
   if(wanted!==revision)return;
   const nextHTML=next.innerHTML;
   if(nextHTML!==lastHTML){
    for(const n of next.querySelectorAll('script,noscript'))n.remove();
    for(const n of next.querySelectorAll('*'))for(const attr of [...n.attributes]){
     const pictureAsset=attr.name==='srcset'&&n.tagName==='SOURCE'&&n.parentElement?.tagName==='PICTURE'&&
      /^\/assets\/uploads\/[a-f0-9-]{36}\.(?:png|jpg|gif|webp)(?:[?#].*)?$/.test(attr.value);
     if(attr.name.startsWith('on'))n.removeAttribute(attr.name);
     else if(pictureAsset||['src','poster','href'].includes(attr.name)){
      const target=new URL(attr.value,location.origin+'/');
      if(target.origin===location.origin&&/^\/assets\/uploads\//.test(target.pathname))n.setAttribute(attr.name,file(target.pathname.slice(1),revision));
      else if(['javascript:','data:'].includes(target.protocol))n.removeAttribute(attr.name);
     }
    }
    const current=document.querySelector('.contents');
    if(path==='index.html'&&current){
     const selected=current.querySelector('input[name="project-filter"]:checked')?.value;
     for(const filter of next.querySelectorAll('input[name="project-filter"]'))if(filter.value===selected)filter.checked=true;
    }
    if(current)current.replaceWith(next);else{const shell=doc.querySelector('.container');if(shell)document.body.append(shell);}
    if(path==='index.html')document.dispatchEvent(new Event('portfolio:home-updated'));
    else if(document.querySelector('.project-container[data-project-category]'))document.dispatchEvent(new Event('portfolio:project-updated'));
    lastHTML=nextHTML;
   }
   document.title=doc.title;
   for(const meta of doc.querySelectorAll('meta[property^="og:"],meta[name="description"]')){
    const key=meta.hasAttribute('property')?'property':'name',existing=document.head.querySelector('meta['+key+'="'+meta.getAttribute(key)+'"]');
    if(existing)existing.content=meta.content;else document.head.append(meta);
   }
   const css=document.querySelector('link[href*="css/style.css"],link[data-live-css]');
   if(css){css.dataset.liveCss='';css.href=file('css/style.css',revision);}
   if(path==='index.html'){
    const r=await fetch(file('JavaScript/script.js',revision));
    if(r.ok&&wanted===revision){
     const match=/const text = ('[^']*'|"(?:\\.|[^"\\])*");/.exec(await r.text());
     if(match){
      const {homeIntroMarkup}=await import('./home-intro.js');
      const target=document.querySelector('.main-header-title');
      const text=match[1][0]==='"'?JSON.parse(match[1]):match[1].slice(1,-1);
      if(target&&wanted===revision)target.innerHTML=homeIntroMarkup(text);
     }
    }
   }
   applied=revision;document.documentElement.dataset.liveRevision=revision;
  }catch{clearTimeout(retryTimer);retryTimer=setTimeout(()=>show(wanted),2000);}
  finally{working=false;if(wanted!==revision)show(wanted);}
 }
 function receiveRevision({revision}){
  if(!stopped&&typeof revision==='string'&&/^[a-f0-9]{40}$/.test(revision))show(revision);
 }
 async function checkRevision(){
  const now=Date.now();
  if(now<nextRevisionCheck)return;
  nextRevisionCheck=now+30000;
  const previous=wanted;
  try{
   const response=await fetch(API+'/live/revision',{cache:'no-store'});
   if(!response.ok)return;
   const revision=await response.json();
   if(wanted===previous)receiveRevision(revision);
  }catch{}
 }
 function reconnect(){
  if(stopped)return;
  clearTimeout(reconnectTimer);reconnectTimer=setTimeout(connect,2000);
 }
 function connect(){
  if(stopped)return;
  checkRevision();
  if(socket?.readyState===0||socket?.readyState===1)return;
  try{socket=new WebSocket(API.replace('https:','wss:')+'/live/socket');}catch{reconnect();return;}
  socket.onmessage=e=>{try{receiveRevision(JSON.parse(e.data));}catch{}};
  socket.onclose=reconnect;
  socket.onerror=()=>socket.close();
 }
 window.addEventListener('pagehide',()=>{stopped=true;clearTimeout(retryTimer);clearTimeout(reconnectTimer);socket?.close();});
 window.addEventListener('pageshow',()=>{stopped=false;connect();});
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')connect();});
 connect();
})();
