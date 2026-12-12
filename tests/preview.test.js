import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

test('local preview serves public pages, uploaded media and video byte ranges', async t => {
  const root = await mkdtemp(join(tmpdir(), 'portfolio preview '));
  t.after(() => rm(root, { recursive: true, force: true }));
  const script = join(root, 'scripts', 'preview.mjs');
  const video = Buffer.from('sample video bytes for range requests');
  const files = {
    'index.html': '<h1>Portfolio</h1>',
    'admin/index.html': '<h1>Admin</h1>',
    'assets/uploads/sample.webp': 'sample image',
    'assets/uploads/sample.pdf': '%PDF-1.5',
    'assets/uploads/sample.mp4': video,
    'package.json': '{}',
    'server/worker.js': 'export default {}',
  };
  await mkdir(dirname(script));
  await copyFile(new URL('../scripts/preview.js', import.meta.url), script);
  for (const [path, bytes] of Object.entries(files)) {
    const file = join(root, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, bytes);
  }
  const processHandle = spawn(process.execPath, [script, '--port', '0'], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const output = createInterface({ input: processHandle.stdout });
  t.after(() => {
    output.close();
    processHandle.kill();
  });
  const [line] = await once(output, 'line', { signal: AbortSignal.timeout(5000) });
  assert.match(line, /^Local: http:\/\/127\.0\.0\.1:\d+\/$/);
  const origin = line.slice('Local: '.length);
  const asset = name => new URL('/assets/uploads/' + name, origin);

  for (const [url, mime] of [
    [origin, 'text/html; charset=utf-8'],
    [new URL('/admin/', origin), 'text/html; charset=utf-8'],
    [asset('sample.webp'), 'image/webp'],
    [asset('sample.pdf'), 'application/pdf'],
  ]) {
    const response = await fetch(url, { method: 'HEAD' });
    assert.equal(response.status, 200, String(url));
    assert.equal(response.headers.get('Content-Type'), mime);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
  }

  const result = await fetch(asset('sample.mp4'), { headers: { Range: 'bytes=0-15' } });
  assert.equal(result.status, 206);
  assert.equal(result.headers.get('Content-Type'), 'video/mp4');
  assert.equal(result.headers.get('Content-Range'), 'bytes 0-15/' + video.length);
  assert.deepEqual(Buffer.from(await result.arrayBuffer()), video.subarray(0, 16));

  const invalid = await fetch(asset('sample.mp4'), { headers: { Range: 'bytes=' + video.length + '-' } });
  assert.equal(invalid.status, 416);
  assert.equal(invalid.headers.get('Content-Range'), 'bytes */' + video.length);

  for (const path of ['/package.json', '/server/worker.js']) {
    const response = await fetch(new URL(path, origin), { method: 'HEAD' });
    assert.equal(response.status, 404, path);
  }
});


test('local admin preview serves checkout content and a separate development bundle', async t => {
  const processHandle = spawn(process.execPath, [fileURLToPath(new URL('../scripts/preview.js', import.meta.url)),
    '--admin', '--port', '0'], { stdio: ['ignore', 'pipe', 'inherit'] });
  const output = createInterface({ input: processHandle.stdout });
  t.after(() => {
    output.close();
    processHandle.kill();
  });
  const [line] = await once(output, 'line', { signal: AbortSignal.timeout(5000) });
  const origin = line.slice('Local: '.length);
  const admin = new URL('/admin/', origin);
  const [html, bundle, snapshot] = await Promise.all([
    fetch(admin).then(response => response.text()),
    fetch(new URL('app.bundle.js', admin)).then(response => response.text()),
    fetch(new URL('preview-content.json', admin)).then(response => response.json()),
  ]);
  assert.ok(html.includes('project-dashboard'));
  assert.ok(bundle.includes('jay-portfolio-local-preview'));
  assert.ok(snapshot.pages.some(page => page.path === 'index.html'));
  assert.ok(snapshot.pages.every(page => !page.path.startsWith('admin/')));
  assert.equal((await fetch(new URL('preview-content.json', admin), { method: 'POST' })).status, 405);
});
