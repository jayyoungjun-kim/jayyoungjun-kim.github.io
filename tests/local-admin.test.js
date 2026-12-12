import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { readFileSync } from 'node:fs';
import { BrowserStore } from '../lib/storage.js';
import { LocalAdmin } from '../lib/service.js';
import { GitHub } from '../lib/github.js';
import { homeProjects } from '../lib/projects.js';
const repository={GITHUB_OWNER:'jayyoungjun-kim',GITHUB_REPO:'jayyoungjun-kim.github.io',GITHUB_BRANCH:'master'};
const site='https://jayyoungjun-kim.github.io';
const publishedPdf = 'assets/uploads/00000000-0000-4000-8000-000000000001.pdf';
const infoSource = `<!doctype html>
<html lang="ko">
<head><title>Info</title><script src="example.js"></script></head>
<body>
  <div class="info-section">
    <div class="info-section-body-kr">기존 소개 문구</div>
    <div class="info-section-download"><a href="/${publishedPdf}">이력서</a></div>
  </div>
</body>
</html>`;
async function fixture() {
  const indexedDB=new IDBFactory(),store=new BrowserStore(indexedDB);
  const files=new Map(['index.html','29cm-gift-curation.html','JavaScript/script.js'].map(page=>[page,{sha:page,source:readFileSync(new URL('../'+page,import.meta.url),'utf8')}]));
  files.set('info.html', { sha: 'info.html', source: infoSource });
  const writes=[];
  const github={env:{},async connect(){return{login:'jayyoungjun-kim'};},async file(page){assert.ok(files.has(page));return structuredClone(files.get(page));},async optionalFile(page){return files.has(page)?structuredClone(files.get(page)):null;},
    async pages(){return{head:{sha:'a'.repeat(40)},pages:[...files].map(([path,f])=>({path,sha:f.sha}))};},
    async publish(input){
      assert.equal(files.get(input.page)?.sha||null,input.baseSha);
      writes.push(input);
      if(input.home){
        assert.equal(files.get('index.html').sha,input.home.baseSha);
        files.set('index.html',{source:input.home.source,sha:'home-'+writes.length});
      }
      if(input.deleting)files.delete(input.page);
      else files.set(input.page,{source:input.source,sha:'detail-'+writes.length});
      return{sha:'f'.repeat(40)};
    },
    async request(route) {
      if (route === `/contents/${publishedPdf}?ref=${repository.GITHUB_BRANCH}`) {
        return { type: 'file', path: publishedPdf };
      }
      throw Object.assign(new Error('not found'), { status: 404 });
    }
  };
  const admin=new LocalAdmin(repository,site,{store,githubFactory:env=>{github.env=env;return github;}});
  await admin.connect('github_pat_testonly');
  return{admin,store,indexedDB,files,writes,github};
}
test('local draft, preview, backup and publish preserve the live source until publish',async()=>{
  const {admin,store,files,writes}=await fixture();
  const original=files.get('info.html').source;
  const data=await admin.request('/api/page?page=info.html');
  const field = data.fields.find(f => f.rich && f.label === 'info section body kr');
  assert.ok(field);
  const saved=await admin.request('/api/draft?page=info.html',{method:'POST',body:{...data,changes:{[field.id]:'새 문구'}}});
  assert.equal(files.get('info.html').source,original);assert.equal(writes.length,0);
  const rendered=await admin.request('/api/preview?page=info.html',{method:'POST',body:{...saved,changes:{}}});
  assert.ok(rendered.html.includes('새 문구'));assert.ok(!rendered.html.includes('<script'));
  const backup=await admin.request('/api/backup?page=info.html',{method:'POST',body:{...saved,changes:{}}});
  assert.ok(backup.source.includes('새 문구'));assert.ok(!JSON.stringify(backup).includes('github_pat_'));
  await admin.request('/api/publish?page=info.html',{method:'POST',body:saved});
  assert.equal(writes.length, 1);
  assert.ok(writes[0].source.includes('새 문구'));
  assert.ok(writes[0].source.includes(`href="/${publishedPdf}"`));
  assert.deepEqual(writes[0].assets, []);
  assert.equal(await store.get('drafts', 'info.html'), null);
});
test('drafts survive a new browser-store connection; credentials do not persist',async()=>{
  const {admin,store,indexedDB,github}=await fixture();
  const data=await admin.request('/api/page?page=info.html');
  await admin.request('/api/draft?page=info.html',{method:'POST',body:{...data,changes:{}}});
  admin.disconnect();assert.equal(github.env.GITHUB_TOKEN,'');
  await assert.rejects(admin.request('/api/pages'),{status:401});
  const reopened=new BrowserStore(indexedDB);
  assert.ok(await reopened.get('drafts','info.html'));
  assert.ok(!JSON.stringify(await store.all('drafts')).includes('github_pat_'));
});
test('IndexedDB transactions prevent stale and simultaneously competing draft writes',async()=>{
  const {store}=await fixture();const row={page:'info.html',source:'old',baseSha:'sha'};
  const outcomes=await Promise.allSettled([store.save(row,{revision:0}),store.save({...row,source:'other'},{revision:0})]);
  assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1);
  const first=await store.get('drafts','info.html');await store.remove('info.html',first);
  const second=await store.save(row,{revision:0});assert.notEqual(first.draftId,second.draftId);
  await assert.rejects(store.save(row,first),{status:409});await assert.rejects(store.remove('info.html',first),{status:409});
});
test('upload bytes are local, included in backups and published atomically with the page',async()=>{
  const {admin,store,writes}=await fixture();
  const file=new Blob(['%PDF-1.5 example'],{type:'application/pdf'});
  const upload=await admin.request('/api/uploads',{method:'POST',body:file});assert.equal(writes.length,0);
  assert.equal(await (await admin.request('/api/uploads/'+upload.name)).text(),await file.text());
  let data=await admin.request('/api/page?page=info.html');const field=data.fields.find(f=>f.url&&f.value.includes('.pdf'));
  data=await admin.request('/api/draft?page=info.html',{method:'POST',body:{...data,changes:{[field.id]:upload.url}}});
  const backup=await admin.request('/api/backup?page=info.html',{method:'POST',body:{...data,changes:{}}});assert.equal(backup.uploads.length,1);
  await admin.request('/api/publish?page=info.html',{method:'POST',body:data});assert.equal(writes[0].assets.length,1);
  assert.equal(new TextDecoder().decode(writes[0].assets[0].bytes),await file.text());
  assert.ok(await store.get('uploads',upload.name));
});
test('new projects stay local and dirty field edits do not mis-target block operations',async()=>{
  const {admin,files}=await fixture();
  const created=await admin.request('/api/projects',{method:'POST',body:{page:'new-project.html',template:'29cm-gift-curation.html',title:'New Project'}});
  assert.equal(created.baseSha,null);assert.equal(files.has('new-project.html'),false);
  const home=await admin.request('/api/page?page=index.html');
  const updated=await admin.request('/api/block?page=index.html',{method:'POST',body:{...home,changes:{[home.fields[0].id]:'Long changed page title'},operation:{id:home.blocks[1].id,action:'duplicate'}}});
  assert.equal(updated.blocks[1].label,updated.blocks[2].label);
});

test('project status publishes only the correct surfaces and retains private detail for reopening',async()=>{
  const {admin,store,files,writes,github}=await fixture();
  const original=files.get('index.html').source;
  github.media=async()=>({files:[...new Set([...original.matchAll(/\/assets\/uploads\/([a-f0-9-]+\.(?:png|jpg|gif|webp))/g)].map(m=>m[1]))]
    .map(name=>({path:'assets/uploads/'+name}))});
  const projectPage='status-example.html';
  const open=()=>admin.request('/api/project?page='+projectPage);
  const save=(data,project,changes={})=>admin.request('/api/draft?page='+projectPage,{method:'POST',body:{...data,project,changes}});
  const publish=data=>admin.request('/api/publish?page='+projectPage,{method:'POST',body:data});
  const card=()=>homeProjects(files.get('index.html').source).cards.find(row=>row.page===projectPage)?.project;
  await admin.request('/api/projects',{method:'POST',body:{page:projectPage,title:'Status & Example'}});
  let data=await open();
  assert.equal(data.project.status,'draft');
  assert.equal(data.liveStatus,null);
  const detail=data.fields.find(field=>field.label==='project header body kr');
  const upload=()=>admin.request('/api/uploads',{method:'POST',body:new Blob([Uint8Array.of(255,216,255,0)],{type:'image/jpeg'})});
  const [desktop,mobile,privateFile]=await Promise.all([upload(),upload(),upload()]);
  const meta=data.fields.find(field=>field.label==='og:image · content');
  data=await save(data,{...data.project,status:'coming-soon',statusNote:'곧 공개 <예정>',thumbnail:desktop.url,mobileThumbnail:mobile.url},
    {[detail.id]:'공개 전 상세 설명',[meta.id]:privateFile.url});
  assert.equal(files.get('index.html').source,original);
  const backup=await admin.request('/api/backup?page='+projectPage,{method:'POST',body:data});
  assert.equal(backup.uploads.length,3);
  await publish(data);
  assert.equal(files.has(projectPage),false);
  assert.equal(card().status,'coming-soon');
  assert.equal(card().statusNote,'곧 공개 <예정>');
  assert.equal(card().mobileThumbnail,mobile.url);
  assert.deepEqual(writes[0].assets.map(a=>a.path).sort(),[desktop.url,mobile.url].map(url=>url.slice(1)).sort());
  assert.equal((await open()).projectApplied,true);
  assert.match((await store.get('drafts',projectPage)).source,/공개 전 상세 설명/);
  github.media=async()=>({files:[desktop.url,mobile.url].map(url=>({path:url.slice(1)}))});

  data=await open();
  await publish(await save(data,{...data.project,status:'published'}));
  assert.equal(card().status,'published');
  assert.equal(card().statusNote,'');
  assert.match(files.get(projectPage).source,/공개 전 상세 설명/);
  assert.deepEqual(writes[1].assets.map(a=>a.path),[privateFile.url.slice(1)]);
  assert.equal(await store.get('drafts',projectPage),null);

  data=await open();
  await publish(await save(data,{...data.project,status:'hidden'}));
  assert.equal(card(),undefined);
  assert.equal(files.has(projectPage),false);
  assert.equal((await open()).project.status,'hidden');
  assert.match((await open()).source,/공개 전 상세 설명/);
});

test('existing linkless TBU cards can be edited and reject a conflicting HOME card change',async()=>{
  const {admin,files,writes}=await fixture();
  const page='29cm-product-list.html', url='/api/project?page='+page;
  const data=await admin.request(url);
  assert.equal(data.project.status,'coming-soon');
  assert.equal(data.baseSha,null);
  assert.ok((await admin.request('/api/projects')).projects.some(p=>p.page===page&&p.title==='29CM Product List'));
  const saved=await admin.request('/api/draft?page='+page,{method:'POST',body:{...data,project:{...data.project,status:'hidden'}}});
  files.get('index.html').source=files.get('index.html').source.replace('alt="29CM Product List"','alt="Externally edited"');
  assert.equal((await admin.request(url)).conflict,true);
  await assert.rejects(admin.request('/api/publish?page='+page,{method:'POST',body:saved}),{status:409});
  assert.equal(writes.length,0);
});

test('v2 project edits preserve home tags and their year-based order',async()=>{
  const {admin,files,github}=await fixture();
  const home=files.get('index.html').source;
  github.media=async()=>({files:[{path:'assets/uploads/8d8b1e66-5f6d-5db8-b4b8-a2e506875dea.jpg'}]});
  const page='29cm-product-list.html';
  const product=await admin.request('/api/project?page='+page);
  assert.equal(product.project.tags,'App, E-commerce');
  assert.equal(product.project.sortYear,'2023');
  const data=await admin.request('/api/draft?page='+page,{method:'POST',body:{...product,project:{...product.project,status:'published'}}});
  await admin.request('/api/publish?page='+page,{method:'POST',body:data});
  const html=files.get('index.html').source;
  assert.match(html,/href="29cm-product-list.html"><div class="main-content-thumbnail">/);
  const updated=homeProjects(html).cards.find(card=>card.page===page).project;
  assert.equal(updated.tags,'App, E-commerce');
  assert.equal(updated.sortYear,'2023');
  assert.match(files.get(page).source,/class="project-container" data-project-category="product"/);
  assert.equal(homeProjects(html).cards.length,homeProjects(home).cards.length);

  const target='coinone-home.html';
  const moved=await admin.request('/api/project-order',{method:'POST',body:{page,target,position:'after'}});
  assert.equal(files.get('index.html').source,html);
  const {projects,homeDraft}=await admin.request('/api/projects');
  assert.equal(homeDraft,true);
  assert.equal(projects.findIndex(p=>p.page===page),projects.findIndex(p=>p.page===target)+1);
  const ordered=homeProjects(moved.source).cards.find(card=>card.page===page).project;
  assert.equal(ordered.sortYear,'2020');
});
test('connection verifies GitHub account and refuses another user',async()=>{
  const calls=[];
  const github=new GitHub({...repository,GITHUB_TOKEN:'github_pat_testonly'},async(url,options)=>{
    calls.push({url,options});return Response.json(url.endsWith('/user')?{login:'jayyoungjun-kim'}:{full_name:'jayyoungjun-kim/jayyoungjun-kim.github.io'});
  });
  assert.equal((await github.connect()).login,'jayyoungjun-kim');
  assert.ok(calls.every(c=>c.url.startsWith('https://api.github.com/')&&c.options.redirect==='error'&&c.options.credentials==='omit'));
  await assert.rejects(new GitHub({...repository,GITHUB_TOKEN:'test'},async()=>Response.json({login:'another-user'})).connect(),{status:403});
});
test('invalid token format, executable uploads and arbitrary repository paths are rejected',async()=>{
  const {admin}=await fixture();
  await assert.rejects(admin.request('/api/uploads',{method:'POST',body:new Blob(['<svg onload="alert(1)">'],{type:'image/svg+xml'})}),{status:422});
  await assert.rejects(admin.request('/api/page?page=server/auth.js'),{status:422});
  await assert.rejects(admin.connect('a-password'),{status:401});
});

test('section edits remap dirty offsets, persist undo and reject stale requests',async()=>{
 const {admin,store,writes}=await fixture();const original=await admin.request('/api/page?page=index.html');
 const card=original.sections.find(s=>s.kind==='card');
 const changed=await admin.request('/api/structure?page=index.html',{method:'POST',body:{...original,changes:{[original.fields[0].id]:'Changed longer title'},operation:{action:'duplicate',id:card.id}}});
 assert.equal(changed.sections.filter(s=>s.kind==='card').length,original.sections.filter(s=>s.kind==='card').length+1);assert.equal(changed.undoAvailable,true);
 await assert.rejects(admin.request('/api/structure?page=index.html',{method:'POST',body:{...original,operation:{action:'remove',id:card.id}}}),{status:409});
 const undone=await admin.request('/api/undo?page=index.html',{method:'POST',body:{...changed,changes:{}}});assert.equal(undone.sections.filter(s=>s.kind==='card').length,original.sections.filter(s=>s.kind==='card').length);assert.equal(undone.title,'Changed longer title');assert.equal(undone.undoAvailable,false);assert.equal(writes.length,0);assert.ok(await store.get('drafts','index.html'));
});

test('an outdated HOME draft exposes the current public home while retaining the draft for backup',async()=>{
  const {admin,files,store}=await fixture();
  const page='index.html';
  const original=files.get(page).source;
  const historical=original.replace('<div class="contents home-contents" lang="en">','<div class="contents home-contents" lang="en"><div class="main-profile">Previous profile</div>');
  assert.notEqual(historical,original);
  const saved=await store.save({page,source:historical,baseSha:'previous-home'}, {revision:0});
  const dashboard=await admin.request('/api/page?page=index.html');
  assert.equal(dashboard.conflict,true);
  assert.equal(dashboard.published.source,original);
  assert.equal(dashboard.published.revision,0);
  assert.ok(!dashboard.published.sections.some(section=>section.title==='소개 문구'));
  const backup=await admin.request('/api/backup?page=index.html',{method:'POST',body:dashboard});
  assert.equal(backup.source,historical);
  assert.equal((await store.get('drafts',page)).revision,saved.revision);
  await admin.request('/api/draft?page=index.html',{method:'DELETE',body:saved});
  const fresh=await admin.request('/api/page?page=index.html');
  assert.equal(fresh.source,original);
  assert.equal(fresh.conflict,false);
  assert.equal(fresh.published,undefined);
});

test('previous revisions of INFO and project details have a separate latest preview',async()=>{
  const {admin,files,store}=await fixture();
  for(const [path,route] of [['info.html','page'],['29cm-gift-curation.html','project']]){
    const live=files.get(path).source;
    const source=live.replace('</title>',' — Prior version</title>');
    await store.save({page:path,source,baseSha:'previous-page'},{revision:0});
    const result=await admin.request('/api/'+route+'?page='+path);
    assert.equal(result.conflict,true);
    assert.equal(result.published.source,live);
    assert.equal((await store.get('drafts',path)).source,source);
  }
});

test('the intro editor previews link edits as part of HOME and publishes them with its existing draft',async()=>{
  const {admin,files,writes}=await fixture();
  const page='JavaScript/script.js';
  const data=await admin.request('/api/page?page='+page);
  const next='https://example.com/updated-studio';
  const links=JSON.parse(data.fields.find(field=>field.id==='intro-links').value);
  links[0].url=next;
  const changes={'intro-links':JSON.stringify(links)};
  const preview=await admin.request('/api/preview?page='+page,{method:'POST',body:{...data,changes}});
  assert.match(preview.html,/home-project-grid/);
  assert.ok(preview.html.includes('href="'+next+'"'));
  assert.ok(!files.get(page).source.includes(next));
  const saved=await admin.request('/api/draft?page='+page,{method:'POST',body:{...data,changes}});
  const home=await admin.request('/api/page?page=index.html');
  const homePreview=await admin.request('/api/preview?page=index.html',{method:'POST',body:home});
  assert.ok(homePreview.html.includes('href="'+next+'"'));
  await admin.request('/api/publish?page='+page,{method:'POST',body:saved});
  assert.equal(writes[0].page,page);
  assert.ok(writes[0].source.includes(next));
});

test('adding a filled INFO News block saves both languages at the top as one draft',async()=>{
  const {admin,files,writes}=await fixture();
  const page='info.html';
  const published=readFileSync(new URL('../info.html',import.meta.url),'utf8');
  files.set(page,{sha:'info-news',source:published});
  const data=await admin.request('/api/page?page='+page);
  const parent=data.sections.find(s=>s.kind==='infoGroup'&&s.title==='News');
  const prevFirst=data.sections.find(s=>s.kind==='news'&&s.parent===parent.id).title;
  const news={
    dateKo:'2026-12 · 현재', dateEn:'December 2026 – Present',
    titleKo:'디자인 강연', titleEn:'Design talk',
    bodyKo:'첫 줄\n둘째 줄 <포트폴리오>', bodyEn:'First line\nSecond line',
    hrefKo:'https://example.com/ko', hrefEn:'https://example.com/en',
  };
  const operation={action:'add',template:'news',title:'',parent:parent.id,news};
  await assert.rejects(admin.request('/api/structure?page='+page,{method:'POST',body:{...data,operation:{...operation,news:{...news,hrefKo:'javascript:alert(1)'}}}}),{status:422});
  const draft=await admin.request('/api/structure?page='+page,{method:'POST',body:{...data,operation}});
  const entries=draft.sections.filter(s=>s.kind==='news');
  assert.equal(entries[1].title,prevFirst);
  const added=draft.source.slice(entries[0].start,entries[0].end);
  assert.match(added,/info-section-date-first[^>]*>2026-12 · 현재/);
  assert.match(added,/info-section-date-first[^>]*>December 2026 – Present/);
  assert.match(added,/첫 줄<br>둘째 줄 &lt;포트폴리오&gt;/);
  assert.match(added,/First line<br>Second line/);
  assert.ok(added.includes('href="https://example.com/ko"'));
  assert.ok(added.includes('href="https://example.com/en"'));
  assert.ok(draft.source.slice(entries[1].start,entries[1].end).includes('class="info-section-date"'));
  const preview=await admin.request('/api/preview?page='+page,{method:'POST',body:draft});
  assert.ok(preview.html.includes('https://example.com/en'));
  assert.equal(files.get(page).source,published);
  assert.equal(writes.length,0);
});

test('News creation translates only omitted Korean fields and keeps failed translations out of the draft',async()=>{
  const {admin,files,store}=await fixture();
  const page='info.html';
  files.set(page,{sha:'info-auto-translation',source:readFileSync(new URL('../info.html',import.meta.url),'utf8')});
  const data=await admin.request('/api/page?page='+page);
  const group=data.sections.find(s=>s.kind==='infoGroup'&&s.title==='News');
  const news={dateKo:'2026-12',titleKo:'디자인 강연',bodyKo:'한국어 본문',bodyEn:'Manually written copy.',hrefKo:'https://example.com/design'};
  const operation={action:'add',template:'news',title:'',parent:group.id,news};
  const add=()=>admin.request('/api/structure?page='+page,{method:'POST',body:{...data,operation}});
  admin.translateNews=async()=>{throw Object.assign(new Error('번역에 실패했습니다.'),{status:502});};
  await assert.rejects(add(),{status:502});
  assert.equal(await store.get('drafts',page),null);
  admin.translateNews=async fields=>{
    assert.deepEqual(fields,{titleEn:'디자인 강연'});
    return {titleEn:'Design Lecture'};
  };
  const saved=await add();
  const first=saved.sections.find(s=>s.kind==='news');
  const html=saved.source.slice(first.start,first.end);
  assert.match(html,/Design Lectur<span/);
  assert.match(html,/Manually written copy\./);
  assert.match(html,/info-section-date-first" data-locale="en" lang="en">2026-12/);
  assert.equal(html.match(/https:\/\/example\.com\/design/g).length,2);
});
