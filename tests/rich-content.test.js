import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {inspect,applyEdits} from '../lib/content.js';import {structure,changeStructure} from '../lib/sections.js';import {cleanRich} from '../lib/rich-text.js';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('ABOUT exposes localized titles, body copy, and footnotes as rich fields', () => {
  const source = read('about.html');
  const model = inspect(source, 'about.html');
  const item = model.sections.find(section => section.kind === 'aboutItem' && section.title === '과감하고 빠르게');
  const fields = model.sections.filter(section => section.parent === item.id)
    .flatMap(section => section.fieldIds)
    .map(id => model.fields.find(field => field.id === id));
  assert.equal(fields.length, 6);
  assert.ok(fields.every(field => field.rich));
  const [koreanTitle, englishTitle, koreanBody, englishBody, koreanNote, englishNote] = fields;
  assert.equal(koreanTitle.plain, '과감하고 빠르게');
  assert.equal(englishTitle.plain, 'Be Bold, Move Fast');
  assert.match(koreanBody.plain, /핵심가치가 있었습니다/);
  assert.match(englishBody.plain, /five core values, of which/);
  assert.ok(!fields.some(field => field.value === '1'));
  assert.match(koreanNote.value, /www\.facebook\.com/);
  assert.match(englishNote.value, /www\.facebook\.com/);
  assert.match(englishNote.plain, /Facebook shared its five core values/);
  assert.equal(applyEdits(source, 'about.html', {}), source);
});
test('INFO retains line breaks in one field and rich edits safely publish breaks and links', () => {
  const source = '<div class="info-section-body-kr">기존 첫 줄<br>기존 둘째 줄</div>';
  const { fields } = inspect(source, 'info.html');
  assert.equal(fields.length, 1);
  const [field] = fields;
  assert.equal(field.rich, true);
  assert.equal(field.value, '기존 첫 줄<br>기존 둘째 줄');
  assert.equal(cleanRich('첫 줄\n둘째 줄'), '첫 줄<br>둘째 줄');
  assert.equal(cleanRich('첫 줄<div>둘째 줄</div>'), '첫 줄<br>둘째 줄');

  const value = '첫 줄<br>둘째 줄 <strong>강조</strong> <a href="https://example.com/">링크</a>';
  const edited = applyEdits(source, 'info.html', { [field.id]: value });
  const safeLink = '<a href="https://example.com/" target="_blank" rel="noreferrer">링크</a>';
  assert.equal(edited, `<div class="info-section-body-kr">첫 줄<br>둘째 줄 <strong>강조</strong> ${safeLink}</div>`);
  assert.equal(cleanRich('<img src=x onerror="alert(1)"><script>alert(1)</script><b onclick="evil()">Safe</b>'), '<b>Safe</b>');
  assert.throws(() => cleanRich('<a href="javascript:alert(1)">bad</a>'));
});
test('a project section can contain multiple images and text, reorder atomically, and survive emptying',()=>{
 const p='29cm-gift-curation.html';let src=read(p);src=changeStructure(src,p,{action:'add',template:'story',title:'Combined'});
 let m=structure(src,p),s=m.sections.find(s=>s.title==='Combined'&&s.kind==='detail');assert.equal(s.children.length,2);
 src=changeStructure(src,p,{action:'add',parent:s.id,template:'image',title:''});m=structure(src,p);s=m.sections.find(s=>s.title==='Combined'&&s.kind==='detail');assert.equal(s.children.length,3);
 const snippet=src.slice(s.start,s.end);src=changeStructure(src,p,{action:'move',id:s.id,target:m.sections.find(s=>s.kind==='detail').id,position:'before'});assert.ok(src.includes(snippet));
 m=structure(src,p);s=m.sections.find(s=>s.title==='Combined'&&s.kind==='detail');assert.equal(m.sections.filter(s=>s.kind==='detail')[0].title,'Combined');
 for(let i=0;i<3;i++){src=changeStructure(src,p,{action:'remove',id:s.children[0]});m=structure(src,p);s=m.sections.find(x=>x.id===s.id);}
 assert.equal(s.children.length,0);src=changeStructure(src,p,{action:'add',parent:s.id,template:'image',title:''});assert.equal(structure(src,p).sections.find(x=>x.id===s.id).children.length,1);
});
test('editing a legacy project child does not merge neighboring sections',()=>{
 const p='29cm-gift-curation.html';let src=read(p),m=structure(src,p),groups=m.sections.filter(s=>s.kind==='detail'),s=groups[1];const body=m.sections.find(x=>x.parent===s.id&&x.title===s.title);assert.ok(body);
 src=changeStructure(src,p,{action:'remove',id:body.id});const next=structure(src,p).sections.filter(s=>s.kind==='detail');assert.equal(next.length,groups.length);assert.equal(next[2].title,groups[2].title);
});
