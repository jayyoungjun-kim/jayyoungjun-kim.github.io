export function getProjectCards(grid) {
  const groups = [...grid.querySelectorAll(':scope > .main-content')];
  const projects = groups.flatMap(group => [...group.querySelectorAll('.main-content-list-img')].map(card => ({
    card,
    category: group.dataset.projectCategory,
    sortYear: Number(card.dataset.projectSortYear ?? card.dataset.projectYear) || 0,
    tags: [...card.querySelectorAll('button[data-project-tag]')],
  })));
  return projects.sort((left, right) => right.sortYear - left.sortYear);
}

export function mountProjectGrid(root, { remember = true, signal, filterState } = {}) {
  const filters = root.querySelector('.home-project-filters');
  const grid = root.querySelector('.home-project-grid');
  if (!filters || !grid) return;

  const radios = [...filters.querySelectorAll('input[name="project-filter"]')];
  const projects = getProjectCards(grid);
  if (!radios.length || !projects.length) return;
  grid.replaceChildren(...projects.map(project => project.card));

  const all = radios.find(radio => radio.value === 'all') ?? radios[0];
  const tagIds = new Set(projects.flatMap(({ tags }) =>
    tags.map(button => button.dataset.projectTag)
  ));
  const view = grid.ownerDocument?.defaultView ?? window;
  const reducedMotion = view.matchMedia('(prefers-reduced-motion: reduce)');
  const indicator = filters.ownerDocument?.createElement('span');
  if (indicator) {
    indicator.className = 'home-project-filter-indicator';
    indicator.setAttribute('aria-hidden', 'true');
  }
  let indicatorMotion;
  const exitingCards = new Set();
  let animations = [];
  let activeCategory;
  let activeTag = '';
  const canAnimate = () => !reducedMotion.matches && typeof grid.animate === 'function';

  function cancelMotion() {
    for (const animation of animations) animation.cancel();
    animations = [];
    for (const copy of exitingCards) copy.remove();
    exitingCards.clear();
  }

  function applyFilter(category, tag, animate) {
    if (category === activeCategory && tag === activeTag) return;
    activeCategory = category;
    activeTag = tag;

    const motion = animate && canAnimate();
    const previous = new Map();
    if (motion) {
      for (const { card } of projects) {
        if (!card.hidden) previous.set(card, {
          bounds: card.getBoundingClientRect(),
          opacity: (view.getComputedStyle ? view.getComputedStyle(card) : getComputedStyle(card)).opacity,
        });
      }
    }
    cancelMotion();

    for (const project of projects) {
      project.card.hidden = tag
        ? !project.tags.some(button => button.dataset.projectTag === tag)
        : category !== 'all' && project.category !== category;
      for (const button of project.tags) {
        button.setAttribute('aria-pressed', String(button.dataset.projectTag === tag));
      }
    }
    if (!motion) return;

    const gridBounds = grid.getBoundingClientRect();
    for (const { card } of projects) {
      const old = previous.get(card);
      if (card.hidden) {
        if (!old) continue;
        const copy = card.cloneNode(true);
        copy.hidden = false;
        copy.inert = true;
        copy.removeAttribute('id');
        copy.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
        copy.setAttribute('aria-hidden', 'true');
        copy.classList.add('project-card-exit');
        Object.assign(copy.style, {
          top: old.bounds.top - gridBounds.top + 'px',
          left: old.bounds.left - gridBounds.left + 'px',
          width: old.bounds.width + 'px',
        });
        grid.append(copy);
        exitingCards.add(copy);
        const animation = copy.animate([{ opacity: old.opacity }, { opacity: 0 }], {
          duration: 180, easing: 'ease-out',
        });
        animation.addEventListener('finish', () => {
          copy.remove();
          exitingCards.delete(copy);
        }, { once: true });
        animations.push(animation);
      } else if (old) {
        const current = card.getBoundingClientRect();
        const x = old.bounds.left - current.left;
        const y = old.bounds.top - current.top;
        if (x || y || old.opacity !== '1') animations.push(card.animate([
          { transform: `translate(${x}px, ${y}px)`, opacity: old.opacity },
          { transform: 'none', opacity: 1 },
        ], { duration: 340, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' }));
      } else {
        animations.push(card.animate([
          { opacity: 0, transform: 'translateY(8px)' },
          { opacity: 1, transform: 'none' },
        ], { duration: 240, easing: 'ease-out' }));
      }
    }
  }

  function moveIndicator(selected, animate) {
    if (!indicator) return;
    const label = selected.parentElement;
    if (animate && indicator.parentElement === label) return;
    const previous = animate && !reducedMotion.matches && indicator.animate && indicator.parentElement
      ? indicator.getBoundingClientRect() : null;
    indicatorMotion?.cancel();
    label.append(indicator);

    if (!previous?.width) return;
    const current = indicator.getBoundingClientRect();
    if (!current.width) return;
    const x = previous.left - current.left;
    const y = previous.top - current.top;
    indicatorMotion = indicator.animate([
      { transform: `translate(${x}px, ${y}px) scaleX(${previous.width / current.width})` },
      { transform: 'none' },
    ], { duration: 240, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' });
  }

  function selectFilter(selected, tag = '') {
    selected.checked = true;
    if (remember || filterState) {
      const state = remember ? { ...view.history.state } : filterState;
      state.projectFilter = selected.value;
      if (tag) state.projectTag = tag;
      else delete state.projectTag;
      if (remember) view.history.replaceState(state, '');
    }
    applyFilter(selected.value, tag, true);
    moveIndicator(selected, true);
  }

  function restoreFilter() {
    const saved = remember ? view.history.state : filterState;
    const tag = tagIds.has(saved?.projectTag) ? saved.projectTag : '';
    const selected = tag ? all : (
      radios.find(radio => radio.value === saved?.projectFilter)
      ?? radios.find(radio => radio.checked)
      ?? all
    );
    selected.checked = true;
    applyFilter(selected.value, tag, false);
    moveIndicator(selected, false);
  }

  restoreFilter();
  filters.addEventListener('change', event => {
    if (radios.includes(event.target)) selectFilter(event.target);
  }, { signal });
  filters.addEventListener('click', event => {
    if (activeTag && (event.target === all || event.target.closest('label')?.control === all)) {
      selectFilter(all);
    }
  }, { signal });
  grid.addEventListener('click', event => {
    const tag = event.target.closest('button[data-project-tag]')?.dataset.projectTag;
    if (!tagIds.has(tag)) return;
    selectFilter(all, tag === activeTag ? '' : tag);
    if (activeTag && filters.getBoundingClientRect().top < 0) {
      filters.scrollIntoView({ block: 'start' });
    }
  }, { signal });
  signal?.addEventListener('abort', cancelMotion, { once: true });
  return { restoreFilter, cancelMotion };
}
