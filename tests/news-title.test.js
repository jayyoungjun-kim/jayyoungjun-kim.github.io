import test from 'node:test';
import assert from 'node:assert/strict';
import {inspect,applyEdits} from '../lib/content.js';
import {newsTitleHTML,readNewsTitle} from '../lib/news-title.js';
test('News title links add one styled arrow, update, round-trip and remove together',()=>{
 let source='<div class="info-container"><div class="info-title">News</div><div class="info-section-activity"><div class="info-section-public-title">A &amp; B</div><div class="info-section-public-body-kr">본문 그대로</div></div></div>';
 const edit=(title,href)=>{const f=inspect(source,'info.html').fields.find(f=>f.newsTitle);source=applyEdits(source,'info.html',{[f.id]:newsTitleHTML(title,href)});};
 edit('A & B','https://example.com/?x=1&y=2');assert.match(source,/A &amp; <span class="news-title-ending">B&nbsp;<span class="outbound-link" aria-hidden="true">↗<\/span><\/span><\/a>/);assert.match(source,/target="_blank" rel="noreferrer"/);
 let f=inspect(source,'info.html').fields.find(f=>f.newsTitle);assert.deepEqual(readNewsTitle(f.value),{title:'A & B',href:'https://example.com/?x=1&y=2'});assert.equal(applyEdits(source,'info.html',{[f.id]:f.value}),source);
 edit('새 제목','https://example.org');assert.equal((source.match(/↗/g)||[]).length,1);assert.match(source,/본문 그대로/);
 edit('새 제목','');assert.ok(!source.includes('<a '));assert.ok(!source.includes('↗'));assert.ok(source.includes('새 제목'));
 assert.throws(()=>edit('제목','javascript:alert(1)'));assert.throws(()=>edit('제목','https://user:password@example.com'));
});

test('an Info news item has separately editable Korean and English titles for the same destination', () => {
  const href='https://example.com/news';
  const source=`<div class="contents"><div class="info-container"><div class="info-title">News</div>
    <div class="info-section-activity">
      <div class="info-section-public-title" data-locale="ko" lang="ko">${newsTitleHTML('디자인 뉴스',href)}</div>
      <div class="info-section-public-title" data-locale="en" lang="en">${newsTitleHTML('Design News',href)}</div>
    </div>
  </div></div>`;
  const model = inspect(source, 'info.html');
  const news = model.sections.filter(section => section.kind === 'news');
  assert.ok(news.length);
  for (const item of news) {
    const parts = model.sections.filter(section => section.parent === item.id);
    const titles = model.fields.filter(field => field.newsTitle && parts.some(part => part.fieldIds.includes(field.id)));
    assert.deepEqual(titles.map(field => field.locale), ['ko', 'en']);
    const [korean, english] = titles.map(field => readNewsTitle(field.value));
    assert.match(korean.title, /\p{Script=Hangul}/u);
    assert.doesNotMatch(english.title, /\p{Script=Hangul}/u);
    assert.equal(english.href, korean.href);
  }

  const [korean, english] = model.fields.filter(field => field.newsTitle);
  const edited = applyEdits(source, 'info.html', { [english.id]: newsTitleHTML('Updated English title', readNewsTitle(english.value).href) });
  const [editedKorean, editedEnglish] = inspect(edited, 'info.html').fields.filter(field => field.newsTitle);
  assert.equal(editedKorean.value, korean.value);
  assert.equal(readNewsTitle(editedEnglish.value).title, 'Updated English title');
});
