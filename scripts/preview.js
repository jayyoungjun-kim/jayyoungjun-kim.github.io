import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = await realpath(fileURLToPath(new URL('..', import.meta.url)));
const publicDirectories = new Set(['admin', 'assets', 'css', 'JavaScript', 'images', 'img', 'fonts']);
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.gltf': 'model/gltf+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.pdf': 'application/pdf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};
const { values: { port, admin } } = parseArgs({ options: {
  port: { type: 'string', default: '8080' }, admin: { type: 'boolean', default: false }
} });
const previewBundle = admin
  ? (await (await import('./admin-bundle.js')).bundleAdmin({ preview: true, root })).outputFiles[0].contents
  : null;

async function previewContent() {
  const entries = await readdir(root, { withFileTypes: true });
  const paths = entries.filter(entry => entry.isFile() && /^[a-z0-9][a-z0-9-]{0,79}\.html$/.test(entry.name))
    .map(entry => entry.name);
  paths.push('JavaScript/script.js');
  const pages = await Promise.all(paths.map(async path => {
    const file = resolve(root, path);
    if (await realpath(file) !== file) return null;
    const source = await readFile(file, 'utf8');
    return { path, source, sha: createHash('sha1').update(source).digest('hex') };
  }));
  const uploads = resolve(root, 'assets/uploads');
  const files = await Promise.all((await readdir(uploads, { withFileTypes: true })).filter(file =>
    file.isFile() && /^[a-f0-9-]{36}\.(?:png|jpg|gif|webp|mp4)$/.test(file.name)).map(async ({ name }) => ({
    path: 'assets/uploads/'+name, size: (await stat(resolve(uploads, name))).size
  })));
  return { pages: pages.filter(Boolean), media: { files, catalog: {} } };
}

function isPublic(pathname, extension) {
  const parts = pathname.slice(1).split('/');
  if (parts.some(part => part.startsWith('.')) || /[\0\\]/.test(pathname)) return false;
  if (parts.length === 1) return extension === '.html' || extension === '.gltf';
  return publicDirectories.has(parts[0]);
}

function byteRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header || '');
  if (!match) return undefined;
  const [, first, last] = match;
  if (!first && !last) return undefined;
  const start = first ? Number(first) : Math.max(0, size - Number(last));
  const end = first && last ? Math.min(Number(last), size - 1) : size - 1;
  return start <= end ? { start, end } : null;
}

const server = createServer(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const pathname = path.endsWith('/') ? path + 'index.html' : path;
    if (previewBundle && ['/admin/index.html', '/admin/app.bundle.js', '/admin/preview-content.json'].includes(pathname)) {
      const type = mime[extname(pathname)];
      let body;
      if (pathname.endsWith('.html')) {
        body = (await readFile(resolve(root, 'admin/index.html'), 'utf8'))
          .replace('img-src https:', "img-src 'self' https:")
          .replace('media-src https:', "media-src 'self' https:");
      } else if (pathname.endsWith('.json')) {
        body = JSON.stringify(await previewContent());
      } else {
        body = Buffer.from(previewBundle);
      }
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body) });
      return res.end(req.method === 'HEAD' ? undefined : body);
    }
    const extension = extname(pathname).toLowerCase();
    if (!mime[extension] || !isPublic(pathname, extension)) {
      res.writeHead(404).end();
      return;
    }
    const file = resolve(root, '.' + pathname);
    const info = await stat(file);
    if (!info.isFile() || await realpath(file) !== file) {
      res.writeHead(404).end();
      return;
    }
    const { size } = info;
    const range = req.method === 'GET' ? byteRange(req.headers.range, size) : undefined;
    const headers = {
      'Content-Type': mime[extension],
      'Cache-Control': 'no-store',
      'Accept-Ranges': 'bytes',
    };
    if (range === null) {
      res.writeHead(416, { ...headers, 'Content-Range': 'bytes */' + size }).end();
      return;
    }
    if (range) headers['Content-Range'] = 'bytes ' + range.start + '-' + range.end + '/' + size;
    headers['Content-Length'] = range ? range.end - range.start + 1 : size;
    res.writeHead(range ? 206 : 200, headers);
    if (req.method === 'HEAD' || size === 0) {
      res.end();
      return;
    }
    await pipeline(createReadStream(file, range), res);
  } catch {
    if (res.headersSent) res.destroy();
    else res.writeHead(404).end();
  }
});
server.listen(Number(port), '127.0.0.1', () => {
  const origin = 'http://127.0.0.1:' + server.address().port;
  console.log('Local: ' + origin + '/');
  if (admin) console.log('Admin preview: ' + origin + '/admin/');
});
