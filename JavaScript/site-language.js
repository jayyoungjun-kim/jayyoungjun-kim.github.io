(() => {
  const root = document.documentElement;
  const storageKey = 'portfolio-language';
  let language = 'ko';
  let menu;

  function readPreference() {
    try {
      language = localStorage.getItem(storageKey) === 'en' ? 'en' : 'ko';
    } catch {
      // The selector still works when storage is unavailable.
    }
    root.lang = language;
  }

  readPreference();

  function syncMenu() {
    if (!menu) return;
    const korean = language === 'ko';
    menu.querySelector(':scope > summary').setAttribute('aria-label', korean ? '더 보기' : 'More options');
    for (const option of menu.querySelectorAll('button[name="language"]')) {
      option.setAttribute('aria-pressed', String(option.value === language));
    }
  }

  function mount() {
    const navigation = document.querySelector('.gnb-container');
    if (navigation && !menu) {
      menu = document.createElement('details');
      menu.className = 'gnb-container site-menu';
      menu.innerHTML = '<summary class="gnb-button"><span class="site-menu-icon" aria-hidden="true">...</span></summary>'
        + '<div class="site-menu-options"><div class="site-menu-language" role="group" aria-labelledby="site-menu-language-label">'
        + '<span class="site-menu-label" id="site-menu-language-label" lang="en">Language</span>'
        + '<button class="gnb-button" type="button" name="language" value="ko" lang="ko" aria-label="한국어">KR</button>'
        + '<button class="gnb-button" type="button" name="language" value="en" lang="en" aria-label="English">EN</button>'
        + '</div></div>';
      navigation.after(menu);
      const summary = menu.querySelector(':scope > summary');
      menu.addEventListener('click', event => {
        const option = event.target.closest('button[name="language"]');
        if (!option) return;
        language = option.value;
        root.lang = language;
        try {
          localStorage.setItem(storageKey, language);
        } catch {
          // Keep the selection for this page.
        }
        menu.open = false;
        syncMenu();
        summary.focus({ preventScroll: true });
      });
      menu.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || !menu.open) return;
        menu.open = false;
        summary.focus({ preventScroll: true });
      });
      document.addEventListener('click', event => {
        if (!menu.contains(event.target)) menu.open = false;
      });
    }
    syncMenu();
  }

  document.addEventListener('DOMContentLoaded', mount, { once: true });
  window.addEventListener('pageshow', () => {
    readPreference();
    syncMenu();
  });
  window.addEventListener('storage', event => {
    if (event.key !== storageKey) return;
    readPreference();
    syncMenu();
  });
})();
