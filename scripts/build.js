import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { API_ORIGIN } from '../admin/config.js';
import { build, transform } from 'esbuild';
await build({ entryPoints:['admin/app.js'], bundle:true, format:'iife', platform:'browser',
  plugins:[{name:'canvas-css',setup(builder){builder.onLoad({filter:/\.css$/},async({path})=>({contents:(await transform(await readFile(path,'utf8'),{loader:'css',minify:true})).code,loader:'text'}));}}], target:['es2022'], outfile:'admin/app.bundle.js', minify:true, legalComments:'eof', sourcemap:false });
console.log('Built static admin/app.bundle.js. GitHub credentials stay on the auth server.');

if(API_ORIGIN && (new URL(API_ORIGIN).origin!==API_ORIGIN || !API_ORIGIN.startsWith('https://')))throw new Error('Invalid API_ORIGIN');
const htmlPath='admin/index.html';
const html=await readFile(htmlPath,'utf8');
const assets = ['admin.css','app.bundle.js'];
const versions = await Promise.all(assets.map(async asset =>
  createHash('sha256').update(await readFile('admin/'+asset)).digest('hex').slice(0,12)));
let output = html.replace(/connect-src [^;]*;/,`connect-src https://accounts.google.com/gsi/${API_ORIGIN?' '+API_ORIGIN:''} 'self';`);
for (const [i,asset] of assets.entries()) {
  output = output.replace(new RegExp(asset.replaceAll('.', '\\.')+'(?:\\?v=[a-f0-9]+)?(?=")'), asset+'?v='+versions[i]);
}
await writeFile(htmlPath,output);
