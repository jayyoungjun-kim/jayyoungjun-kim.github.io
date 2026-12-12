import { readHomeIntro } from '../JavaScript/home-intro.js';
import { inspect, applyEdits, changeBlock, cloneProject, preview, INTRO_PATH } from './content.js';
import { GitHub, isPage, isCorePage, toBase64 } from './github.js';
import { changeStructure } from './sections.js';
import { BrowserStore } from './storage.js';
import { HttpError, requireValue } from './errors.js';
import { completeNewsEnglish } from './news-translation.js';
import { blankProject, homeProjects, isProject, moveProjectCard, projectDefaults, projectSortYear, sameProject,
  setDetailCategory, updateHomeProject, validateProject } from './projects.js';

export class LocalAdmin {
  constructor(repository, siteOrigin, { store, githubFactory } = {}) {
    this.repository=repository;this.siteOrigin=siteOrigin;this.store=store;
    this.githubFactory=githubFactory || (env => new GitHub(env));this.github=null;
  }
  async connect(token) {
    requireValue(/^github_pat_[A-Za-z0-9_]+$/.test(token),401,'이 저장소 전용 fine-grained 토큰(github_pat_로 시작)을 입력해 주세요.');
    this.disconnect();
    const github=this.githubFactory({...this.repository,GITHUB_TOKEN:token});
    const user=await github.connect();
    if(!this.store)this.store=new BrowserStore();
    await this.store.ready;
    this.github=github;return user;
  }
  disconnect() { if(this.github)this.github.env.GITHUB_TOKEN='';this.github=null; }
  async translateNews() {
    throw new HttpError(503,'자동 번역에 연결할 수 없습니다. 영어를 직접 입력해 주세요.');
  }
  async edit(page,input) {
    const row=await this.store.get('drafts',page);
    if(row){requireValue(row.revision===input.revision&&row.draftId===input.draftId&&row.baseSha===input.baseSha,409,'초안이 변경되었습니다. 다시 불러와 주세요.');return row;}
    requireValue(input.revision===0,409,'초안이 이미 발행되거나 삭제되었습니다.');
    if(input.project&&isProject(page)) {
      const {row,card}=await this.projectData(page);
      requireValue(row.baseSha===input.baseSha&&sameProject(input.baseCard,card),409,'프로젝트 원본이 변경되었습니다. 다시 불러와 주세요.');
      return {...row,baseCard:card};
    }
    const file=await this.github.file(page);
    requireValue(file.sha===input.baseSha,409,'GitHub 원본이 변경되었습니다. 다시 불러와 주세요.');
    return {page,source:file.source,baseSha:file.sha,revision:0};
  }
  data(row, remoteSha) {
    const {fields,...data}=inspect(row.source,row.page);
    return {...data,source:row.source,page:row.page,fields:fields.map(({start,end,kind,...f})=>f),revision:row.revision,
      undoAvailable:!!row.undo?.length,draftId:row.draftId||null,baseSha:row.baseSha,updatedAt:row.updatedAt||null,
      conflict:remoteSha!==undefined&&remoteSha!==row.baseSha,
      ...(row.project&&{project:row.project,baseCard:row.baseCard??null,projectApplied:!!row.projectApplied})};
  }
  async projectData(page) {
    const [saved, file, home] = await Promise.all([
      this.store.get('drafts',page), this.github.optionalFile(page), this.github.file('index.html'),
    ]);
    const model = homeProjects(home.source);
    const card = model.cards.find(entry=>entry.page===page)?.project || null;
    requireValue(saved||file||card,404,'프로젝트를 찾을 수 없습니다.');
    const project = saved?.project || card || projectDefaults(page,{
      title:inspect((saved||file).source,page).title.replace(/ — Jay Youngjun Kim$/, ''),
      status:file?'published':'draft',
      category:file?'':model.categories[0]?.title||'',
    });
    const row = saved || {page,source:file?.source||blankProject(page,project.title,model.hasGrid),baseSha:file?.sha||null,revision:0};
    return {row:{...row,project,baseCard:saved?.project?saved.baseCard:card},card,
      categories:model.categories.map(category=>category.title),hasGrid:model.hasGrid,file,remoteSha:file?.sha||null};
  }
  async projectCatalog() {
    const [{head,pages}, drafts] = await Promise.all([this.github.pages(),this.store.all('drafts')]);
    const home=await this.github.file('index.html',head.sha);
    const homeDraft=drafts.find(row=>row.page==='index.html');
    const {cards,hasGrid}=homeProjects(home.source);
    const ordered=homeDraft?.baseSha===home.sha?homeProjects(homeDraft.source).cards:cards;
    if(hasGrid)ordered.sort((a,b)=>projectSortYear(b.project)-projectSortYear(a.project));
    const projects=new Map(cards.map(({page,project})=>[page,{...project,page,liveCategory:project.category,liveStatus:project.status}]));
    for(const {path} of pages.filter(p=>isProject(p.path))) {
      if(!projects.has(path))projects.set(path,{...projectDefaults(path,{status:'published'}),page:path,liveStatus:'published'});
    }
    for(const draft of drafts.filter(row=>isProject(row.page))) {
      const before=projects.get(draft.page);
      const local=draft.project||before||projectDefaults(draft.page,{
        title:inspect(draft.source,draft.page).title.replace(/ — Jay Youngjun Kim$/, '')
      });
      projects.set(draft.page,{...before,...local,page:draft.page,localDraft:!draft.projectApplied});
    }
    const result=[];
    for(const {page} of ordered)if(projects.has(page)){result.push(projects.get(page));projects.delete(page);}
    return {projects:[...result,...projects.values()],homeDraft:!!homeDraft};
  }
  async request(route,{method='GET',body:input={}}={}) {
    requireValue(this.github,401,'GitHub에 먼저 연결해 주세요.');
    const github=this.github,url=new URL(route,'https://admin.invalid'),path=url.pathname;
    if(path==='/api/pages') {
      const remote=await github.pages(),saved=await this.store.all('drafts');
      const pages=new Map(remote.pages.map(p=>[p.path,{...p,core:isCorePage(p.path)}]));
      for(const row of saved)pages.set(row.page,{...pages.get(row.page),path:row.page,draft:true,newPage:!row.baseSha,revision:row.revision,core:isCorePage(row.page)});
      return{pages:[...pages.values()],head:remote.head.sha};
    }
    if(path==='/api/deployment') {
      const sha=url.searchParams.get('sha');requireValue(/^[a-f0-9]{40}$/.test(sha||''),422,'발행 번호를 확인해 주세요.');
      const live=await github.request('/live-status');
      if(live.revision===sha||live.published?.includes(sha))return{status:'completed',conclusion:'success',live:true};
      const result=await github.request(`/actions/runs?head_sha=${sha}&per_page=20`);
      const run=result.workflow_runs.find(r=>/pages/i.test(r.name));
      return{status:run?.status||'queued',conclusion:run?.conclusion||null,url:run?.html_url||`https://github.com/${this.repository.GITHUB_OWNER}/${this.repository.GITHUB_REPO}/actions`};
    }
    if(path==='/api/media'&&method==='GET'){
      const remote=await github.media(),local=await this.store.all('uploads');
      const files=new Map(remote.files.map(f=>[f.path.split('/').pop(),{name:f.path.split('/').pop(),url:'/'+f.path,size:f.size,label:remote.catalog?.[f.path.split('/').pop()]?.label,published:true}]));
      for(const f of local)if(/\.(png|jpg|gif|webp|mp4)$/.test(f.name))files.set(f.name,{...files.get(f.name),name:f.name,label:f.label,url:'/assets/uploads/'+f.name,size:f.blob.size,published:files.has(f.name)});
      return {files:[...files.values()]};
    }
    if(path==='/api/media'&&['POST','DELETE'].includes(method)){
      const name=input.name;
      requireValue(typeof name==='string'&&/^[a-f0-9-]{36}\.(png|jpg|gif|webp|mp4)$/.test(name),422,'이미지 또는 영상을 선택해 주세요.');
      const file=await this.store.get('uploads',name);
      if(method==='POST'){
        requireValue(file,404,'업로드할 임시 파일이 없습니다.');
        return github.publishAsset(name,new Uint8Array(await file.blob.arrayBuffer()),undefined,file.label);
      }
      const remote=await github.pages(),assetPath='/assets/uploads/'+name;
      const drafts=await this.store.all('drafts');
      requireValue(!drafts.some(d=>d.source.includes(assetPath)||[d.project?.thumbnail,d.project?.mobileThumbnail].some(url=>url?.includes(assetPath))),409,'저장된 초안에서 사용 중인 파일입니다. 먼저 파일 연결을 변경해 주세요.');
      for(const page of remote.pages){
        const original=await github.file(page.path,remote.head.sha);
        requireValue(!original.source.includes(assetPath),409,page.path+'에서 사용 중인 파일입니다. 먼저 파일 연결을 변경하고 발행해 주세요.');
      }
      const media=await github.media(remote.head);let result={ok:true};
      if(media.files.some(f=>f.path==='assets/uploads/'+name))result=await github.publishAsset(name,null,remote.head);
      if(file)await this.store.mutate('uploads',name,()=>null);
      return result;
    }
    if(path==='/api/uploads'&&method==='POST') {
      requireValue(input instanceof Blob&&input.size<=8*1024*1024,413,'파일은 8MB 이하로 선택해 주세요.');
      const ext=detectFile(new Uint8Array(await input.slice(0,16).arrayBuffer()),input.type);
      const name=`${crypto.randomUUID()}.${ext}`;
      await this.store.mutate('uploads',name,()=>({name,blob:input,label:typeof input.name==='string'?input.name:name}));
      return{name,url:`/assets/uploads/${name}`};
    }
    if(path.startsWith('/api/uploads/')) {
      const row=await this.store.get('uploads',path.slice('/api/uploads/'.length));
      requireValue(row,404,'이 브라우저에 임시 파일이 없습니다.');return row.blob;
    }
    if(path==='/api/projects'&&method==='GET') return this.projectCatalog();
    if(path==='/api/projects'&&method==='POST') {
      requireValue(isProject(input.page)&&(!input.template||isProject(input.template)),422,'프로젝트 주소를 확인해 주세요.');
      requireValue(typeof input.title==='string'&&input.title.trim()&&input.title.length<200,422,'프로젝트 제목을 입력해 주세요.');
      const [existing,home]=await Promise.all([github.optionalFile(input.page),github.file('index.html')]);
      const model=homeProjects(home.source);
      requireValue(!existing&&!model.cards.some(card=>card.page===input.page),409,'같은 주소의 프로젝트가 있습니다.');
      const project=validateProject(projectDefaults(input.page,{title:input.title.trim(),category:model.categories[0]?.title||''}));
      const source=input.template?cloneProject((await github.file(input.template)).source,input.page,project.title):blankProject(input.page,project.title,model.hasGrid);
      return this.data(await this.store.save({page:input.page,baseSha:null,source,project,baseCard:null},{revision:0}));
    }
    if(path==='/api/project-order'&&method==='POST') {
      const page='index.html';
      const [draft,home]=await Promise.all([this.store.get('drafts',page),github.file(page)]);
      requireValue(!draft||draft.baseSha===home.sha,409,'홈 초안과 공개본이 충돌했습니다. HOME에서 확인해 주세요.');
      const row=draft||{page,source:home.source,baseSha:home.sha,revision:0};
      const model=homeProjects(row.source);
      const {cards}=model;
      const from=cards.find(card=>card.page===input.page),to=cards.find(card=>card.page===input.target);
      requireValue(from&&to&&from!==to&&from.project.category===to.project.category,422,'같은 홈 카테고리의 프로젝트를 선택해 주세요.');
      requireValue(['before','after'].includes(input.position),422,'이동 위치를 선택해 주세요.');
      const source=moveProjectCard(row.source,model,from,to,input.position);
      requireValue(source.length<650000,413,'홈 페이지가 너무 큽니다.');
      const undo=[...(row.undo||[]),row.source].slice(-10);
      return this.data(await this.store.save({...row,source,undo},row));
    }
    const page=url.searchParams.get('page');requireValue(isPage(page||''),422,'페이지를 선택해 주세요.');
    if(path==='/api/project'&&method==='GET') {
      requireValue(isProject(page),422,'프로젝트를 선택해 주세요.');
      const {row,card,categories,hasGrid,file,remoteSha}=await this.projectData(page);
      const data=this.data(row,remoteSha);
      const conflict=data.conflict||!sameProject(row.baseCard,card);
      const published=conflict&&file?this.data({page,source:file.source,baseSha:file.sha,revision:0}):null;
      return {...data,categories,hasGrid,liveStatus:card?.status||(remoteSha?'published':null),
        conflict,published};
    }
    if(path==='/api/page') {
      const usePublished=url.searchParams.get('published')==='1';
      const [row,file]=await Promise.all([usePublished?null:this.store.get('drafts',page),github.optionalFile(page)]);
      requireValue(row||file,404,'페이지를 찾을 수 없습니다.');
      const published=file&&{page,source:file.source,baseSha:file.sha,revision:0};
      const data=this.data(row||published,file?.sha||null);
      if(data.conflict)data.published=published?this.data(published):null;
      return data;
    }
    if(path==='/api/draft'&&method==='DELETE'){await this.store.remove(page,input);return{ok:true};}
    if(['/api/draft','/api/preview','/api/block','/api/backup','/api/structure','/api/undo'].includes(path)&&method==='POST') {
      const row=await this.edit(page,input);
      let source=applyEdits(row.source,page,input.changes||{});
      if(input.project&&isProject(page)){
        const project=validateProject(input.project);
        const before=row.project||input.baseCard;
        if(before&&project.title!==before.title&&path!=='/api/undo') {
          const fields=inspect(source,page).fields;
          const title=project.title+' — Jay Youngjun Kim';
          const titles=Object.fromEntries(fields.filter(f=>f.label.includes('project header title')||f.type==='meta'&&['title','og:title · content'].includes(f.label))
            .map(f=>[f.id,f.type==='meta'?title:project.title]));
          source=applyEdits(source,page,titles);
        }
        if(!row.project)row.baseCard=input.baseCard??null;
        row.project=project;
        row.projectApplied=false;
      }
      requireValue(source.length<650000,413,'페이지가 너무 큽니다.');
      if(path==='/api/backup') {
        const uploads=[];
        for(const name of uploadNames([source,row.project?.thumbnail,row.project?.mobileThumbnail].join(' '))) {
          const file=await this.store.get('uploads',name);
          if(file)uploads.push({name,type:file.blob.type,base64:toBase64(new Uint8Array(await file.blob.arrayBuffer()))});
        }
        return{format:'jay-portfolio-backup-v1',page,baseSha:row.baseSha,savedAt:new Date().toISOString(),source,uploads,...(row.project&&{project:row.project})};
      }
      if(path==='/api/preview') {
        if(page==='index.html'||page===INTRO_PATH) {
          const companion=page===INTRO_PATH?'index.html':INTRO_PATH;
          const [file,draft]=await Promise.all([github.file(companion),this.store.get('drafts',companion)]);
          const other=draft?.baseSha===file.sha?draft.source:file.source;
          const intro=readHomeIntro(page===INTRO_PATH?source:other);
          return{html:preview(page===INTRO_PATH?other:source,'index.html',this.siteOrigin,intro)};
        }
        return{html:preview(source,page,this.siteOrigin)};
      }
      if(path==='/api/structure') {
        const before=inspect(row.source,page).sections,after=inspect(source,page).sections;
        const operation={...input.operation};
        for(const key of ['id','parent','target'])if(operation[key]){const index=before.findIndex(s=>s.id===operation[key]);requireValue(index>=0,422,'섹션을 다시 선택해 주세요.');operation[key]=after[index].id;}
        if(page==='info.html'&&operation.action==='add'&&operation.template==='news'&&operation.news) {
          operation.news=await completeNewsEnglish(operation.news,fields=>this.translateNews(fields));
        }
        row.undo=[...(row.undo||[]),source].slice(-10);
        source=changeStructure(source,page,operation);
      }
      if(path==='/api/undo') {
        requireValue(!Object.keys(input.changes||{}).length,409,'먼저 현재 문구를 저장한 뒤 구성을 되돌려 주세요.');
        requireValue(row.undo?.length,422,'되돌릴 구성 변경이 없습니다.');
        row.undo=[...row.undo];source=row.undo.pop();
      }
      if(path==='/api/block') {
        const index=inspect(row.source,page).blocks.findIndex(b=>b.id===input.operation?.id);
        requireValue(index>=0,422,'블록을 다시 선택해 주세요.');
        source=changeBlock(source,page,{...input.operation,id:inspect(source,page).blocks[index].id});
      }
      return this.data(await this.store.save({...row,source},input));
    }
    if(path==='/api/publish'&&method==='POST') {
      const row=await this.store.get('drafts',page);
      requireValue(row&&row.revision===input.revision&&row.draftId===input.draftId,409,'발행할 초안을 먼저 저장해 주세요.');
      const removeProject=input.removeProject===true;
      requireValue(!removeProject||row.project?.status==='hidden',422,'삭제할 프로젝트를 확인해 주세요.');
      const assets=[];let size=0;
      let home, nextCard;
      const publishDetail=!row.project||row.project.status==='published';
      let detailSource=row.source, assetSource='';
      if(row.project) {
        const file=await github.file('index.html');
        const model=homeProjects(file.source);
        const previous=model.cards.find(card=>card.page===page)?.project||null;
        requireValue(sameProject(previous,row.baseCard),409,'홈 카드가 변경되었습니다. 최신 내용을 확인한 뒤 다시 반영해 주세요.');
        const source=updateHomeProject(file.source,model,page,row.project);
        if(source!==file.source) {
          requireValue(!await this.store.get('drafts','index.html'),409,'저장된 HOME 초안이 있습니다. 먼저 HOME에서 사이트에 반영하거나 초안을 버려 주세요.');
          requireValue(source.length<650000,413,'홈 페이지가 너무 큽니다.');
        }
        home={baseSha:file.sha,source};
        nextCard=homeProjects(source).cards.find(card=>card.page===page)?.project||null;
        if(nextCard)assetSource+=' '+nextCard.thumbnail+' '+nextCard.mobileThumbnail;
        const category=model.categories.find(group=>group.title===row.project.category);
        if(publishDetail&&category?.key)detailSource=setDetailCategory(detailSource,category.key);
      }
      if(publishDetail)assetSource+=' '+detailSource;
      const names=uploadNames(assetSource);
      const published=new Set(names.some(n=>/\.(png|jpg|gif|webp|mp4)$/.test(n))?(await github.media()).files.map(f=>f.path.split('/').pop()):[]);
      for(const name of names) {
        if(published.has(name))continue;
        const file=await this.store.get('uploads',name);
        if(file){
          size+=file.blob.size;requireValue(size<=24*1024*1024,413,'한 번에 발행하는 파일은 합계 24MB까지입니다.');
          assets.push({label:/\.(png|jpg|gif|webp|mp4)$/.test(name)?file.label:undefined,path:`assets/uploads/${name}`,bytes:new Uint8Array(await file.blob.arrayBuffer())});
        }else{
          try{await github.request(`/contents/assets/uploads/${name}?ref=${encodeURIComponent(this.repository.GITHUB_BRANCH)}`);}
          catch(e){if(e.status===404)throw new HttpError(422,'초안의 임시 파일을 찾을 수 없습니다. 다시 선택한 뒤 발행해 주세요.');throw e;}
        }
      }
      const result=await github.publish({page,source:detailSource,baseSha:row.baseSha,assets,
        ...(home&&{home,deleting:!publishDetail})});
      let cleanupPending=false;
      try{
        if(publishDetail||removeProject)await this.store.remove(page,input);
        else await this.store.save({...row,baseSha:null,baseCard:nextCard,projectApplied:true},input);
      }catch{cleanupPending=true;}
      return{...result,cleanupPending,siteUrl:`${this.siteOrigin}/${page===INTRO_PATH?'index.html':page}`};
    }
    if(path==='/api/unpublish'&&method==='POST') {
      requireValue(!isCorePage(page)&&!await this.store.get('drafts',page),409,'초안을 정리한 뒤 프로젝트 페이지를 내려 주세요.');
      const result=await github.publish({page,baseSha:input.baseSha,deleting:true});
      return{...result,message:'공개 페이지 파일을 내렸습니다. 홈 카드와 다른 페이지의 링크도 정리해 주세요. Git 이력은 남아 있습니다.'};
    }
    throw new HttpError(404,'요청한 기능을 찾을 수 없습니다.');
  }
}
function uploadNames(source){return[...new Set([...source.matchAll(/\/assets\/uploads\/([a-f0-9-]{36}\.(?:png|jpg|gif|webp|pdf|mp4))/g)].map(m=>m[1]))];}
export function detectFile(bytes,type){
  const head=String.fromCharCode(...bytes.subarray(0,12));
  if(type==='image/png'&&bytes[0]===137&&head.slice(1,8)==='PNG\r\n\x1a\n')return'png';
  if(type==='image/jpeg'&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return'jpg';
  if(type==='image/gif'&&/^GIF8[79]a/.test(head))return'gif';
  if(type==='image/webp'&&head.startsWith('RIFF')&&head.slice(8)==='WEBP')return'webp';
  if(type==='application/pdf'&&head.startsWith('%PDF-'))return'pdf';
  if(type==='video/mp4'&&head.slice(4,8)==='ftyp')return'mp4';
  throw new HttpError(422,'PNG, JPG, GIF, WebP, PDF, MP4 파일만 선택할 수 있습니다.');
}
