import { build } from 'esbuild';
import { mkdirSync, rmSync } from 'node:fs';

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist');

await build({
  entryPoints: ['src/admin-element.tsx'],
  outfile: 'dist/admin.js',
  bundle: true,
  format: 'esm',
  target: 'es2022',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  minify: true,
  sourcemap: true,
  legalComments: 'none',
  // shared/components.css is imported as a string and adopted inside the Shadow DOM
  loader: { '.css': 'text' },
});
console.log('mfe-admin built -> dist/admin.js');
