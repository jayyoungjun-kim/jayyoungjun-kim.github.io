import { parse } from 'parse5';
import { validateURL } from './content.js';
import { isCorePage, isPage } from './github.js';
import { requireValue } from './errors.js';

export const projectStatuses = ['draft', 'published', 'coming-soon', 'hidden'];
export const isProject = page => isPage(page) && !isCorePage(page);
const attr = (node, name) => node?.attrs?.find(a => a.name === name)?.value || '';
const has = (node, name) => attr(node, 'class').split(/\s+/).includes(name);
const find = (node, predicate) => {
  if (!node || predicate(node)) return node;
  for (const child of node.childNodes || []) {
    const found = find(child, predicate);
    if (found) return found;
  }
};
const text = (node, omit) => {
  if (!node || omit?.(node)) return '';
  if (node.nodeName === '#text') return node.value;
  return (node.childNodes || []).map(child => text(child, omit)).join('');
};
const plain = (node, omit) => text(node, omit).trim().replace(/\s+/g, ' ');
const esc = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const slug = value => value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 64);
const site = 'https://jayyoungjun-kim.github.io';

export function homeProjects(source) {
  const doc = parse(source, { sourceCodeLocationInfo: true });
  const root = find(doc, node => has(node, 'contents'));
  const grid = root?.childNodes.find(node => has(node, 'home-project-grid'));
  const categories = [], cards = [];
  for (const node of (grid||root)?.childNodes || []) {
    if (!has(node, 'main-content')) continue;
    const list = find(node, child => has(child, 'main-content-list'));
    if (!list?.sourceCodeLocation?.endTag) continue;
    const category = plain(find(node, child => has(child, 'main-content-title')));
    categories.push({ title: category, key: attr(node,'data-project-category'), insertAt: list.sourceCodeLocation.endTag.startOffset });
    for (const card of list.childNodes || []) {
      if (!has(card, 'main-content-list-img') || !card.sourceCodeLocation) continue;
      const title = plain(find(card, child => has(child, 'main-content-list-title')), child => has(child, 'badge-tbu'));
      const badge = find(card, child => has(child, 'badge-tbu'));
      const image = find(card, child => child.tagName === 'img');
      const mobile = find(card, child => child.tagName === 'source' && attr(child, 'media') === '(max-width: 767px)');
      const link = find(card, child => child.tagName === 'a');
      let path;
      if (link) {
        try {
          const url = new URL(attr(link, 'href'), site);
          if (url.origin === site) path = url.pathname.slice(1);
        } catch { /* Invalid links stay in the HOME editor. */ }
        if (!isProject(path)) continue;
      } else {
        if (!badge && !attr(card, 'data-project-page')) continue;
        path = attr(card, 'data-project-page') || (slug(title) + '.html');
        if (!isProject(path)) continue;
        // Give legacy cards distinct addresses if two titles produce the same slug.
        if (!attr(card, 'data-project-page') && cards.some(entry => entry.page === path)) {
          const base = slug(title);
          let suffix = 2;
          while (cards.some(entry => entry.page === base + '-' + suffix + '.html')) suffix++;
          path = base + '-' + suffix + '.html';
        }
      }
      const { startOffset: start, endOffset: end, startTag } = card.sourceCodeLocation;
      const tags = find(card, child => has(child,'main-content-tags'));
      const project = { title, category, summary: plain(find(card, child => has(child, 'main-content-list-category')&&!has(child,'project-status-note'))),
        status: link ? 'published' : 'coming-soon', thumbnail: attr(image, 'src'), mobileThumbnail: attr(mobile, 'srcset'),
        alt: attr(image, 'alt'), statusNote: plain(find(card, child => has(child, 'project-status-note'))),
        tags: (tags?.childNodes||[]).filter(child=>attr(child,'data-project-tag')).map(child=>plain(child)).join(', '),
        year: attr(card,'data-project-year'), sortYear: attr(card,'data-project-sort-year') };
      cards.push({ page: path, start, end, startTag, project });
    }
  }
  return { categories, cards, hasGrid:!!grid };
}

export function projectDefaults(page, overrides = {}) {
  return { title: page.replace(/\.html$/, '').replaceAll('-', ' '), category: '', summary: '', status: 'draft',
    thumbnail: '', mobileThumbnail: '', alt: '', statusNote: '', tags: '', year: '', sortYear: '', ...overrides };
}

export function validateProject(project) {
  requireValue(projectStatuses.includes(project?.status), 422, '프로젝트 공개 상태를 선택해 주세요.');
  const limits = { title: 180, category: 180, summary: 500, thumbnail: 4096, mobileThumbnail: 4096, alt: 500, statusNote: 500, tags:500, year:4, sortYear:4 };
  const result = { status: project.status };
  for (const [key, limit] of Object.entries(limits)) {
    const value = project[key];
    requireValue(typeof value === 'string' && value.length <= limit, 422, '프로젝트 정보를 확인해 주세요.');
    result[key] = value.trim().replace(/\s+/g, ' ');
  }
  requireValue(result.title, 422, '프로젝트 제목을 입력해 주세요.');
  requireValue(/^(\d{4})?$/.test(result.year)&&/^(\d{4})?$/.test(result.sortYear),422,'연도는 숫자 네 자리로 입력해 주세요.');
  for (const key of ['thumbnail', 'mobileThumbnail']) validateURL(result[key], { tag: 'img' });
  requireValue(!result.mobileThumbnail.includes(','), 422, '모바일 썸네일에는 이미지 주소 하나를 입력해 주세요.');
  return result;
}

export function sameProject(a, b) {
  return !a || !b ? a === b : Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every(key => a[key] === b[key]);
}

export const projectSortYear = project => Number(project.sortYear||project.year)||0;

export function moveProjectCard(source, model, card, target, position) {
  let markup=source.slice(card.start,card.end);
  if(model.hasGrid&&projectSortYear(card.project)!==projectSortYear(target.project)) {
    const opening=source.slice(card.start,card.startTag.endOffset);
    const targetYear=projectSortYear(target.project);
    markup=opening.replace(/\sdata-project-sort-year="[^"]*"/,'').replace(/>$/, ` data-project-sort-year="${targetYear||'0000'}">`) + markup.slice(opening.length);
  }
  const at=position==='before'?target.start:target.end;
  const edits=[{start:card.start,end:card.end,html:''},{start:at,end:at,html:'\n'+markup+'\n'}];
  for(const edit of edits.sort((a,b)=>b.start-a.start||b.end-a.end))source=source.slice(0,edit.start)+edit.html+source.slice(edit.end);
  return source;
}

export function updateHomeProject(source, model, page, project) {
  const existing = model.cards.filter(card => card.page === page);
  const visible = project.status === 'coming-soon' || project.status === 'published' && project.category;
  if (!visible) {
    for (const { start, end } of existing.reverse()) source = source.slice(0, start) + source.slice(end);
    return source;
  }
  const category = model.categories.find(group => group.title === project.category);
  requireValue(category, 422, '홈 카테고리를 선택해 주세요.');
  requireValue(project.thumbnail, 422, '홈에 카드가 표시되려면 썸네일을 추가해 주세요.');
  const [card] = existing;
  // Leave existing card markup and formatting intact for detail-only edits.
  if (card && sameProject(card.project, project)) return source;
  const image = `<img src="${esc(project.thumbnail)}" alt="${esc(project.alt)}">`;
  const thumbnail = project.mobileThumbnail
    ? `<picture><source media="(max-width: 767px)" srcset="${esc(project.mobileThumbnail)}">${image}</picture>` : image;
  const pending = project.status === 'coming-soon';
  const badge = pending ? ' <span class="badge badge-tbu">TBU</span>' : '';
  const note = pending && project.statusNote ? `<div class="main-content-list-category project-status-note">${esc(project.statusNote)}</div>` : '';
  const cover=model.hasGrid ? `<div class="main-content-thumbnail">${thumbnail}</div>` : thumbnail;
  const content = `${cover}<div class="main-content-list-title">${esc(project.title)}${badge}</div>`;
  const summary = project.summary ? `<div class="main-content-list-category">${esc(project.summary)}</div>` : '';
  const labels=project.tags.split(',').map(label=>label.trim()).filter(Boolean);
  const tags=model.hasGrid&&labels.length?`<div class="main-content-tags">${labels.map(label=>`<button type="button" class="project-tag" data-project-tag="${slug(label)||encodeURIComponent(label)}" aria-pressed="false">${esc(label)}</button>`).join('')}</div>`:'';
  const year=project.year?` data-project-year="${project.year}"`:'';
  const sortYear=project.sortYear?` data-project-sort-year="${project.sortYear}"`:'';
  const linkedContent=model.hasGrid?content:content+summary;
  const link=pending?linkedContent:`<a class="main-content-list-link" href="${page}">${linkedContent}</a>`;
  const html = `<div class="main-content-list-img" data-project-page="${page}"${year}${sortYear}>${link}${model.hasGrid?summary:''}${tags}${note}</div>`;
  const sameCategory = card?.project.category === project.category;
  const edits = existing.map((entry,index)=>({start:entry.start,end:entry.end,html:sameCategory&&index===0?html:''}));
  if(!sameCategory)edits.push({ start: category.insertAt, end: category.insertAt, html: '\n          ' + html + '\n        ' });
  for (const edit of edits.sort((a, b) => b.start - a.start)) source = source.slice(0, edit.start) + edit.html + source.slice(edit.end);
  return source;
}

export function blankProject(page, title, hasGrid=false) {
  const name = esc(title);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  ${hasGrid?'<script src="/JavaScript/site-language.js"></script>':''}
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${name} — Jay Youngjun Kim</title>
  <meta property="og:title" content="${name} — Jay Youngjun Kim">
  <meta property="og:url" content="${site}/${page}">
  <meta property="og:image" content="">
  <meta property="og:description" content="">
  <link rel="stylesheet" href="css/style.css">
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.8/dist/web/variable/pretendardvariable-dynamic-subset.css">
  ${hasGrid?'<script defer src="/JavaScript/navigation.js"></script>\n  <script type="module" src="/JavaScript/related-projects.js"></script>':''}
</head>
<body>
  <div class="container">
    <nav class="gnb-container">
      <a href="index.html" class="menu1 gnb-button">${hasGrid?'Home':'HOME'}</a>
      <a href="about.html" class="menu2 gnb-button">${hasGrid?'About':'ABOUT'}</a>
      <a href="info.html" class="menu3 gnb-button">${hasGrid?'Info':'INFO'}</a>
    </nav>
    <main class="contents">
      <div class="project-container">
        <div class="project-header">
          <h1 class="project-header-title">${name}</h1>
          ${hasGrid?'<div class="project-header-details">':''}
          <div class="project-header-body-kr" data-locale="ko" lang="ko"><!--cms-empty--></div>
          <div class="project-header-body-en" data-locale="en" lang="en"><!--cms-empty--></div>
          ${hasGrid?'</div>':''}
        </div>
      </div>
    </main>
  </div>
</body>
</html>`;
}

export function setDetailCategory(source,key) {
  const doc=parse(source,{sourceCodeLocationInfo:true});
  const node=find(doc,child=>has(child,'project-container'));
  if(!node?.sourceCodeLocation?.startTag||attr(node,'data-project-category')===key)return source;
  const location=node.sourceCodeLocation;
  const previous=location.attrs?.['data-project-category'];
  const start=previous?.startOffset??location.startTag.endOffset-1;
  return source.slice(0,start)+`${previous?'':' '}data-project-category="${esc(key)}"`+source.slice(previous?.endOffset??start);
}
