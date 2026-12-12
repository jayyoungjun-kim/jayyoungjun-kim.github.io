import { mountProjectGrid } from '../JavaScript/project-grid.js';
import { renderRelatedProjects } from '../JavaScript/related-projects-view.js';

let locale = 'ko';
try {
  if (localStorage.getItem('portfolio-language') === 'en') locale = 'en';
} catch { /* The preview can still switch languages in this tab. */ }

export function mountPortfolioPreview(root, { siteOrigin, page, loadHome, signal, filters }) {
  const doc = root.ownerDocument || root;
  const navigation = root.querySelector('.gnb-container');
  let menu;
  if (navigation) {
    menu = doc.createElement('details');
    menu.className = 'gnb-container site-menu';
    menu.innerHTML = '<summary class="gnb-button"><span class="site-menu-icon" aria-hidden="true">...</span></summary>'
      + '<div class="gnb-container site-menu-options" role="group">'
      + '<button class="gnb-button" type="button" value="ko" lang="ko" aria-label="한국어">KR</button>'
      + '<button class="gnb-button" type="button" value="en" lang="en" aria-label="English">EN</button></div>';
    navigation.after(menu);
  }
  function updateLanguage() {
    if (root === doc) doc.documentElement.lang = locale;
    for (const content of root.querySelectorAll('[data-locale]')) content.hidden = content.dataset.locale !== locale;
    if (!menu) return;
    menu.querySelector('summary').setAttribute('aria-label', locale === 'ko' ? '더 보기' : 'More options');
    menu.querySelector('[role="group"]').setAttribute('aria-label', locale === 'ko' ? '언어' : 'Language');
    for (const button of menu.querySelectorAll('button')) button.setAttribute('aria-pressed', String(button.value === locale));
  }
  updateLanguage();
  menu?.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    locale = button.value;
    updateLanguage();
    menu.open = false;
    menu.querySelector('summary').focus({ preventScroll: true });
  }, { signal });
  menu?.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !menu.open) return;
    menu.open = false;
    menu.querySelector('summary').focus({ preventScroll: true });
  }, { signal });

  if (page === 'index.html') mountProjectGrid(root, { remember: false, signal, filterState:filters });
  const project = root.querySelector('.project-container[data-project-category]');
  if (project && loadHome) loadHome().then(source => {
    if (signal.aborted || !project.isConnected) return;
    const home = new URL('/index.html', siteOrigin);
    const grid = new DOMParser().parseFromString(source, 'text/html').querySelector('.home-project-grid');
    renderRelatedProjects(project, grid, home, new URL(page, home).pathname, { preview: true, signal });
  }).catch(() => { /* The source's fallback links are available while loading. */ });
}
