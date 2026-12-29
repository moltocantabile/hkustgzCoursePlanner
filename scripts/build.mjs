#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const dev = process.argv.includes('--dev');

execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '--noEmit'], { stdio: 'inherit' });
buildSync({
  entryPoints: ['src/main.tsx'],
  bundle: true,
  format: 'iife',
  jsxFactory: 'window.React.createElement',
  jsxFragment: 'window.React.Fragment',
  target: 'es2020',
  define: { HKUST_SSO_CLIENT_ID: JSON.stringify(process.env.HKUST_SSO_CLIENT_ID?.trim() || '') },
  minify: !dev,
  outfile: 'dist/app.js'
});

mkdirSync('dist/vendor', { recursive: true });
copyFileSync('build/template.html', 'dist/index.html');
copyFileSync('build/jsx-runtime.js', 'dist/jsx-runtime.js');
copyFileSync('src/styles.css', 'dist/styles.css');
// Remove stale data published by earlier builds.
for (const name of ['courses.json', 'data.json', 'courses_klms.json']) rmSync('dist/' + name, { force: true });
for (const name of ['react.production.min.js', 'react-dom.production.min.js', 'reactflow.umd.js', 'reactflow.style.css']){
  copyFileSync('vendor/' + name, 'dist/vendor/' + name);
}
console.log('[build] dist/ ready (' + (dev ? 'dev' : 'prod') + ')');
