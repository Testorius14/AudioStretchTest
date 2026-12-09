// Selector de idioma: deteccion, cambio, recuerdo, textos completos y sin errores:
//   node test/ui_test5.js
const fs = require('fs'), path = require('path'), http = require('http');
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const Editor = require('../web/editor.js');
const raiz = path.join(__dirname, '..'), sitio = '/tmp/ui_site5';
fs.rmSync(sitio, { recursive: true, force: true }); fs.mkdirSync(sitio, { recursive: true });
for (const f of fs.readdirSync(path.join(raiz, 'web'))) if (f !== 'world.js') fs.copyFileSync(path.join(raiz, 'web', f), path.join(sitio, f));
fs.copyFileSync(path.join(__dirname, 'mock_world.js'), path.join(sitio, 'world.js'));
const SR = 22050, x = new Float32Array(SR * 3);
for (let i = 0; i < x.length; i++) x[i] = 0.5 * Math.sin(2 * Math.PI * 150 * i / SR);
fs.writeFileSync('/tmp/prueba5.wav', Buffer.from(Editor.aWav(x, SR)));
let fallos = 0;
const check = (c, m) => { console.log((c ? '  OK    ' : '  FALLO ') + m); if (!c) fallos++; };
const tipos = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, r) => {
  const f = path.join(sitio, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'Content-Type': tipos[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
(async () => {
  await new Promise((r) => srv.listen(8775, r));
  const nav = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errores = [];
  const nueva = async (locale, ctx0) => {
    const ctx = ctx0 || await nav.newContext({ locale, viewport: { width: 1100, height: 700 } });
    const pag = await ctx.newPage();
    pag.on('pageerror', (e) => errores.push(e.message));
    pag.on('dialog', (d) => d.accept());
    await pag.goto('http://localhost:8775/');
    return { pag, ctx };
  };
  const estado = (pag) => pag.textContent('#estado');
  const abrir = async (pag) => {
    await pag.setInputFiles('#archivo', '/tmp/prueba5.wav');
    for (let i = 0; i < 150; i++) { if (await pag.evaluate(() => !!window.estirador.estado().est)) return true; await pag.waitForTimeout(100); }
    return false;
  };

  console.log('Deteccion segun el navegador');
  const casos = { 'es-AR': 'es', 'en-US': 'en', 'pt-BR': 'pt', 'fr-FR': 'fr', 'de-DE': 'de', 'it-IT': 'it', 'ja-JP': 'ja', 'zh-CN': 'zh', 'ko-KR': 'ko', 'ru-RU': 'ru', 'nl-NL': 'en' };
  for (const [loc, esp] of Object.entries(casos)) {
    const { pag, ctx } = await nueva(loc);
    const [lang, sel] = await pag.evaluate(() => [document.documentElement.lang, document.getElementById('selIdioma').value]);
    check(lang === esp && sel === esp, loc + ' -> ' + lang + (esp === 'en' && loc === 'nl-NL' ? ' (sin traduccion: ingles)' : ''));
    await ctx.close();
  }

  console.log('Cambio manual y recuerdo');
  let { pag, ctx } = await nueva('es-ES');
  check((await estado(pag)).startsWith('Abrí un audio'), 'arranca en español');
  await pag.selectOption('#selIdioma', 'en');
  check((await estado(pag)) === 'Open an audio file to start.', 'el mensaje de estado se traduce al cambiar');
  check((await pag.textContent('#tSel')) === 'Select' && (await pag.title()) === 'Vocal Stretcher', 'botones y titulo en ingles');
  check((await pag.getAttribute('#tSel', 'title')).startsWith('Drag'), 'los tooltips tambien');
  check((await pag.textContent('#bPlay')).includes('Play'), 'el boton de reproducir (con su simbolo) tambien');
  check((await pag.textContent('#selAn option[value="1"]')).startsWith('Accurate'), 'las opciones de los menus tambien');
  await pag.close();
  ({ pag } = await nueva(null, ctx));
  check(await pag.evaluate(() => document.documentElement.lang) === 'en', 'al volver a abrir la pagina recuerda el idioma elegido (aunque el navegador este en español)');
  check((await estado(pag)).startsWith('Open an audio'), 'y el mensaje inicial sale en ese idioma');
  await ctx.close();

  console.log('Mensajes durante el uso, en cada idioma');
  const lista = await (async () => { const { pag, ctx } = await nueva('es-ES'); const l = await pag.evaluate(() => I18N.lista().map((e) => e.codigo)); await ctx.close(); return l; })();
  check(lista.length === 10, 'idiomas disponibles: ' + lista.join(' '));
  for (const id of lista) {
    const c = await nav.newContext({ locale: 'es-ES', viewport: { width: 1100, height: 700 } });
    const p = (await nueva(null, c)).pag;
    await p.evaluate((i) => I18N.poner(i), id);
    const ok = await abrir(p);
    const crudo = await p.evaluate(() => {
      const tx = [];
      document.querySelectorAll('[data-i18n],[data-i18n-title]').forEach((e) => {
        for (const k of [e.dataset.i18n, e.dataset.i18nTitle]) if (k && IDIOMAS[I18N.actual()][k] === undefined) tx.push(k);
      });
      return tx;
    });
    check(ok && crudo.length === 0, id + ': abre el audio y no quedan claves sin traducir' + (crudo.length ? ' ' + crudo : ''));
    // Selecciona un tramo, aplica efectos y comprueba que los mensajes no tienen {marcas} sin reemplazar
    await p.evaluate(() => { const S = window.estirador.estado(); S.sel = { a: 0.5, b: 1.5 }; });
    const vistos = new Set();
    for (const b of ['bEstirar', 'bAfinar', 'bTonoOrig', 'bNota', 'bVibrato', 'bQuitarVib', 'bFadeIn', 'bFadeOut', 'bVolumen', 'bVolOrig', 'bDeshacer']) {
      await p.evaluate((x) => { const pn = document.getElementById(x).closest('.panel'); if (pn) window.estirador.abrirTab(pn.dataset.tab); document.getElementById(x).click(); }, b);
      await p.waitForTimeout(40);
      vistos.add(await estado(p));
    }
    const malos = [...vistos].filter((m) => /\{\w+\}/.test(m) || /undefined|NaN/.test(m));
    check(malos.length === 0, id + ': mensajes bien formados (' + vistos.size + ' distintos)' + (malos.length ? ' ' + malos.join(' | ') : ''));
    const ancho = await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
    check(ancho, id + ': la pagina no se sale de la pantalla');
    await c.close();
  }

  console.log('Telefono apaisado con un idioma largo');
  {
    const c = await nav.newContext({ locale: 'de-DE', viewport: { width: 740, height: 360 }, hasTouch: true, isMobile: true });
    const p = (await nueva(null, c)).pag;
    const r = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    check(r.sw <= r.cw, 'alemán en 740x360: sin desborde horizontal (' + r.sw + ' <= ' + r.cw + ')');
    const vis = await p.evaluate(() => { const r = document.getElementById('selIdioma').getBoundingClientRect(); return r.bottom <= innerHeight && r.right <= innerWidth; });
    check(vis, 'el selector de idioma se ve en el pie');
    await c.close();
  }

  check(errores.length === 0, 'sin errores de JavaScript' + (errores.length ? ': ' + errores.slice(0, 3).join(' | ') : ''));
  await nav.close(); srv.close();
  console.log(fallos ? fallos + ' FALLOS' : '\nTodo bien');
  process.exit(fallos ? 1 : 0);
})();
