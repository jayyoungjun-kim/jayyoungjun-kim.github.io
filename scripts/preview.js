import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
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
const { values: { port } } = parseArgs({ options: { port: { type: 'string', default: '8080' } } });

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
  console.log('Local: http://127.0.0.1:' + server.address().port + '/');
});
