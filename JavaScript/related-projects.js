import { getProjectCards } from './project-grid.js';

const home = new URL('../index.html', import.meta.url);
let mountedProject;
let resizeObserver;

function getCardDetails({ card, category }) {
  if (card.querySelector('.badge-tbu')) return null;

  const title = card.querySelector('.main-content-list-title');
  const image = card.querySelector('img')?.getAttribute('src');
  if (!title || !image) return null;

  const name = title.textContent.trim();
  const thumbnail = new URL(image, home);
  if (!name || !['https:', 'http:'].includes(thumbnail.protocol)) return null;

  const link = card.querySelector('.main-content-list-link')?.getAttribute('href');
  const url = link ? new URL(link, home) : null;
  if (url && (url.origin !== home.origin || !/\.html$/.test(url.pathname))) return null;

  return {
    category,
    name,
    thumbnail: thumbnail.href,
    url,
  };
}

function createCard({ name, thumbnail, url }) {
  const item = document.createElement('li');
  item.className = 'main-content-list-img';
  const content = url ? document.createElement('a') : item;
  if (url) {
    content.className = 'main-content-list-link';
    content.href = url.href;
    item.append(content);
  }

  const image = document.createElement('img');
  image.src = thumbnail;
  image.alt = '';
  image.loading = 'lazy';
  const frame = document.createElement('div');
  frame.className = 'main-content-thumbnail';
  frame.append(image);

  const title = document.createElement('div');
  title.className = 'main-content-list-title';
  title.textContent = name;
  content.append(frame, title);

  return item;
}

function getSnapPositions(track) {
  const end = track.scrollWidth - track.clientWidth;
  const origin = track.firstElementChild.getBoundingClientRect().left;
  const starts = [...track.children].slice(0, -1).map(card => card.getBoundingClientRect().left - origin);
  return [...starts.filter(position => position < end - 1), end];
}

function scrollToPosition(track, left) {
  const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
  track.scrollTo({ left, behavior });
}

function enableMouseDrag(track) {
  let gesture;
  let didDrag = false;
  let settleFrame;

  function stopSettling() {
    if (settleFrame === undefined) return;
    cancelAnimationFrame(settleFrame);
    settleFrame = undefined;
    track.classList.remove('is-settling');
  }

  track.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'mouse') {
      stopSettling();
      return;
    }
    if (event.button !== 0) return;
    didDrag = false;
    if (!track.classList.contains('is-scrollable') ||
        event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    gesture = { pointerId: event.pointerId, startX: event.clientX, startScroll: track.scrollLeft };
  });

  track.addEventListener('pointermove', event => {
    if (gesture?.pointerId !== event.pointerId) return;
    const distance = event.clientX - gesture.startX;
    if (!didDrag) {
      if (Math.abs(distance) < 6) return;
      didDrag = true;
      track.setPointerCapture(event.pointerId);
      track.classList.add('is-dragging');
      if (settleFrame !== undefined) {
        gesture.startScroll = track.scrollLeft;
        stopSettling();
      }
    }
    track.scrollLeft = gesture.startScroll - distance;
  });

  function finish(event) {
    if (gesture?.pointerId !== event.pointerId) return;
    gesture = undefined;
    if (!didDrag) return;

    const position = track.scrollLeft;
    const closest = getSnapPositions(track).reduce((nearest, candidate) =>
      Math.abs(candidate - position) < Math.abs(nearest - position) ? candidate : nearest
    );
    const distance = closest - position;
    if (Math.abs(distance) <= 1 || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      track.scrollLeft = closest;
      track.classList.remove('is-dragging');
      return;
    }

    track.classList.replace('is-dragging', 'is-settling');
    const startedAt = performance.now();
    const duration = 420;

    function settle(now) {
      const progress = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - (1 - progress) ** 3;
      track.scrollLeft = position + distance * eased;
      if (progress < 1) settleFrame = requestAnimationFrame(settle);
      else stopSettling();
    }

    settleFrame = requestAnimationFrame(settle);
  }

  track.addEventListener('wheel', stopSettling, { passive: true });
  track.addEventListener('keydown', stopSettling);
  track.addEventListener('pointerup', finish);
  track.addEventListener('pointercancel', finish);
  track.addEventListener('lostpointercapture', finish);
  track.addEventListener('pointerleave', event => {
    if (!didDrag) finish(event);
  });
  track.addEventListener('dragstart', event => {
    if (gesture) event.preventDefault();
  });
  track.addEventListener('click', event => {
    if (didDrag && event.detail > 0) event.preventDefault();
  }, { capture: true });
  return stopSettling;
}

async function mountRelatedProjects() {
  const project = document.querySelector('.project-container[data-project-category]');
  if (!project || project === mountedProject) return;
  mountedProject = project;
  resizeObserver?.disconnect();

  try {
    const response = await fetch(home);
    if (!response.ok) return;
    const source = new DOMParser().parseFromString(await response.text(), 'text/html');
    const grid = source.querySelector('.home-project-grid');
    if (!grid || !project.isConnected) return;

    const catalog = getProjectCards(grid).map(getCardDetails).filter(Boolean);
    const current = catalog.find(card => card.url?.pathname === location.pathname);
    const category = current?.category ?? project.dataset.projectCategory;
    const related = catalog.filter(card => card.category === category && card !== current);
    if (!related.length) return;

    const section = document.createElement('section');
    section.className = 'related-projects';
    section.setAttribute('aria-labelledby', 'related-projects-title');
    section.innerHTML = `
      <header class="related-projects-header">
        <h2 class="related-projects-title" id="related-projects-title">Related Projects</h2>
        <div class="related-projects-controls">
          <button type="button" aria-label="Previous related project" aria-controls="related-projects-track">←</button>
          <button type="button" aria-label="Next related project" aria-controls="related-projects-track">→</button>
        </div>
      </header>
      <ul class="related-projects-track" id="related-projects-track" aria-label="Related projects list" tabindex="0"></ul>`;
    const track = section.querySelector('.related-projects-track');
    const controls = section.querySelector('.related-projects-controls');
    const [previous, next] = controls.querySelectorAll('button');
    track.append(...related.map(createCard));
    const stopSettling = enableMouseDrag(track);

    const updateControls = () => {
      const last = track.scrollWidth - track.clientWidth;
      previous.disabled = track.scrollLeft <= 1;
      next.disabled = track.scrollLeft >= last - 1;
    };

    function updateLayout() {
      const cardsRight = track.lastElementChild.getBoundingClientRect().right + track.scrollLeft;
      const scrollable = cardsRight > track.getBoundingClientRect().right + 0.5;
      if (!scrollable) stopSettling();
      track.classList.toggle('is-scrollable', scrollable);
      controls.hidden = !scrollable;
      track.tabIndex = scrollable ? 0 : -1;
      updateControls();
    }

    function advance(direction) {
      stopSettling();
      const position = track.scrollLeft;
      const stops = getSnapPositions(track);
      const nextStop = direction > 0
        ? stops.find(stop => stop > position + 1)
        : stops.findLast(stop => stop < position - 1);
      if (nextStop !== undefined) scrollToPosition(track, nextStop);
    }

    previous.addEventListener('click', () => advance(-1));
    next.addEventListener('click', () => advance(1));
    track.addEventListener('scroll', updateControls, { passive: true });

    const fallback = project.querySelector('.project-pagination-container');
    if (fallback) fallback.replaceWith(section);
    else project.append(section);
    updateLayout();
    resizeObserver = new ResizeObserver(updateLayout);
    resizeObserver.observe(track);
  } catch {
    // The existing project links remain available if the catalog cannot be loaded.
  }
}

mountRelatedProjects();
document.addEventListener('portfolio:project-updated', mountRelatedProjects);
