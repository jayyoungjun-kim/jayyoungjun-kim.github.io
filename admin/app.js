import {fitSidebar} from './sidebar-layout.js';
import {startLiveSync,syncDecision} from './live-sync.js';
import {updateCanvasStyles} from './visual-canvas.js';
import { optimizeImage } from './image-optimizer.js';
import { isPDFLink, resolvePreviewUploads } from './preview-assets.js';
import { REPOSITORY, SITE_ORIGIN, GOOGLE_CLIENT_ID, API_ORIGIN } from './config.js';
import { renderSectionEditor, revealSection } from './section-editor.js';
import { newsNeedingTranslation } from '../lib/news-translation.js';
import { templateNames } from '../lib/sections.js';
import { GoogleAdmin } from '../lib/google-service.js';
import { renderProjectList, renderProjectSettings, statuses } from './projects.js';
import { INTRO_PATH } from '../lib/content.js';
import { disposeHomeIntroEditor, renderHomeIntroEditor } from './home-intro-editor.js';
import { mountPortfolioPreview } from './portfolio-preview.js';
import { disposeVisualCanvas, renderVisualCanvas } from './visual-canvas.js';
const localPreview = __LOCAL_ADMIN_PREVIEW__;
const siteOrigin = localPreview ? location.origin : SITE_ORIGIN;
let service = new GoogleAdmin(REPOSITORY, SITE_ORIGIN, API_ORIGIN);

const $ = id => document.getElementById(id);
let token = false, pages = [], current = null, changes = {}, activeTab = 'content', busy = false, uploadField;
let catalog = null, projectChanges = {}, projectUpload;
let pollingTimer,liveSync,lastSiteCSS='',syncEpoch=0,previewController,previewSequence=0;
const objectURLs = new Set();
const names = { 'index.html': 'HOME', 'about.html': 'ABOUT', 'info.html': 'INFO', [INTRO_PATH]: '홈 영어 소개' };
const core = path => path in names;
const homeTab = page => page==='index.html'||page===INTRO_PATH;


function notice(message, error = false) { $('notice').textContent = message; $('notice').className = error ? 'error' : ''; }
function dirty() { return Object.keys(changes).length > 0 || Object.keys(projectChanges).length > 0; }
const projectValue = () => current?.project ? {...current.project,...projectChanges} : null;
function setProjectField(key, value) {
  if (value === current.project[key]) delete projectChanges[key];
  else projectChanges[key] = value;
  if (key === 'title') $('page-title').textContent = value || current.project.title;
  updateButtons();
}
const reviewingPublished = () => !!current?.conflict&&Object.hasOwn(current,'published');
function updateButtons() {
  const disabled = busy || !token || !current;
  const reviewingPage = reviewingPublished();
  $('preview').disabled = disabled || reviewingPage;
  $('export-draft').disabled = disabled;
  $('undo-structure').hidden=activeTab==='project'||activeTab==='intro'||reviewingPage;
  $('undo-structure').disabled=disabled||!current?.undoAvailable;
  $('save').disabled=disabled||reviewingPage||!dirty();
  $('publish').hidden = localPreview;
  $('publish').disabled = disabled || (!dirty() && (!current?.revision || current.projectApplied)) || current?.conflict;
  $('delete-project').hidden = localPreview || !current?.project;
  $('delete-project').disabled = disabled || current?.conflict;
  $('discard').disabled = disabled || !current?.revision;
  if (current) $('draft-status').textContent = reviewingPage ? (current.published?'현재 공개본 · 읽기 전용':'공개 페이지 없음') : dirty() ? '저장하지 않은 변경사항이 있습니다.' : current.projectApplied ?
    '상세 편집 내용은 이 브라우저에 보관 중입니다.' : current.revision ?
    `이 브라우저의 초안 · ${new Date(current.updatedAt).toLocaleString('ko-KR')}` : '현재 발행된 내용';
}
async function run(fn) {
  if (busy) return;
  busy = true; $('media-dialog').inert=true;
  $('workspace').inert = true;
  $('project-form').inert = true;
  $('logout').disabled = true;
  const controls = [...document.querySelectorAll('#workspace button, #workspace input, #workspace textarea, #project-dialog button, #section-dialog :is(button,input,textarea,select)')];
  const disabled = controls.map(el => el.disabled);
  controls.forEach(el => el.disabled = true);
  try { await fn(); } catch (e) { notice(e.message || '요청을 완료하지 못했습니다.', true); if($('media-dialog').open)$('media-status').textContent=e.message; if($('project-dialog').open)$('project-error').textContent=e.message; if($('section-dialog').open)$('section-error').textContent=e.message; }
  finally { busy = false; $('media-dialog').inert=false; $('workspace').inert = false; $('project-form').inert = false; $('logout').disabled = false; controls.forEach((el, i) => el.disabled = disabled[i]); updateButtons(); }
}
async function api(path, options = {}) {
  try { return await service.request(path, options); }
  catch (e) {
    if (e.status === 401) showLogin(true);
    if (e instanceof TypeError) throw new Error('GitHub에 연결하지 못했습니다. 발행 중이었다면 수정 이력에서 반영 여부를 먼저 확인해 주세요.');
    throw e;
  }
}
function showLogin(expired = false) {
  token = false; syncEpoch++;liveSync?.stop();service.disconnect();
  $('login').hidden = false; $('workspace').hidden = true; $('logout').hidden = true;
  $('account').textContent = '';
  if(expired)service.forgetSession();
  if (expired) notice('연결이 해제되었습니다. Google로 다시 로그인하면 편집하던 내용을 계속 사용할 수 있습니다.', true);
  updateButtons();
}
async function login(credential) {
  await run(async () => {
    try {
      const user = await service.connect(credential);
      credential = '';
      token = true;
      $('account').textContent = user.login;
      $('login').hidden = true; $('workspace').hidden = false; $('logout').hidden = localPreview;refreshSidebar?.();
      await loadPages();
      if (!current) await showProjects();
      if (localPreview) {
        notice('로컬 미리보기 · 프로젝트를 편집하고 이 브라우저에 임시저장할 수 있습니다. 사이트 반영은 운영 어드민에서 합니다.');
        $('sync-strip').hidden = true;
        $('media-upload').hidden = true;
      } else {
        notice('로그인 유지 중 · 새로고침해도 로그인 상태가 유지됩니다. 초안은 이 브라우저에 저장됩니다.');
        startSync();
      }
    } catch (e) { showLogin(); throw e; }
  });
}
async function setup() {
  if (__LOCAL_ADMIN_PREVIEW__) {
    const { PreviewAdmin } = await import('../scripts/local-admin-service.js');
    service = new PreviewAdmin(REPOSITORY, siteOrigin);
    await login();
    return;
  }
  if(location.origin!==SITE_ORIGIN) {
    $('connection').textContent='관리자 화면은 온라인 홈페이지에서 열어 주세요. 로컬 파일에서는 로그인할 수 없습니다.';
    return;
  }
  if(!GOOGLE_CLIENT_ID||!API_ORIGIN){$('connection').textContent='Google 로그인 연결을 준비 중입니다. 최초 서비스 설정이 완료되면 로그인 버튼이 표시됩니다.';return;}
  $('connection').textContent='Google 로그인 버튼을 불러오고 있습니다.';
  const script=document.createElement('script');script.src='https://accounts.google.com/gsi/client';script.async=true;
  script.onload=()=>{google.accounts.id.initialize({client_id:GOOGLE_CLIENT_ID,callback:result=>login(result.credential),auto_select:false});google.accounts.id.renderButton($('google-login'),{type:'standard',theme:'outline',size:'large',text:'signin_with'});$('connection').textContent='jayyoungjunkim@gmail.com 계정으로 로그인하세요.';};
  script.onerror=()=>{$('connection').textContent='Google 로그인 버튼을 불러오지 못했습니다. 인터넷 연결을 확인하고 새로고침해 주세요.';};
  document.head.append(script);
  if(service.savedSession())login();
}
function startSync(){
 syncEpoch++;liveSync?.stop();
 liveSync=startLiveSync({active:()=>token&&!busy&&!document.body.classList.contains('block-sorting')&&document.visibilityState!=='hidden'&&!document.querySelector('dialog[open]'),check:syncRemote});
 liveSync.tick();
}
async function syncRemote(){
 const selected=current,epoch=syncEpoch;
 try{
  const result=await api('/api/pages');
  if(!token||busy||epoch!==syncEpoch||selected!==current||document.body.classList.contains('block-sorting')||document.querySelector('dialog[open]'))return;
  const changed=path=>pages.find(p=>p.path===path)?.sha!==result.pages.find(p=>p.path===path)?.sha;
  const listChanged=JSON.stringify(result.pages)!==JSON.stringify(pages);
  if (current?.project && (changed('index.html') || changed(current.page) || current.conflict)) {
    const latest=await api('/api/project?page='+encodeURIComponent(current.page)).catch(error=>{
      if(error.status===404)return null;
      throw error;
    });
    if(!token||busy||epoch!==syncEpoch||selected!==current||document.querySelector('dialog[open]'))return;
    if(!latest&&!dirty()) { await showProjects();return; }
    const remoteChanged=!latest||current.baseSha!==latest.baseSha||JSON.stringify(current.baseCard)!==JSON.stringify(latest.baseCard);
    if(latest?.conflict || remoteChanged&&dirty()) {
      if(latest?.conflict&&!dirty()&&(!reviewingPublished()||latest.published?.baseSha!==current.published?.baseSha)){
        showPageData(latest,activeTab);
      }else{
        current.conflict=true;
        showConflict();
        updateButtons();
      }
    } else if (!dirty()&&(remoteChanged||current.conflict)) {
      showPageData(latest,activeTab);
    }
  }
  const decision=current?.project?'none':syncDecision(current,changes,result.pages);
  const introChanged=pages.find(p=>p.path===INTRO_PATH)?.sha!==result.pages.find(p=>p.path===INTRO_PATH)?.sha;
  const publishedSha=result.pages.find(page=>page.path===current?.page)?.sha;
  const refreshReview=current&&!current.project&&current.revision&&!dirty()&&publishedSha&&
    (current.published?.baseSha??current.baseSha)!==publishedSha;
  if(refreshReview){
   const latest=await api('/api/page?page='+encodeURIComponent(current.page));
   if(!token||busy||epoch!==syncEpoch||current!==selected||dirty()||document.body.classList.contains('block-sorting')||document.querySelector('dialog[open]'))return;
   showPageData(latest,activeTab);
   $('sync-status').textContent='최신 공개본을 불러왔습니다.';
  }else if(decision==='conflict'){
   current.conflict=true;showConflict();updateButtons();
   $('sync-status').textContent='외부 변경 발견 · 편집 중인 내용은 보존했습니다';
  }else if(decision==='refresh'||decision==='removed'){
   const path=decision==='removed'?'index.html':current.page;
   const latest=await api('/api/page?page='+encodeURIComponent(path));
   // The user may have started typing or switched pages during the request.
   if(!token||busy||epoch!==syncEpoch||current!==selected||dirty()||current?.revision||document.body.classList.contains('block-sorting')||document.querySelector('dialog[open]'))return;
   showPageData(latest,path===selected.page?activeTab:undefined);
   $('sync-status').textContent='최신 변경을 반영했습니다 · '+new Date().toLocaleTimeString('ko-KR');
  }else{
   if(current?.conflict&&!current.project){current.conflict=false;$('conflict').hidden=true;updateButtons();}
   if(introChanged&&current?.page==='index.html'&&!dirty()&&(!current.revision||current.published))renderFields();
   $('sync-status').textContent='자동 동기화 · '+new Date().toLocaleTimeString('ko-KR');
  }
  pages=result.pages;renderPages();
  if(!current&&listChanged){
    const next=await api('/api/projects');
    if(token&&!busy&&!current&&epoch===syncEpoch){catalog=next;renderProjects();}
  }
  try{
   const response=await fetch(SITE_ORIGIN+'/css/style.css',{cache:'no-store',credentials:'omit'});
   if(response.ok){const css=await response.text();if(token&&epoch===syncEpoch&&css!==lastSiteCSS){lastSiteCSS=css;updateCanvasStyles(css);}}
  }catch{/* Content sync remains available if the stylesheet fetch fails. */}
 }catch(e){if(token)$('sync-status').textContent='동기화 연결 확인 중 · 잠시 후 재시도합니다';}
}
$('sync-now').onclick=()=>liveSync?.tick();
window.addEventListener('focus',()=>liveSync?.tick());
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')liveSync?.tick();});
async function loadPages() { pages = (await api('/api/pages')).pages; renderPages(); }
function renderPages() {
  $('pages').replaceChildren();
  $('projects-nav').classList.toggle('active',!current||!!current.project);
  for (const [path,name] of Object.entries(names)) {
    if(path===INTRO_PATH)continue;
    const page=pages.find(row=>row.path===path);
    if(!page)continue;
    const active=current?.page===path||path==='index.html'&&current?.page===INTRO_PATH;
    const b = document.createElement('button'); b.className = active?'active':'';
    b.textContent = name;
    if (page.draft||path==='index.html'&&pages.some(row=>row.path===INTRO_PATH&&row.draft)) { const dot = document.createElement('span'); dot.className = 'draft-dot'; dot.textContent = '초안'; b.append(dot); }
    b.onclick = () => run(async () => { if (await leavePage()) await openPage(path); }); $('pages').append(b);
  }
}
function renderProjects() {
  if(!catalog)return;
  $('project-count').textContent=catalog.projects.length;
  $('project-order-review').hidden=!catalog.homeDraft;
  renderProjectList({
    projects:catalog.projects,query:$('project-search').value,filter:$('project-filter').value,
    grid:$('project-cards'),stats:$('project-stats'),empty:$('project-empty'),resolveImage:localImage,
    open:page=>run(()=>openPage(page)),
    move:(page,target,position)=>run(async()=>{
      await api('/api/project-order',{method:'POST',body:{page,target,position}});
      await loadPages();catalog=await api('/api/projects');renderProjects();
      notice('프로젝트 순서를 HOME 초안에 저장했습니다. HOME에서 사이트에 반영할 수 있습니다.');
    }),
  });
}
async function showProjects() {
  disposeHomeIntroEditor();
  catalog=await api('/api/projects');
  current=null;changes={};projectChanges={};
  disposeVisualCanvas();
  $('fields').replaceChildren();
  $('project-dashboard').hidden=false;$('page-editor').hidden=true;
  renderProjects();renderPages();updateButtons();
}
const returnToProjects=()=>run(async()=>{if(await leavePage())await showProjects();});
$('projects-nav').onclick=returnToProjects;
$('project-back').onclick=returnToProjects;
$('project-search').oninput=renderProjects;
$('project-filter').onchange=renderProjects;
$('project-order-review').onclick=()=>run(()=>openPage('index.html'));
async function leavePage() { return !dirty() || await confirmAction('저장하지 않은 변경사항', '저장하지 않은 내용을 버리고 이동할까요? 저장한 초안은 유지됩니다.', '이동'); }
async function openPage(page, tab) {
  const route=core(page)?'page':'project';
  showPageData(await api(`/api/${route}?page=${encodeURIComponent(page)}`),tab);
}
function selectTab(tab) {
  activeTab=tab;
  for(const button of $('tabs').children)button.setAttribute('aria-selected',String(button.dataset.tab===tab));
  renderFields();updateButtons();
}
function switchTab(tab) {
  if(tab===activeTab)return;
  if(tab==='intro'||current.page===INTRO_PATH){
    run(async()=>{if(await leavePage())await openPage(tab==='intro'?INTRO_PATH:'index.html',tab);});
  }else selectTab(tab);
}
function showPageData(data,tab=data.page===INTRO_PATH?'intro':data.project?'project':'content') {
  current=data; changes={}; projectChanges={}; $('field-search').value='';
  const path=data.page===INTRO_PATH?'index.html':data.page;
  $('page-title').textContent = names[path] || data.published?.title.replace(' — Jay Youngjun Kim','') || data.project?.title || current.title.replace(' — Jay Youngjun Kim', '');
  $('page-path').textContent = path;
  showConflict();
  $('project-dashboard').hidden=true;$('page-editor').hidden=false;$('project-back').hidden=!data.project;
  $('tabs').querySelector('[data-tab="project"]').hidden=!data.project;
  $('tabs').querySelector('[data-tab="intro"]').hidden=!homeTab(data.page);
  renderPages();selectTab(tab);
}
function showConflict() {
  $('conflict').hidden = !current?.conflict;
  $('conflict-message').textContent = reviewingPublished()
    ? (current.published?'현재 원본과 초안이 달라 최신 공개본을 표시합니다.':'현재 공개된 페이지가 없습니다.')
      + ' 이전 초안은 백업할 수 있습니다.'
    : '공개 원본이 변경되었습니다. 저장한 초안은 보관되어 있습니다. 초안을 백업하고 최신 공개본과 비교해 주세요.';
}
const imageCache=new Map();
const loadPreviewHome=async()=> (await api('/api/page?page=index.html&published=1')).source;
async function localImage(path){
 const address=new URL(path,siteOrigin);
 if(!['http:','https:'].includes(address.protocol)||address.username||address.password)throw new Error('이미지 주소를 확인해 주세요.');
 if(address.origin!==siteOrigin||!address.pathname.startsWith('/assets/uploads/'))return address.href;
 if(imageCache.has(path))return imageCache.get(path);
 try{const blob=await api('/api/uploads/'+address.pathname.split('/').pop());const url=URL.createObjectURL(blob);objectURLs.add(url);imageCache.set(path,url);return url;}catch{return address.href;}
}
function renderFields(){if(!current)return;
 disposeHomeIntroEditor();
 $('editor-controls').hidden=reviewingPublished()&&!homeTab(current.page);
 if(current.page===INTRO_PATH&&(current.published||!reviewingPublished())){
  disposeVisualCanvas();
  $('field-search-label').hidden=true;
  $('fields').hidden=false;
  $('project-settings').hidden=true;
  renderHomeIntroEditor($('fields'),(current.published??current).fields,changes,updateButtons,reviewingPublished());
  return;
 }
 if(reviewingPublished()){
  $('fields').hidden=false;
  $('field-search-label').hidden=true;
  $('project-settings').hidden=true;
  if(!current.published){
   disposeVisualCanvas();
   const text=document.createElement('p');
   text.className='section-inspector';
   text.textContent='표시할 공개본이 없습니다.';
   $('fields').className='fields';
   $('fields').replaceChildren(text);
  }else{
   renderVisualCanvas($('fields'),{current:current.published,changes:{},siteOrigin,localImage,api,loadHome:loadPreviewHome,readOnly:true});
  }
  return;
 }
 const isProjectSettings=activeTab==='project';
 $('project-settings').hidden=!isProjectSettings;
 $('fields').hidden=isProjectSettings;$('field-search-label').hidden=isProjectSettings;
 if(isProjectSettings){
  disposeVisualCanvas();
  renderProjectSettings($('project-settings'),{project:projectValue(),categories:current.categories,page:current.page,liveStatus:current.liveStatus,hasGrid:current.hasGrid,
   set:setProjectField,resolveImage:localImage,upload:key=>{projectUpload=key;$('file-upload').accept='image/png,image/jpeg,image/gif,image/webp';$('file-upload').click();},
   pick:key=>openMedia(key),editDetail:()=>selectTab('content')});
  return;
 }
 renderSectionEditor($('fields'),{current,changes,pages,siteOrigin,localImage,api,loadHome:loadPreviewHome,
  media:id=>openMedia(id),update:updateButtons,upload:id=>{projectUpload=null;uploadField=id;const f=current.fields.find(f=>f.id===id);$('file-upload').accept=isPDFLink(f)?'application/pdf':(['video','source'].includes(f?.tag)&&!['poster','srcset'].includes(f?.attribute))?'video/mp4':f?.tag==='img'||['poster','srcset'].includes(f?.attribute)?'image/png,image/jpeg,image/gif,image/webp':'image/png,image/jpeg,image/gif,image/webp,application/pdf,video/mp4';$('file-upload').click();},
  act:performStructure,add:openAdd,openIntro:()=>switchTab('intro')},activeTab);
}
async function performStructure(operation,dialog){await run(async()=>{
 const section=current.sections.find(s=>s.id===operation.id);
 if(operation.action==='remove'&&!await confirmAction('섹션 삭제',`“${section?.title||'선택한 섹션'}”과 안의 내용을 초안에서 삭제할까요? 발행 전까지 홈페이지는 유지됩니다.`, '삭제'))return;
 const newsGroupIndex=operation.template==='news'?current.sections.filter(s=>s.kind==='infoGroup').findIndex(s=>s.id===operation.parent):-1;
 if(dialog){
  if(operation.news&&Object.keys(newsNeedingTranslation(operation.news)).length) {
   $('section-progress').textContent='영어 번역을 준비하는 중입니다…';
  }
 }
 try{
  current={...current,...await api(`/api/structure?page=${encodeURIComponent(current.page)}`,{method:'POST',body:{...payload(),operation}})};
 }finally{
  if(dialog){
   $('section-progress').textContent='';
  }
 }
 dialog?.close();
 changes={};projectChanges={};
 if(newsGroupIndex>=0){
  const group=current.sections.filter(s=>s.kind==='infoGroup')[newsGroupIndex];
  const first=current.sections.find(s=>s.parent===group?.id&&s.kind==='news');
  if(first)revealSection(first.id);
 }else if(operation.action==='add'){
 const title=operation.title||templateNames[operation.template];
 const candidates=current.sections.filter(s=>s.title===title);
 if(candidates.length)revealSection(candidates.at(-1).id);
 }
 await loadPages();renderFields();notice('구성을 초안에 저장했습니다. 발행하면 홈페이지에 반영됩니다.');
});}
let addParent,addPlacement,addHeading;
const sectionForm=$('section-form'),sectionDialog=$('section-dialog');
sectionDialog.oncancel=event=>{if(busy)event.preventDefault();};
const newsDate=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'});
function updateSectionForm(){
 const isNews=$('section-type').value==='news';
 $('section-news-fields').hidden=!isNews;
 $('section-news-fields').disabled=!isNews;
 $('section-basic-fields').hidden=isNews;
 $('section-dialog-title').textContent=isNews?'News 추가':addHeading;
 $('section-error').textContent='';
}
function openAdd(parent,types,placement={}){
 addPlacement=placement;
 addParent=parent?.id||null;
 addHeading=parent?`${parent.title}에 추가`:'새 섹션 추가';
 sectionForm.reset();
 sectionForm.elements.dateKo.value=newsDate.format(new Date());
 const options=$('section-type');
 options.replaceChildren(...types.map(type=>new Option(templateNames[type],type)));
 $('section-type-label').hidden=types.length===1&&types[0]==='news';
 updateSectionForm();
 sectionDialog.showModal();
 if(options.value==='news')sectionForm.elements.titleKo.focus();
}
$('section-type').onchange=updateSectionForm;
sectionForm.onsubmit=event=>{
 event.preventDefault();
 const template=$('section-type').value;
 const operation={...addPlacement,action:'add',parent:addParent,template,title:$('section-name').value};
 if(template==='news'){
  const news=Object.fromEntries(new FormData(sectionForm));
  if(!news.titleKo.trim()&&!news.titleEn.trim()){
   $('section-error').textContent='한국어 또는 English 제목을 입력해 주세요.';
   sectionForm.elements.titleKo.focus();
   return;
  }
  operation.news=news;
 }
 $('section-error').textContent='';
 performStructure(operation,sectionDialog);
};
$('undo-structure').onclick=()=>run(async()=>{
 if(dirty()&&!await confirmAction('구성 되돌리기','현재 편집 중인 문구와 마지막 구성 변경을 이전 상태로 되돌릴까요?','되돌리기'))return;
 current={...current,...await api(`/api/undo?page=${encodeURIComponent(current.page)}`,{method:'POST',body:{...payload(),changes:{},project:current.project}})};changes={};projectChanges={};await loadPages();renderFields();notice('마지막 구성 변경을 되돌렸습니다.');
});
function payload() { return { revision: current.revision, draftId: current.draftId, baseSha: current.baseSha, changes,
  ...(current.project&&{project:projectValue(),baseCard:current.baseCard}) }; }
async function save() {
  current = {...current,...await api(`/api/draft?page=${encodeURIComponent(current.page)}`, { method: 'POST', body: payload() })};
  changes = {};projectChanges={}; await loadPages(); renderFields();
}
function confirmAction(title, message, label = '확인') {
  return new Promise(resolve => {
    const dialog = $('confirm-dialog'); $('confirm-title').textContent = title; $('confirm-message').textContent = message; $('confirm-yes').textContent = label;
    let finished = false;
    const done = value => { if (finished) return; finished = true; dialog.close(); resolve(value); };
    $('confirm-yes').onclick = () => done(true); $('confirm-no').onclick = () => done(false);
    dialog.oncancel = e => { e.preventDefault(); done(false); }; dialog.showModal();
  });
}

$('logout').onclick = async () => {
  if (busy) return;
  if (!await leavePage()) return;
  try{await service.logout();}catch(e){notice(e.message,true);return;}
  clearTimeout(pollingTimer);
  current = null; changes = {}; projectChanges={}; catalog=null; pages = []; imageCache.clear(); $('preview-frame').srcdoc = ''; $('fields').replaceChildren(); $('pages').replaceChildren();$('project-cards').replaceChildren();
  for (const u of objectURLs) URL.revokeObjectURL(u); objectURLs.clear(); showLogin(); notice('로그아웃했습니다.');
};
$('field-search').oninput = renderFields;
$('tabs').onclick = e => { const b = e.target.closest('[data-tab]'); if(b)switchTab(b.dataset.tab); };
$('save').onclick = () => run(async () => { await save(); notice('초안을 저장했습니다. 홈페이지에는 아직 반영되지 않았습니다.'); });
$('publish').onclick = () => run(async () => {
  const project=projectValue();
  const message=project?`${project.title} · ${statuses[project.status].label}\n${statuses[project.status].description}`:
    `${current.page===INTRO_PATH?'HOME 영어 소개':current.page}의 초안을 공개 홈페이지에 반영할까요? 변경사항과 업로드 파일은 공개 GitHub 저장소에 기록됩니다.`;
  if (!await confirmAction('홈페이지에 반영',message,'반영')) return;
  if (dirty() || !current.revision) await save();
  const result = await api(`/api/publish?page=${encodeURIComponent(current.page)}`, { method: 'POST', body: { revision: current.revision, draftId: current.draftId } });
  notice(result.unchanged ? (project?'프로젝트 상태와 편집 내용을 저장했습니다.':'발행된 내용과 같습니다.') : 'GitHub에 저장했습니다. 홈페이지에 실시간으로 반영하고 있습니다.');
  if (result.cleanupPending) notice('GitHub 반영은 완료되었습니다. 초안 정리에 실패했으므로 수정 이력을 확인한 뒤 초안을 정리해 주세요.');
  await loadPages(); await openPage(current.page,activeTab);
  if (!result.unchanged) pollDeployment(result.sha, 0);
});
$('delete-project').onclick = () => run(async () => {
  const title = projectValue().title;
  if (!await confirmAction('프로젝트 삭제', `“${title}”의 홈 카드, 상세 페이지, 이 브라우저의 초안을 삭제할까요?`, '삭제')) return;
  setProjectField('status','hidden');
  await save();
  const result=await api(`/api/publish?page=${encodeURIComponent(current.page)}`,{method:'POST',body:{
    revision:current.revision,draftId:current.draftId,removeProject:true
  }});
  await loadPages();await showProjects();
  notice(result.cleanupPending?'사이트에서 삭제했습니다. 브라우저 초안은 목록에서 확인해 주세요.':'프로젝트를 삭제했습니다.');
});
async function pollDeployment(sha, count) {
  clearTimeout(pollingTimer);
  try {
    const result = await api(`/api/deployment?sha=${sha}`);
    if (result.status === 'completed') {
      notice(result.conclusion === 'success' ? (result.live?'홈페이지에 반영되었습니다. 열려 있는 홈페이지도 자동으로 갱신됩니다.':'홈페이지 배포가 완료되었습니다.') : 'GitHub에는 저장했지만 홈페이지 배포가 완료되지 않았습니다. 배포 이력을 확인해 주세요.', result.conclusion !== 'success');
      if(result.live)return;
      const link = document.createElement('a'); link.href = result.url; link.textContent = '배포 이력 ↗'; link.target = '_blank'; link.rel = 'noopener'; $('notice').append(link); return;
    }
    if (count < 20 && token) pollingTimer = setTimeout(() => pollDeployment(sha, count+1), 2000);
    else notice('GitHub에 저장했습니다. 배포가 계속 진행 중입니다. GitHub Actions에서 상태를 확인해 주세요.');
  } catch { notice('GitHub에 저장했습니다. 배포 상태는 GitHub Actions에서 확인해 주세요.'); }
}
$('preview').onclick = () => run(async () => {
  const { html } = await api(`/api/preview?page=${encodeURIComponent(current.page)}`, { method: 'POST', body: payload() });
  const doc = new DOMParser().parseFromString(html, 'text/html');
  await resolvePreviewUploads(doc, siteOrigin, localImage);
  previewController?.abort();
  previewController = new AbortController();
  const { signal } = previewController;
  const frame=$('preview-frame'), page=current.page===INTRO_PATH?'index.html':current.page, sequence=String(++previewSequence);
  doc.documentElement.dataset.adminPreviewPage=page;
  doc.documentElement.dataset.adminPreviewSequence=sequence;
  frame.addEventListener('load', function mount() {
    const preview=frame.contentDocument;
    if(preview?.documentElement.dataset.adminPreviewSequence!==sequence)return;
    frame.removeEventListener('load',mount);
    mountPortfolioPreview(preview,{siteOrigin,page,loadHome:loadPreviewHome,signal});
    preview.addEventListener('click',event=>{
      if(event.target.closest('a'))event.preventDefault();
    },{signal});
  },{signal});
  frame.srcdoc = '<!doctype html>' + doc.documentElement.outerHTML;
  $('preview-dialog').showModal();
});
$('preview-dialog').addEventListener('close',()=>{
  previewController?.abort();
  $('preview-frame').removeAttribute('srcdoc');
});
$('mobile-preview').onclick = () => { const mobile = $('preview-frame').classList.toggle('mobile'); $('mobile-preview').textContent = mobile ? '전체 폭' : '모바일 폭'; };
for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => $(b.dataset.close).close();
$('discard').onclick = () => run(async () => {
  const message=current.project&&!current.baseSha?'이 브라우저에 저장한 상세 내용과 미저장 변경사항이 삭제됩니다. 사이트에 표시 중인 카드는 유지됩니다.':
    '저장한 초안과 화면의 미저장 변경사항을 버릴까요? 현재 발행된 홈페이지는 유지됩니다.';
  if (!await confirmAction('초안 버리기',message,'초안 버리기')) return;
  await api(`/api/draft?page=${encodeURIComponent(current.page)}`, { method: 'DELETE', body: { revision: current.revision, draftId: current.draftId } });
  await loadPages();
  if(current.project&&(!current.baseSha||reviewingPublished()&&!current.published))await showProjects();
  else await openPage(current.page,activeTab);
  notice('초안을 버렸습니다.');
});
$('new-project').onclick = () => run(async () => {
  if (!await leavePage()) return;
  $('project-form').reset(); $('project-error').textContent='';const select = $('project-form').elements.template; select.replaceChildren(new Option('빈 상세 페이지',''));
  for (const page of pages.filter(p => !core(p.path) && !p.newPage)) { const option = document.createElement('option'); option.value = page.path; option.textContent = page.path; select.append(option); }
  $('project-dialog').showModal();
});
$('project-form').onsubmit = e => { e.preventDefault(); run(async () => {
  const form = new FormData(e.target); const page = form.get('slug')+'.html';
  await api('/api/projects', { method: 'POST', body: { title: form.get('title'), page, template: form.get('template') } });
  $('project-dialog').close(); await loadPages(); await openPage(page); notice('새 프로젝트를 임시저장했습니다. 썸네일과 사이트에 반영할 상태를 설정하세요.');
}); };
$('file-upload').onchange = () => { const file = $('file-upload').files[0]; $('file-upload').value = ''; if (!file) return;
  run(async () => {
    const field=projectUpload?null:current.fields.find(f=>f.id===uploadField);
    if(isPDFLink(field)&&file.type!=='application/pdf')throw new Error('PDF 파일을 선택해 주세요.');
    if((['video','source'].includes(field?.tag)&&!['poster','srcset'].includes(field?.attribute))&&file.type!=='video/mp4')throw new Error('영상은 MP4 파일로 선택해 주세요.');
    if((projectUpload||field?.tag==='img'||['poster','srcset'].includes(field?.attribute))&&!file.type.startsWith('image/'))throw new Error('이미지 파일을 선택해 주세요.');
    notice(file.type==='application/pdf'?'PDF를 저장하고 있습니다…':file.type==='video/mp4'?'영상을 저장하고 있습니다…':'이미지 용량을 최적화하고 있습니다…');
    const optimized=await optimizeImage(file);
    const result = await api('/api/uploads', { method: 'POST', body: optimized.file });
    if(projectUpload)setProjectField(projectUpload,result.url);
    else changes[uploadField] = file.type==='application/pdf' ? new URL(result.url, siteOrigin).href : result.url;
    projectUpload=null;renderFields();updateButtons();notice(optimized.note+' · 초안에 연결했습니다.');
  });
};
let mediaItems=[],mediaTarget=null;
const videoFile=item=>/\.mp4$/i.test(item.name);
const sizeLabel=size=>size>=1048576?(size/1048576).toFixed(1)+' MB':Math.round(size/1024)+' KB';
async function openMedia(target=null){
 mediaTarget=target;
 const field=current?.fields.find(f=>f.id===target);
 $('media-kind').value=target?((['video','source'].includes(field?.tag)&&!['poster','srcset'].includes(field?.attribute))?'video':'image'):'all';$('media-kind').disabled=!!target;
 await run(async()=>{mediaItems=(await api('/api/media')).files;$('media-search').value='';renderMedia();$('media-dialog').showModal();});
}
function renderMedia(){
 const grid=$('media-grid');grid.replaceChildren();
 const query=$('media-search').value.toLowerCase();
 $('media-status').textContent=mediaItems.length+'개 파일 · '+(mediaTarget?'선택하면 현재 파일이 교체됩니다.':'발행한 파일은 다른 기기에서도 사용할 수 있습니다.');
 for(const item of mediaItems.filter(x=>($('media-kind').value==='all'||(videoFile(x)?'video':'image')===$('media-kind').value)&&((x.label||'')+' '+x.name).toLowerCase().includes(query))){
  const card=document.createElement('article');card.className='media-card';
  const img=document.createElement(videoFile(item)?'video':'img');if(videoFile(item)){img.controls=true;img.preload='metadata';img.playsInline=true;img.setAttribute('aria-label',item.label||item.name);}else{img.alt=item.label||item.name;img.loading='lazy';img.referrerPolicy='no-referrer';}localImage(item.url).then(src=>img.src=src);card.append(img);
  const label=document.createElement('p');label.textContent=item.label||item.name;card.append(label);
  const meta=document.createElement('small');meta.textContent=sizeLabel(item.size)+' · '+(item.published?'GitHub 저장됨':'이 브라우저의 임시 파일');card.append(meta);
  const action=(name,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=name;b.onclick=fn;card.append(b);};
  if(mediaTarget)action(videoFile(item)?'이 영상 사용':'이 이미지 사용',()=>{
   if (['thumbnail','mobileThumbnail'].includes(mediaTarget))setProjectField(mediaTarget,item.url);
   else changes[mediaTarget]=item.url;
   $('media-dialog').close();renderFields();updateButtons();
  });
  action('주소 복사',async()=>{try{await navigator.clipboard.writeText(new URL(item.url,siteOrigin).href);$('media-status').textContent='파일 주소를 복사했습니다.';}catch{$('media-status').textContent=new URL(item.url,siteOrigin).href;}});
  if(!localPreview&&!item.published)action('GitHub에 저장',()=>run(async()=>{await api('/api/media',{method:'POST',body:{name:item.name}});mediaItems=(await api('/api/media')).files;renderMedia();}));
  if(!localPreview)action('삭제',()=>run(async()=>{
   if([...Object.values(changes),...Object.values(projectChanges)].some(value=>String(value).includes(item.url)))throw new Error('현재 편집 중인 파일입니다. 먼저 연결을 변경해 주세요.');
   if(!window.confirm('이 파일을 보관함에서 삭제할까요? 페이지나 저장된 초안에서 사용 중이면 삭제되지 않습니다.'))return;
   await api('/api/media',{method:'DELETE',body:{name:item.name}});mediaItems=(await api('/api/media')).files;renderMedia();
  }));
  grid.append(card);
 }
}
$('media-library').onclick=()=>openMedia();
$('media-search').oninput=renderMedia;
$('media-kind').onchange=renderMedia;
$('media-upload').onclick=()=>{const kind=$('media-kind').value;$('media-files').accept=kind==='video'?'video/mp4':kind==='image'?'image/png,image/jpeg,image/gif,image/webp':'image/png,image/jpeg,image/gif,image/webp,video/mp4';$('media-files').click();};
$('media-files').onchange=()=>{const files=[...$('media-files').files];$('media-files').value='';if(!files.length)return;
 run(async()=>{
  for(const [index,file]of files.entries()){
   $('media-status').textContent=(index+1)+'/'+files.length+' · '+file.name+(file.type==='video/mp4'?' 업로드 중…':' 최적화 중…');
   const optimized=await optimizeImage(file);
   const result=await api('/api/uploads',{method:'POST',body:optimized.file});
   await api('/api/media',{method:'POST',body:{name:result.name}});
   notice(file.name+' · '+optimized.note+' · GitHub 저장 완료');
  }
  mediaItems=(await api('/api/media')).files;renderMedia();
 });
};
$('history').onclick = () => window.open('https://github.com/jayyoungjun-kim/jayyoungjun-kim.github.io/commits/master/', '_blank', 'noopener');
$('remote-preview').onclick = () => window.open(`https://jayyoungjun-kim.github.io/${current.page === INTRO_PATH ? 'index.html' : current.page}`, '_blank', 'noopener');
$('export-draft').onclick = () => run(async () => {
  const content = await api(`/api/backup?page=${encodeURIComponent(current.page)}`, {method:'POST',body:payload()});
  const url = URL.createObjectURL(new Blob([JSON.stringify(content,null,2)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = `${current.page.replaceAll('/','-')}-draft.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  notice('초안과 연결된 임시 파일을 백업했습니다. 토큰은 포함되지 않습니다.');
});
window.addEventListener('pagehide', () => { liveSync?.stop();syncEpoch++;service.disconnect(); token=false; });
window.addEventListener('pageshow', e => { if(e.persisted)showLogin(true); });
window.addEventListener('beforeunload', e => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });
const refreshSidebar=fitSidebar();
setup();
