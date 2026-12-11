import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

test('global navigation hides on descent, reveals on ascent and ignores small scroll reversals', async () => {
  const script = await readFile(new URL('../JavaScript/navigation.js', import.meta.url), 'utf8');
  let onScroll;
  const classes = new Set();
  const navigation = {
    classList: {
      remove(name) { classes.delete(name); },
      toggle(name, enabled) {
        if (enabled) classes.add(name);
        else classes.delete(name);
      },
    },
  };
  const window = {
    innerHeight: 800,
    scrollY: 0,
    addEventListener(name, listener) {
      assert.equal(name, 'scroll');
      onScroll = listener;
    },
  };
  const document = {
    documentElement: { scrollHeight: 1800 },
    querySelector: () => navigation,
  };
  runInNewContext(script, { window, document });

  for (const [position, hidden] of [
    [40, false], [110, true], [106, true], [94, false],
    [600, true], [1000, true], [1020, true], [1000, true], [970, false],
    [100, false], [120, true], [54, false],
  ]) {
    window.scrollY = position;
    onScroll();
    assert.equal(classes.has('is-scroll-hidden'), hidden, 'scroll position ' + position);
  }
});
