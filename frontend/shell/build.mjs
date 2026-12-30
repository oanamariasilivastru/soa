import { build } from 'esbuild';
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist');

await build({
  entryPoints: ['src/shell.ts'],
  outfile: 'dist/shell.js',
  bundle: true,
  format: 'esm',
  target: 'es2022',
  minify: true,
  sourcemap: true,
  legalComments: 'none',
});

for (const file of ['index.html', 'styles.css', 'mfe-manifest.json', 'theme.js', 'favicon.svg']) copyFileSync(file, `dist/${file}`);
// Shared component styles: the same file is bundled into every micro frontend.
copyFileSync('../shared/components.css', 'dist/components.css');
console.log('shell built -> dist/');
