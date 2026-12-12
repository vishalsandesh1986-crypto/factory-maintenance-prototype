// Bundles src/ into dist/app.js (one file, works on older iPhones: Safari 12+).
let esbuild;
try { esbuild = await import('esbuild'); } catch (e) { esbuild = await import('/tmp/pw/node_modules/esbuild/lib/main.js'); }
const build = esbuild.build || esbuild.default.build;
import { readFileSync, writeFileSync } from 'fs';

const nodePaths = ['/tmp/pw/node_modules', new URL('./node_modules', import.meta.url).pathname];
import { rmSync, readdirSync } from 'fs';
rmSync('dist', { recursive: true, force: true });
await build({
  entryPoints: { app: 'src/main.js' }, bundle: true, minify: true, sourcemap: false, format: 'esm', splitting: true,
  // Safari 12+ runs destructuring fine; esbuild is only being extra careful about an old Safari edge case
  target: ['safari12'], supported: { destructuring: true }, outdir: 'dist', chunkNames: 'c-[hash]', nodePaths, logLevel: 'warning',
  define: { 'process.env.NODE_ENV': '"production"', global: 'window' },
});
const files = readdirSync('dist').map((f) => 'dist/' + f);
// bump the offline cache name so phones pick up the new version
const v = Date.now().toString(36);
const sw = readFileSync('sw.js', 'utf8').replace(/const VERSION = '[^']*'/, "const VERSION = '" + v + "'")
  .replace(/const BUILT = \[[^\]]*\]/, 'const BUILT = ' + JSON.stringify(files));
writeFileSync('sw.js', sw);
console.log('built', files.join(', '), 'cache', v);

// site/: the folder Cloudflare Pages serves (server code lives in functions/ + server/)
import { mkdirSync, cpSync, existsSync } from 'fs';
rmSync('site', { recursive: true, force: true });
mkdirSync('site');
for (const f of ['index.html', 'styles.css', 'sw.js', 'manifest.webmanifest']) cpSync(f, 'site/' + f);
cpSync('icons', 'site/icons', { recursive: true });
cpSync('dist', 'site/dist', { recursive: true });
writeFileSync('site/config.js', '// Cloudflare: the data server is on the same site, at /api\nwindow.FM_CONFIG = { API: \'/api\' };\n');
writeFileSync('site/_headers', [
  '/*', '  X-Content-Type-Options: nosniff', '  Referrer-Policy: same-origin', '  X-Frame-Options: DENY',
  '  Permissions-Policy: geolocation=(), microphone=()',
  '/sw.js', '  Cache-Control: no-cache', '/config.js', '  Cache-Control: no-cache', '/index.html', '  Cache-Control: no-cache', '',
].join('\n'));
console.log('site/ ready');
