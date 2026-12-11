import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const out = 'dist/site';
const revision = process.env.GITHUB_SHA || execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const liveScript = `<script defer src="/JavaScript/live-content.js?revision=${revision}"></script>`;
const archivedRevision = 'fb4b6d4e877071e99aa89d8164a3b28a16587088';
const publicAssets = ['assets', 'css', 'JavaScript', 'images', 'img', 'fonts', 'j.gltf'];

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const name of ['admin', ...publicAssets, 'CNAME', 'robots.txt', 'sitemap.xml']) {
  if (existsSync(name)) cpSync(name, join(out, name), { recursive: true });
}

const admin = join(out, 'admin/index.html');
writeFileSync(admin, readFileSync(admin, 'utf8')
  .replace('src="./app.bundle.js"', `src="./app.bundle.js?revision=${revision}"`));
for (const name of readdirSync('.').filter(name => name.endsWith('.html'))) {
  const html = readFileSync(name, 'utf8')
    .replace(/(\b(?:href|src)="\/?(?:css\/style\.css|JavaScript\/[^"]+\.js))"/g, `$1?revision=${revision}"`)
    .replace('</head>', `<meta name="portfolio-revision" content="${revision}">${liveScript}</head>`);
  writeFileSync(join(out, name), html);
}
writeFileSync(join(out, '404.html'), `<!doctype html>
<html lang="ko">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <script src="/JavaScript/site-language.js?revision=${revision}"></script>
  <link rel="stylesheet" href="/css/style.css?revision=${revision}">
  <script defer src="/JavaScript/navigation.js?revision=${revision}"></script>
  ${liveScript}
</head>
<body>
  <div class="container">
    <div class="gnb-container" lang="en">
      <a href="/index.html" class="gnb-button">Home</a>
      <a href="/about.html" class="gnb-button">About</a>
      <a href="/info.html" class="gnb-button">Info</a>
    </div>
    <div class="contents">페이지를 불러오는 중입니다.</div>
  </div>
</body>
</html>`);
writeFileSync(join(out, '.nojekyll'), '');

const archiveOut = join(out, 'v1');
const archivePaths = execFileSync('git', ['ls-tree', '--name-only', archivedRevision], { encoding: 'utf8' })
  .trim().split('\n').filter(name => name.endsWith('.html') || publicAssets.includes(name));
const temporary = mkdtempSync('dist/v1-');
const archiveFile = join(temporary, 'site.tar');
try {
  execFileSync('git', ['archive', '--format=tar', '--output', archiveFile, archivedRevision, '--', ...archivePaths]);
  mkdirSync(archiveOut);
  execFileSync('tar', ['-xf', archiveFile, '-C', archiveOut]);
} finally {
  rmSync(temporary, { recursive: true, force: true });
}

// Keep the old site on its own paths, without the live content bootstrap.
rmSync(join(archiveOut, 'JavaScript/live-content.js'));
for (const name of archivePaths.filter(name => name.endsWith('.html'))) {
  const page = join(archiveOut, name);
  let html = readFileSync(page, 'utf8').replace(
    /(\s(?:href|src|srcset|poster|content)=["'])(https?:\/\/jayyoungjun-kim\.github\.io)?\/(?!\/)/g,
    '$1$2/v1/'
  );
  if (name === 'earthquake.html') {
    html = html.replace('href="caption.html"', 'href="next-caption.html"')
      .replace('href="xiv.html"', 'href="ibm-xiv.html"');
  }
  writeFileSync(page, html);
}
console.log(`Prepared portfolio ${revision} and v1 archive ${archivedRevision}`);
