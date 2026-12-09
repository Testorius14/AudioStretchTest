// Interfaz en telefono apaisado y vertical (pestañas, panel flotante), en Chrome sin pantalla:
//   node test/ui_test4.js
const fs = require('fs'), path = require('path'), http = require('http');
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const Editor = require('../web/editor.js');
const raiz = path.join(__dirname, '..'), sitio = '/tmp/ui_site4';
fs.rmSync(sitio, { recursive: true, force: true }); fs.mkdirSync(sitio, { recursive: true });
for (const f of fs.readdirSync(path.join(raiz, 'web'))) if (f !== 'world.js') fs.copyFileSync(path.join(raiz, 'web', f), path.join(sitio, f));
fs.copyFileSync(path.join(__dirname, 'mock_world.js'), path.join(sitio, 'world.js'));
const SR = 22050, x = new Float32Array(SR * 3);
for (let i = 0; i < x.length; i++) x[i] = 0.5 * Math.sin(2 * Math.PI * 150 * i / SR);
fs.writeFileSync('/tmp/prueba4.wav', Buffer.from(Editor.aWav(x, SR)));
let fallos = 0;
const check = (c, m) => { console.log((c ? '  OK    ' : '  FALLO ') + m); if (!c) fallos++; };
const tipos = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, r) => {
  const f = path.join(sitio, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'Content-Type': tipos[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
(async () => {
  await new Promise((r) => srv.listen(8774, r));
  const nav = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errores = [];
  const nueva = async (w, h) => {
    const ctx = await nav.newContext({ locale: 'es-ES', viewport: { width: w, height: h }, hasTouch: true, isMobile: true });
    const pag = await ctx.newPage();
    pag.on('pageerror', (e) => errores.push(e.message));
    await pag.goto('http://localhost:8774/');
    return pag;
  };
  const abrirAudio = async (pag) => {
    await pag.setInputFiles('#archivo', '/tmp/prueba4.wav');
    for (let i = 0; i < 150; i++) { if ((await pag.textContent('#estado')).includes('Listo')) return true; await pag.waitForTimeout(100); }
    return false;
  };
  const caja = (pag, sel) => pag.locator(sel).boundingBox();
  const visibles = (pag) => pag.evaluate(() => [...document.querySelectorAll('.panel')].filter((p) => !p.hidden).map((p) => p.dataset.tab));

  for (const [w, h] of [[780, 360], [667, 375], [844, 390]]) {
    console.log('Telefono apaisado ' + w + 'x' + h);
    const pag = await nueva(w, h);
    check(await abrirAudio(pag), 'abre el audio');
    check((await visibles(pag)).length === 0, 'al empezar no hay ningun panel abierto (todo el espacio es para la onda)');
    const z0 = await caja(pag, '#zona');
    check(z0.height >= 0.72 * h, 'el lienzo ocupa ' + Math.round(100 * z0.height / h) + ' % del alto (' + Math.round(z0.height) + ' de ' + h + ' px)');
    check(!(await pag.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1 || document.documentElement.scrollHeight > innerHeight + 1)), 'la pagina no se desborda ni hace scroll');
    const ids = ['tSel', 'tTono', 'tCortar', 'tMover', 'bDeshacer', 'bPlay', 'bMenos', 'bMas'];
    let dentro = true; for (const id of ids) { const b = await caja(pag, '#' + id); if (b.x < 0 || b.x + b.width > w + 1) dentro = false; }
    check(dentro, 'herramientas, Deshacer, Reproducir y zoom caben en la barra sin deslizar');
    const tb = await caja(pag, 'button.tab[data-tab=efectos]');
    check(w < 700 || tb.x + tb.width <= w + 1, 'las 4 pestañas se ven' + (w < 700 ? ' (en pantallas mas angostas la barra se desliza)' : ''));

    // abrir un panel no mueve ni achica el lienzo (flota encima)
    await pag.tap('button.tab[data-tab=efectos]');
    check((await visibles(pag)).join() === 'efectos', 'tocar Efectos abre su panel');
    const z1 = await caja(pag, '#zona'), pn = await caja(pag, '#paneles');
    check(Math.abs(z1.height - z0.height) < 1 && Math.abs(z1.y - z0.y) < 1, 'el panel flota: el lienzo no cambia de tamaño');
    check(pn.y + pn.height <= h - 20, 'el panel entra en la pantalla (termina en ' + Math.round(pn.y + pn.height) + ' de ' + h + ' px)');
    await pag.screenshot({ path: `/tmp/ui4_${w}_efectos.png` });
    await pag.tap('button.tab[data-tab=efectos]');
    check((await visibles(pag)).length === 0, 'tocar la misma pestaña lo cierra');
    for (const t of ['archivo', 'estirar', 'afinar']) {
      await pag.tap(`button.tab[data-tab=${t}]`);
      const p = await caja(pag, '#paneles');
      check((await visibles(pag)).join() === t && p.y + p.height <= h - 20, 'panel ' + t + ' abre y entra en pantalla');
    }
    await pag.tap('button.tab[data-tab=archivo]');

    // flujo real con el dedo: elegir un tramo, abrir Efectos, Fade in, y tocar el lienzo para despejar
    const zc = await caja(pag, '#zona');
    const xT = (t) => zc.x + 46 + (zc.width - 46) / 3 * t, yy = zc.y + zc.height * 0.4;
    await pag.mouse.move(xT(0.2), yy); await pag.mouse.down();
    await pag.mouse.move(xT(0.7), yy, { steps: 5 }); await pag.mouse.move(xT(1.2), yy, { steps: 5 }); await pag.mouse.up();
    const sel = await pag.evaluate(() => { const s = window.estirador.estado().sel; return s && [s.a, s.b]; });
    check(sel && Math.abs(sel[0] - 0.2) < 0.1 && Math.abs(sel[1] - 1.2) < 0.1, 'se puede seleccionar un tramo arrastrando');
    await pag.tap('button.tab[data-tab=efectos]');
    await pag.tap('#bFadeIn');
    const g = await pag.evaluate(() => Array.from(window.estirador.estado().est.gain));
    check(g[40] < 0.05 && g[239] > 0.95 && g[20] === 1, 'Fade in tocado con el dedo se aplica a la seleccion');
    check((await visibles(pag)).join() === 'efectos', 'el panel sigue abierto para seguir aplicando efectos');
    await pag.mouse.click(xT(2.5), zc.y + zc.height * 0.9);   // la parte del lienzo que el panel no tapa
    check((await visibles(pag)).length === 0, 'tocar el lienzo cierra el panel flotante');
    await pag.tap('#bPlay');
    await pag.waitForTimeout(400);
    check((await pag.textContent('#bPlay')).includes('Detener'), 'Reproducir funciona (el texto sigue en el boton aunque se muestre solo el icono)');
    await pag.tap('#bPlay');
    await pag.context().close();
  }

  console.log('Telefono vertical 412x800 y escritorio 1100x700');
  for (const [w, h] of [[412, 800], [1100, 700]]) {
    const pag = await nueva(w, h);
    await abrirAudio(pag);
    check((await visibles(pag)).join() === 'estirar', w + 'x' + h + ': arranca con la pestaña Estirar abierta');
    const z0 = await caja(pag, '#zona');
    await pag.tap('button.tab[data-tab=efectos]');
    await pag.waitForTimeout(250);
    const z1 = await caja(pag, '#zona'), cv = await caja(pag, '#c');
    check(z1.height > 250 && Math.abs(cv.height - z1.height) < 2, 'con el panel de Efectos queda un lienzo de ' + Math.round(z1.height) + ' px, y el dibujo se ajusta a el');
    check(!(await pag.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), 'no se desborda a los costados');
    await pag.tap('button.tab[data-tab=efectos]');
    await pag.waitForTimeout(250);
    const z2 = await caja(pag, '#zona');
    check(z2.height > z1.height, 'cerrar el panel devuelve el espacio al lienzo (' + Math.round(z1.height) + ' -> ' + Math.round(z2.height) + ' px)');
    await pag.context().close();
  }
  check(errores.length === 0, 'sin errores de JavaScript' + (errores.length ? ': ' + errores.join(' | ') : ''));
  await nav.close(); srv.close();
  console.log(fallos ? '\n' + fallos + ' FALLOS' : '\nTodo bien');
  process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error(e); srv.close(); process.exit(2); });
