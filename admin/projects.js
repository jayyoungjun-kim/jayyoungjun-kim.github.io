import { bindBlockSort } from './block-sort.js';

export const statuses = {
  draft: { label: '임시저장', description: '준비 중인 프로젝트입니다. 사이트에는 표시되지 않습니다.' },
  published: { label: '공개', description: '홈 카드에서 상세 페이지를 열 수 있습니다. 홈 카테고리를 지정하면 카드가 표시됩니다.' },
  'coming-soon': { label: 'TBU', description: '홈에 썸네일과 TBU 배지를 표시합니다. 상세 페이지는 열리지 않습니다.' },
  hidden: { label: '비공개', description: '홈 카드와 상세 페이지를 사이트에서 내립니다. 편집 내용은 이 브라우저에 보관됩니다.' },
};

const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};
const button = (label, onclick, cls) => {
  const control = el('button', cls, label);
  control.type = 'button';
  control.onclick = onclick;
  return control;
};
const badge = status => el('span', 'project-badge ' + status, statuses[status].label);
const attachImage = (image, url, resolveImage) => {
  image.hidden = !url;
  if (!url) return;
  resolveImage(url).then(src => {
    if (image.isConnected && image.dataset.source === url) image.src = src;
  }).catch(() => { if (image.dataset.source === url) image.hidden = true; });
  image.dataset.source = url;
  image.onerror = () => { image.hidden = true; };
};

let stopSort;
export function renderProjectList({ projects, query, filter, grid, stats, empty, resolveImage, open, move }) {
  stopSort?.();
  grid.replaceChildren();
  stats.replaceChildren();
  const counts = [
    ['전체 프로젝트', projects.length],
    ['공개 프로젝트', projects.filter(project => project.status === 'published').length],
    ['TBU 프로젝트', projects.filter(project => project.status === 'coming-soon').length],
  ];
  for (const [title, count] of counts) {
    const item = el('div');
    item.append(el('span', 'muted', title), el('strong', null, String(count).padStart(2, '0')));
    stats.append(item);
  }
  const matching = projects.filter(project => (!filter || project.status === filter) &&
    (project.title + ' ' + project.page + ' ' + project.category).toLowerCase().includes(query.trim().toLowerCase()));
  const allByPage = new Map(projects.map(project => [project.page, project]));
  const canMove = (from, to) => {
    const source = allByPage.get(from);
    return !!source.liveCategory && source.liveCategory === allByPage.get(to)?.liveCategory;
  };
  empty.hidden = !!matching.length;
  for (const project of matching) {
    const card = el('article', 'project-card');
    card.dataset.sortId = project.page;
    const edit = button('', () => open(project.page), 'project-card-open');
    const cover = el('div', 'project-cover');
    const img = el('img');
    img.alt = '';
    img.loading = 'lazy';
    cover.append(img);
    attachImage(img, project.thumbnail, resolveImage);
    const body = el('div', 'project-card-body');
    const flags = el('div', 'project-flags');
    flags.append(badge(project.status));
    if (project.localDraft && project.status !== 'draft') flags.append(el('span', 'muted', '임시저장됨'));
    body.append(flags, el('h2', null, project.title), el('p', 'muted', '/' + project.page +
      (project.category ? ' · ' + project.category : project.status === 'published' ? ' · 상세만 공개' : '')));
    edit.append(cover, body);
    card.append(edit);
    const peers = matching.filter(other => canMove(project.page, other.page));
    if (peers.length > 1) {
      const foot = el('div', 'project-card-foot');
      const index = peers.indexOf(project);
      const handle = button('⠿ 순서 이동', null, 'project-drag');
      handle.setAttribute('aria-label', project.title + ' 순서 이동');
      const arrows = el('div', 'actions');
      const shift = delta => {
        const target = peers[index + delta];
        if (target) move(project.page, target.page, delta < 0 ? 'before' : 'after');
      };
      for (const [label, delta] of [['↑', -1], ['↓', 1]]) {
        const arrow = button(label, () => shift(delta));
        arrow.setAttribute('aria-label', project.title + (delta < 0 ? ' 앞으로 이동' : ' 뒤로 이동'));
        arrow.disabled = !peers[index + delta];
        arrows.append(arrow);
      }
      handle.onkeydown = event => {
        if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
        event.preventDefault();
        shift(event.key === 'ArrowUp' ? -1 : 1);
      };
      foot.append(handle, arrows);
      card.append(foot);
    }
    grid.append(card);
  }
  stopSort = bindBlockSort({ root: grid, handleSelector: '.project-drag', itemSelector: '.project-card', canDrop: canMove, commit: move });
}

export function renderProjectSettings(host, { project, categories, page, liveStatus, hasGrid, set, resolveImage, upload, pick, editDetail }) {
  const panel = (heading) => {
    const section = el('section', 'project-panel');
    section.append(el('h2', null, heading));
    return section;
  };
  const field = (label, key, type = 'input', options = []) => {
    const wrap = el('label', 'project-field');
    const control = el(type);
    wrap.append(el('span', null, label), control);
    if (type === 'select') {
      for (const [value, title] of options) control.append(new Option(title, value));
    } else {
      control.maxLength = { title: 180, thumbnail: 4096, mobileThumbnail: 4096, year:4 }[key] || 500;
    }
    control.value = project[key];
    control.oninput = () => set(key, control.value);
    return { wrap, control };
  };
  const info = panel('프로젝트 정보');
  const address = el('p', 'project-address', '/' + page);
  const groups = [...new Set([...categories, project.category].filter(Boolean))];
  const category = field('홈 카테고리', 'category', 'select', [['', '홈에 표시 안 함'], ...groups.map(group => [group, group])]);
  info.append(field('프로젝트 제목', 'title').wrap, el('div', 'project-field', '페이지 주소'), address,
    category.wrap, field('카드 작업 분류', 'summary').wrap);
  if(hasGrid)info.append(field('홈 태그 · 쉼표로 구분','tags').wrap,field('프로젝트 연도','year').wrap);
  const detail = panel('상세 페이지');
  detail.append(el('p', 'muted', '본문, 설명, 이미지와 영상을 편집합니다.'), button('상세 화면 편집 →', editDetail));
  const content = el('div');
  content.append(info, detail);

  const visibility = panel('공개 설정');
  const status = field('사이트 반영 시 상태', 'status', 'select', Object.entries(statuses).map(([key, value]) => [key, value.label]));
  const note = field('TBU 안내 문구 (선택)', 'statusNote', 'textarea').wrap;
  const description = el('p', 'project-status-description muted');
  const live = el('p', 'project-live');
  live.append('현재 사이트 ', liveStatus ? badge(liveStatus) : el('span', 'project-badge', '미노출'));
  const describeStatus = () => {
    description.textContent = statuses[status.control.value].description;
    note.hidden = status.control.value !== 'coming-soon';
  };
  status.control.setAttribute('aria-describedby', 'project-status-description');
  description.id = 'project-status-description';
  status.control.onchange = describeStatus;
  describeStatus();
  visibility.append(status.wrap, description, note, live);

  const thumbnail = panel('홈 썸네일');
  for (const [key, label] of [['thumbnail', '기본 · 데스크톱'], ['mobileThumbnail', '모바일 · 선택 사항']]) {
    const image = el('img', 'project-thumb-preview');
    image.alt = label + ' 썸네일 미리보기';
    const url = field(label + ' 이미지 주소', key);
    url.control.onchange = () => attachImage(image, url.control.value, resolveImage);
    const actions = el('div', 'project-thumb-actions');
    actions.append(button('이미지 업로드', () => upload(key)), button('라이브러리에서 선택', () => pick(key)));
    if (key === 'mobileThumbnail' && project[key]) actions.append(button('기본 썸네일 사용', () => {
      set(key, '');
      url.control.value = '';
      image.hidden = true;
      image.removeAttribute('src');
    }));
    attachImage(image, project[key], resolveImage);
    if (key === 'mobileThumbnail') thumbnail.append(el('hr'));
    thumbnail.append(el('h3', null, label), image, url.wrap, actions);
  }
  thumbnail.append(field('썸네일 대체 텍스트', 'alt').wrap);
  const sidebar = el('div', 'project-settings-side');
  sidebar.append(visibility, thumbnail);
  host.replaceChildren(content, sidebar);
}
