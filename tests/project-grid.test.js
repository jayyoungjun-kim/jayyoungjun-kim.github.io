import assert from 'node:assert/strict';
import test from 'node:test';
import { mountProjectGrid } from '../JavaScript/project-grid.js';

function createHome() {
  let selected = 'all';
  let orderedCards = [];
  const filterListeners = new Map();
  const gridListeners = new Map();
  const radios = ['all', 'product', 'branding', 'research'].map(value => ({
    value,
    get checked() { return selected === value; },
    set checked(checked) { if (checked) selected = value; },
  }));
  const filters = {
    querySelectorAll: () => radios,
    getBoundingClientRect: () => ({ top: 50 }),
    addEventListener(event, handler) {
      filterListeners.set(event, handler);
    },
  };
  const cards = [
    ['Product project', '2025', 'Web'],
    ['Research project', '2024', 'Web'],
    ['Branding project', '2023', 'Graphic'],
  ].map(([name, projectYear, tag]) => {
    const button = {
      dataset: { projectTag: tag.toLowerCase() },
      textContent: tag,
      setAttribute(name, value) { this[name] = value; },
      closest() { return this; },
    };
    return { name, dataset: { projectYear }, querySelectorAll: () => [button], button };
  });
  const groups = ['product', 'research', 'branding'].map((category, index) => ({
    dataset: { projectCategory: category },
    querySelectorAll: () => [cards[index]],
  }));
  const grid = {
    querySelectorAll: () => groups.toReversed(),
    replaceChildren(...cards) { orderedCards = cards; },
    addEventListener(event, handler) { gridListeners.set(event, handler); },
  };
  const elements = { '.home-project-filters': filters, '.home-project-grid': grid };
  return {
    root: { querySelector: selector => elements[selector] },
    get selected() { return selected; },
    get visible() { return orderedCards.filter(card => !card.hidden).map(card => card.name); },
    get activeTag() {
      return cards.find(({ button }) => button['aria-pressed'] === 'true')?.button.textContent ?? '';
    },
    chooseTab(value, { dispatchChange = true } = {}) {
      const radio = radios.find(radio => radio.value === value);
      radio.checked = true;
      if (dispatchChange) filterListeners.get('change')({ target: radio });
    },
    clickTag(project) {
      const { button } = cards.find(card => card.name === project);
      gridListeners.get('click')({ target: button });
      return button;
    },
    clickAll() {
      filterListeners.get('click')({ target: radios[0] });
    },
  };
}

test('the home grid restores the selected tab and its projects after history navigation', () => {
  const history = {
    state: { otherState: true },
    replaceState(state) { this.state = state; },
  };
  const previousWindow = globalThis.window;
  globalThis.window = { history, matchMedia: () => ({ matches: true }) };
  try {
    const home = createHome();
    mountProjectGrid(home.root);
    assert.deepEqual(home.visible, ['Product project', 'Research project', 'Branding project']);
    home.chooseTab('research');
    assert.deepEqual(history.state, { otherState: true, projectFilter: 'research' });
    assert.deepEqual(home.visible, ['Research project']);

    const rebuiltHome = createHome();
    mountProjectGrid(rebuiltHome.root);
    assert.equal(rebuiltHome.selected, 'research');
    assert.deepEqual(rebuiltHome.visible, ['Research project']);

    history.state = null;
    const olderEntry = createHome();
    const grid = mountProjectGrid(olderEntry.root);
    olderEntry.chooseTab('research', { dispatchChange: false });
    grid.restoreFilter();
    assert.deepEqual(olderEntry.visible, ['Research project']);
  } finally {
    globalThis.window = previousWindow;
  }
});

test('a card tag filters across tabs in year order and restores on return', () => {
  const history = {
    state: { otherState: true },
    replaceState(state) { this.state = state; },
  };
  const previousWindow = globalThis.window;
  globalThis.window = { history, matchMedia: () => ({ matches: true }) };
  try {
    const home = createHome();
    mountProjectGrid(home.root);
    home.chooseTab('research');
    const web = home.clickTag('Research project');
    assert.equal(home.selected, 'all');
    assert.equal(home.activeTag, 'Web');
    assert.equal(web['aria-pressed'], 'true');
    assert.deepEqual(home.visible, ['Product project', 'Research project']);
    assert.deepEqual(history.state, { otherState: true, projectFilter: 'all', projectTag: 'web' });

    const rebuiltHome = createHome();
    mountProjectGrid(rebuiltHome.root);
    assert.equal(rebuiltHome.activeTag, 'Web');
    assert.deepEqual(rebuiltHome.visible, home.visible);
    rebuiltHome.clickAll();
    assert.equal(rebuiltHome.activeTag, '');
    assert.deepEqual(rebuiltHome.visible, ['Product project', 'Research project', 'Branding project']);

    const graphic = rebuiltHome.clickTag('Branding project');
    rebuiltHome.clickTag('Branding project');
    assert.equal(graphic['aria-pressed'], 'false');
    assert.deepEqual(rebuiltHome.visible, ['Product project', 'Research project', 'Branding project']);
    assert.deepEqual(history.state, { otherState: true, projectFilter: 'all' });
    rebuiltHome.clickTag('Product project');
    rebuiltHome.chooseTab('branding');
    assert.equal(rebuiltHome.activeTag, '');
    assert.deepEqual(rebuiltHome.visible, ['Branding project']);
  } finally {
    globalThis.window = previousWindow;
  }
});

test('the initial grid is static and a tab change moves surviving cards from their previous positions', () => {
  const played = new Map();
  let orderedCards = [];
  let changeFilter;
  function createCard(projectYear) {
    return {
      dataset: { projectYear },
      querySelectorAll: () => [],
      getBoundingClientRect() {
        const index = orderedCards.filter(card => !card.hidden).indexOf(this);
        return { left: index % 2 * 220, top: Math.floor(index / 2) * 200 };
      },
      animate(frames) {
        played.set(this, frames);
        return { cancel() {} };
      },
    };
  }
  const first = createCard('2025');
  const second = createCard('2023');
  const added = createCard('2024');
  const all = { value: 'all' };
  const product = { value: 'product', checked: true };
  const groups = [
    { dataset: { projectCategory: 'product' }, querySelectorAll: () => [first, second] },
    { dataset: { projectCategory: 'branding' }, querySelectorAll: () => [added] },
  ];
  const filters = {
    querySelectorAll: () => [all, product],
    addEventListener(event, handler) { if (event === 'change') changeFilter = handler; },
  };
  const grid = {
    querySelectorAll: () => groups,
    replaceChildren(...cards) { orderedCards = cards; },
    addEventListener() {},
    animate() {},
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
  };
  const root = { querySelector: selector => selector === '.home-project-filters' ? filters : grid };
  const oldWindow = globalThis.window;
  const oldGetComputedStyle = globalThis.getComputedStyle;
  globalThis.window = { matchMedia: () => ({ matches: false }), history: { replaceState() {} } };
  globalThis.getComputedStyle = () => ({ opacity: '1' });
  try {
    mountProjectGrid(root);
    assert.equal(played.size, 0);
    changeFilter({ target: all });
    assert.deepEqual(orderedCards, [first, added, second]);
    assert.equal(played.has(first), false);
    assert.equal(played.get(second)[0].transform, 'translate(220px, -200px)');
    assert.equal(played.get(added)[0].transform, 'translateY(8px)');
  } finally {
    globalThis.window = oldWindow;
    globalThis.getComputedStyle = oldGetComputedStyle;
  }
});
