import { build } from 'esbuild';
import { mkdirSync, rmSync } from 'node:fs';

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist');

await build({
  entryPoints: ['src/booking-app.ts'],
  outfile: 'dist/booking.js',
  bundle: true,
  format: 'esm',
  target: 'es2022',
  minify: true,
  sourcemap: true,
  legalComments: 'none',
  // shared/components.css is imported as a string and adopted inside the Shadow DOM
  loader: { '.css': 'text' },
});
console.log('mfe-booking built -> dist/booking.js');
