/* ------------------------------------------------------------------ */
/*  Сборка рендерера: esbuild, без Vite                               */
/*                                                                     */
/*  Почему не Vite: приложение загружается Electron'ом через file://,  */
/*  а Vite в dev-режиме рассчитан на http-сервер. Один бандл проще и   */
/*  надёжнее для оверлея.                                              */
/* ------------------------------------------------------------------ */

const esbuild = require('esbuild');

const watch = process.argv.includes('--watch');

const options = {
  entryPoints: ['src/renderer/main.jsx'],
  outfile: 'dist/renderer.js',
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: ['chrome120'],
  jsx: 'automatic',
  sourcemap: true,
  minify: false,
  logLevel: 'info',
  define: {
    'process.env.NODE_ENV': watch ? '"development"' : '"production"'
  }
};

/* index.html ссылается на dist/renderer.css, поэтому стили тоже
 * собираем esbuild'ом — иначе изменения в styles.css не доедут до окна. */
const cssOptions = {
  entryPoints: ['src/renderer/styles.css'],
  outfile: 'dist/renderer.css',
  bundle: true,
  sourcemap: true,
  minify: false,
  logLevel: 'info'
};

async function main() {
  if (watch) {
    const ctx = await esbuild.context(options);
    const cssCtx = await esbuild.context(cssOptions);
    await Promise.all([ctx.watch(), cssCtx.watch()]);
    console.log('[build] watching src/renderer…');
    return;
  }

  await Promise.all([esbuild.build(options), esbuild.build(cssOptions)]);
  console.log('[build] dist/renderer.js + dist/renderer.css готовы');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
