import { readFile } from 'node:fs/promises';
import { build, transform } from 'esbuild';

export function bundleAdmin({ preview = false, root } = {}) {
  return build({
    absWorkingDir: root,
    entryPoints: ['admin/app.js'],
    bundle: true, format: 'iife', platform: 'browser', target: ['es2022'],
    outfile: 'admin/app.bundle.js', write: !preview, minify: !preview, legalComments: 'eof',
    define: { __LOCAL_ADMIN_PREVIEW__: String(preview) },
    plugins: [{
      name: 'canvas-css',
      setup(builder) {
        builder.onLoad({ filter: /\.css$/ }, async ({ path }) => ({
          contents: (await transform(await readFile(path, 'utf8'), { loader: 'css', minify: true })).code,
          loader: 'text'
        }));
      }
    }]
  });
}
