import { build } from 'esbuild';
import { rmSync, mkdirSync, copyFileSync, readdirSync, statSync } from 'node:fs';
rmSync('dist', { recursive: true, force: true });
mkdirSync('dist');
await build({
  entryPoints: { app: 'src/main.js', style: 'src/style.css' },
  bundle: true, splitting: true, format: 'esm', minify: true, target: 'chrome120',
  outdir: 'dist', chunkNames: 'c/[name]-[hash]', legalComments: 'none', logLevel: 'info',
});
copyFileSync('src/index.html', 'dist/index.html');
copyFileSync('src/logo.svg', 'dist/logo.svg');
console.log('app.js', (statSync('dist/app.js').size / 1024 | 0) + ' KB,', readdirSync('dist/c').length, 'modułów doczytywanych na żądanie');
