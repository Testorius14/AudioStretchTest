// Estirar, cortar y estirar otra vez no pierde audio, y el boton de reproducir (seleccion / todo):
//   node test/ui_test6.js
// Pruebas de los efectos sobre una zona, en Chrome sin pantalla y con el motor falso:
//   node test/ui_test3.js
// Cubre: llevar a otra nota (deslizar, saltar, semitonos), vibrato (cantidad, velocidad, entrada
// gradual o instantanea), fade in, fade out y volumen; Deshacer; y guardar/abrir proyecto con efectos.
const fs = require('fs'), path = require('path'), http = require('http');
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const Editor = require('../web/editor.js');

const raiz = path.join(__dirname, '..');
const sitio = '/tmp/ui_site3';
fs.rmSync(sitio, { recursive: true, force: true });
fs.mkdirSync(sitio, { recursive: true });
for (const f of fs.readdirSync(path.join(raiz, 'web'))) {
  if (f !== 'world.js') fs.copyFileSync(path.join(raiz, 'web', f), path.join(sitio, f));
}
fs.copyFileSync(path.join(__dirname, 'mock_world.js'), path.join(sitio, 'world.js'));

const SR = 22050, x = new Float32Array(SR * 3);
for (let i = 0; i < x.length; i++) x[i] = 0.5 * Math.sin(2 * Math.PI * 150 * i / SR);
fs.writeFileSync('/tmp/prueba3.wav', Buffer.from(Editor.aWav(x, SR)));

let fallos = 0;
const check = (c, m) => { console.log((c ? '  OK    ' : '  FALLO ') + m); if (!c) fallos++; };

const tipos = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((req, res) => {
  const f = path.join(sitio, req.url === '/' ? 'index.html' : req.url.split('?')[0]);
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': tipos[path.extname(f)] || 'application/octet-stream' });
  res.end(fs.readFileSync(f));
});

(async () => {
  await new Promise((r) => srv.listen(8778, r));
  const nav = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
  const ctxt = await nav.newContext({ locale: 'es-ES', viewport: { width: 1100, height: 700 } });
  const pag = await ctxt.newPage();
  require('./util_tabs')(pag);
  const errores = []; pag.on('pageerror', (e) => errores.push(e.message));
  const estado = () => pag.textContent('#estado');
  const esperar = async (txt, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if ((await estado()).includes(txt)) return true; await pag.waitForTimeout(80); } return false; };
  const S = (f) => pag.evaluate(f);
  let caja;
  const xT = (t) => caja.x + 46 + (caja.width - 46) / 3 * t;
  const arrastrar = async (t0, t1, y = 150) => {
    await pag.evaluate(() => { window.estirador.estado().sel = null; });  // evita agarrar el borde de una seleccion previa
    await pag.mouse.move(xT(t0), caja.y + y); await pag.mouse.down();
    await pag.mouse.move((xT(t0) + xT(t1)) / 2, caja.y + y, { steps: 4 });
    await pag.mouse.move(xT(t1), caja.y + y, { steps: 4 }); await pag.mouse.up();
  };
  const tocar = async (t, y = 150) => { await pag.mouse.move(xT(t), caja.y + y); await pag.mouse.down(); await pag.mouse.up(); };
  await pag.goto('http://localhost:8778/');
  await pag.setInputFiles('#archivo', '/tmp/prueba3.wav'); await esperar('Listo');
  caja = await pag.locator('#c').boundingBox();
  const fin = () => S(() => { const m = window.estirador.estado().est.mapa; return [m.length, m[0], m[m.length - 1]]; });

  console.log('Estirar, cortar, estirar otra vez');
  let largoEsperado = 601;
  await arrastrar(0.5, 1.0); await pag.fill('#factor', '2'); await pag.click('#bEstirar');
  await pag.click('#tCortar'); await tocar(1.2); await pag.click('#tSel');
  await arrastrar(1.5, 2.0); await pag.click('#bEstirar');
  await arrastrar(2.1, 2.6); await pag.fill('#factor', '3'); await pag.click('#bEstirar');
  await arrastrar(0.0, 0.4); await pag.fill('#factor', '1.5'); await pag.click('#bEstirar');
  const [n, ini, ult] = await fin();
  check(ini === 0, 'el comienzo sigue siendo el del audio original (cuadro ' + ini + ')');
  check(ult >= 599.99, 'el final sigue siendo el del audio original (cuadro ' + ult.toFixed(2) + ' de 600)');
  check(n > 601 + 100, 'el audio quedo mas largo, sin recortes (' + n + ' cuadros)');

  console.log('Boton de reproducir: seleccion / todo');
  await arrastrar(1.0, 1.6);
  check((await pag.textContent('#bModoPlay')) === 'Selección', 'por defecto reproduce la selección');
  await pag.click('#bPlay'); await esperar('Reproduciendo');
  let r = await S(() => { const s = window.estirador.estado(); return [s.playIni, s.sonando]; });
  check(Math.abs(r[0] - 1.0) < 0.05, 'con la selección empieza en su comienzo (' + r[0].toFixed(2) + ' s)');
  check((await estado()).includes('selección'), 'el mensaje avisa que reproduce la selección');
  await pag.click('#bPlay');
  await pag.click('#bModoPlay');
  check((await pag.textContent('#bModoPlay')) === 'Todo', 'el boton pasa a Todo');
  await pag.click('#bPlay'); await esperar('Reproduciendo');
  r = await S(() => window.estirador.estado().playIni);
  check(r === 0, 'en modo Todo empieza desde el principio aunque haya selección (' + r + ' s)');
  await pag.click('#bPlay');
  await pag.reload();
  check((await pag.textContent('#bModoPlay')) === 'Todo', 'recuerda la elección al reabrir la página');
  await pag.selectOption('#selIdioma', 'en');
  check((await pag.textContent('#bModoPlay')) === 'All', 'y se traduce al cambiar de idioma');

  check(errores.length === 0, 'sin errores de JavaScript' + (errores.length ? ': ' + errores[0] : ''));
  await nav.close(); srv.close();
  console.log(fallos ? fallos + ' FALLOS' : '\nTodo bien');
  process.exit(fallos ? 1 : 0);
})();
