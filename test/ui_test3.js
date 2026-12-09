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
  await new Promise((r) => srv.listen(8767, r));
  const nav = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
  const ctxt = await nav.newContext({ locale: 'es-ES', viewport: { width: 1100, height: 700 }, acceptDownloads: true });
  const pag = await ctxt.newPage();
  require('./util_tabs')(pag);
  const errores = [];
  pag.on('pageerror', (e) => errores.push('pageerror: ' + e.message));
  pag.on('response', (r) => { if (r.status() === 404) errores.push('404: ' + r.url()); });
  pag.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errores.push('console: ' + m.text()); });

  const estado = () => pag.textContent('#estado');
  const esperar = async (txt, ms = 15000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { if ((await estado()).includes(txt)) return true; await pag.waitForTimeout(80); }
    return false;
  };
  const leer = () => pag.evaluate(() => {
    const S = window.estirador.estado();
    return { n: S.est.mapa.length, gain: Array.from(S.est.gain), vib: Array.from(S.est.vib), semis: Array.from(S.est.semis),
             curva: Array.from(S.curvaAct), base: Array.from(S.curvaBase), hist: S.hist.length,
             totales: Array.from(Editor.semitonosTotales(S.est)) };
  });
  let caja;
  const xT = (t) => caja.x + 46 + (caja.width - 46) / 3 * t;
  const arrastrar = async (t0, t1, y = 150) => {
    await pag.evaluate(() => { window.estirador.estado().sel = null; });  // evita agarrar el borde de una seleccion previa
    await pag.mouse.move(xT(t0), caja.y + y); await pag.mouse.down();
    await pag.mouse.move((xT(t0) + xT(t1)) / 2, caja.y + y, { steps: 4 });
    await pag.mouse.move(xT(t1), caja.y + y, { steps: 4 }); await pag.mouse.up();
  };
  const tocar = async (t, y = 150) => { await pag.mouse.move(xT(t), caja.y + y); await pag.mouse.down(); await pag.mouse.up(); };
  const abrirAudio = async () => { await pag.setInputFiles('#archivo', '/tmp/prueba3.wav'); return esperar('Listo'); };
  const bajarWav = async () => {
    const [d] = await Promise.all([pag.waitForEvent('download', { timeout: 20000 }), pag.click('#bGuardar')]);
    await d.saveAs('/tmp/salida_t3.wav');
    const w = fs.readFileSync('/tmp/salida_t3.wav');
    const pcm = new Int16Array(w.buffer, w.byteOffset + 44, (w.length - 44) / 2);
    const rms = (a, b) => { let s = 0, k = 0; for (let i = (a * SR) | 0; i < Math.min(pcm.length, (b * SR) | 0); i++) { s += pcm[i] * pcm[i]; k++; } return k ? Math.sqrt(s / k) : 0; };
    // frecuencia de cada ciclo (entre pasos por cero ascendentes, interpolando): sirve para medir vibratos
    const ciclos = (a, b) => {
      const t = [];
      for (let i = Math.max(1, (a * SR) | 0); i < Math.min(pcm.length, (b * SR) | 0); i++)
        if (pcm[i - 1] < 0 && pcm[i] >= 0) t.push((i - 1 + (-pcm[i - 1]) / (pcm[i] - pcm[i - 1])) / SR);
      const f = []; for (let k = 1; k < t.length; k++) f.push(1 / (t[k] - t[k - 1]));
      return f;
    };
    return { dur: pcm.length / SR, rms, ciclos };
  };
  const media = (v) => v.reduce((a, b) => a + b, 0) / v.length;
  const nota = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const centsEntre = (a, b) => 1200 * Math.log2(a / b);

  await pag.goto('http://localhost:8767/');
  check(await abrirAudio(), 'abre el audio de prueba');
  caja = await pag.locator('#c').boundingBox();

  console.log('Barra de efectos');
  for (const id of ['modoNota', 'notaDestino', 'bNota', 'vibCents', 'vibHz', 'vibEntrada', 'vibSalida', 'bVibrato', 'bQuitarVib',
                    'bFadeIn', 'bFadeOut', 'volDb', 'bVolumen', 'bVolOrig'])
    check(await pag.locator('#' + id).count() === 1, 'existe #' + id);
  check(await pag.locator('#notaDestino option').count() === 49, 'la lista de notas va de C2 a C6 (49 notas)');
  check(!(await pag.isDisabled('#bFadeIn')), 'los botones se habilitan al abrir un audio');
  await pag.click('#bFadeIn');
  check((await estado()).includes('Primero elegí una zona'), 'sin zona elegida avisa que hay que elegir una');
  check((await leer()).hist === 0, 'y no deja un paso de Deshacer vacio');
  await pag.selectOption('#modoNota', 'semis');
  check(await pag.isHidden('#notaDestino') && await pag.isVisible('#lblSemis'), 'con "semitonos" se muestra el campo de semitonos y se oculta la nota');
  await pag.selectOption('#modoNota', 'deslizar');
  check(await pag.isVisible('#notaDestino') && await pag.isHidden('#lblSemis'), 'y al revés con las otras opciones');
  await pag.screenshot({ path: '/tmp/ui3_0_barra.png' });

  // ---------- Llevar a otra nota ----------
  console.log('Deslizar hasta una nota');
  await arrastrar(1.0, 2.0);
  await pag.selectOption('#modoNota', 'deslizar');
  await pag.selectOption('#notaDestino', '67');   // G4 = 392 Hz
  await pag.click('#bNota');
  check((await estado()).includes('se desliza de a poco hasta G4'), 'mensaje: ' + (await estado()));
  let e = await leer();
  check(Math.abs(centsEntre(e.curva[200], e.base[200])) < 5, 'al empezar la zona (1.0 s) el tono es el original (' + e.curva[200].toFixed(1) + ' Hz)');
  check(Math.abs(centsEntre(e.curva[398], nota(67))) < 70, 'al terminar (2.0 s) llega a G4 (' + e.curva[398].toFixed(1) + ' Hz, G4 = 392.0)');
  let sube = true; for (const j of [225, 250, 275, 335, 360, 385]) sube = sube && e.curva[j] > e.curva[j - 25];  // el motor falso no tiene voz en 1.4-1.6 s  // 125 ms: mas que el vibrato del motor falso
  check(sube && e.curva[335] > e.curva[200] * 1.5 && e.curva[335] < e.curva[398], 'va subiendo de a poco entre medio');
  check(Math.abs(e.curva[100] - e.base[100]) < 1e-9 && Math.abs(e.curva[500] - e.base[500]) < 1e-9, 'lo de afuera de la zona no cambia');
  check(e.hist === 1, 'queda un paso para Deshacer');
  let w = await bajarWav();
  const fIni = media(w.ciclos(1.02, 1.12)), fFin = media(w.ciclos(1.88, 1.98));
  check(Math.abs(fIni - 158) < 12 && Math.abs(fFin - 392) < 40, 'el WAV suena asi: ' + fIni.toFixed(0) + ' Hz al empezar y ' + fFin.toFixed(0) + ' Hz al final');
  await pag.screenshot({ path: '/tmp/ui3_1_deslizar.png' });
  await pag.click('#bDeshacer');
  e = await leer();
  check(e.semis.every((v) => v === 0), 'Deshacer lo deja como estaba');

  console.log('Saltar a una nota');
  await pag.selectOption('#modoNota', 'mover');
  await pag.selectOption('#notaDestino', '57');   // A3 = 220 Hz
  await pag.click('#bNota');
  check((await estado()).includes('saltó a A3'), 'mensaje: ' + (await estado()));
  e = await leer();
  const zonaV = []; for (let j = 200; j < 400; j++) if (e.curva[j] > 0) zonaV.push(e.curva[j]);
  zonaV.sort((a, b) => a - b);
  check(Math.abs(centsEntre(zonaV[zonaV.length >> 1], 220)) < 3, 'el centro de la zona queda en A3 (mediana ' + zonaV[zonaV.length >> 1].toFixed(2) + ' Hz)');
  check(zonaV[zonaV.length - 1] - zonaV[0] > 5, 'y conserva su vibrato (rango ' + (zonaV[zonaV.length - 1] - zonaV[0]).toFixed(1) + ' Hz)');
  await pag.click('#bDeshacer');

  console.log('Subir y bajar semitonos');
  await pag.selectOption('#modoNota', 'semis');
  await pag.fill('#semitonos', '12');
  await pag.click('#bNota');
  e = await leer();
  check(Math.abs(e.curva[250] / e.base[250] - 2) < 1e-6, '+12 semitonos = el doble de frecuencia');
  w = await bajarWav();
  check(Math.abs(media(w.ciclos(1.1, 1.3)) - 316) < 12, 'el WAV suena a ' + media(w.ciclos(1.1, 1.3)).toFixed(0) + ' Hz (2 x 158)');
  await pag.fill('#semitonos', '-3.5');
  await pag.click('#bNota');
  e = await leer();
  check(Math.abs(e.semis[250] - 8.5) < 1e-9, 'se acumula y acepta decimales (+12 y -3.5 = +8.5)');
  await pag.click('#bDeshacer'); await pag.click('#bDeshacer');
  await pag.fill('#semitonos', '12');

  // ---------- Vibrato ----------
  console.log('Vibrato con entrada gradual');
  await arrastrar(0.2, 2.8);
  await pag.fill('#vibCents', '100'); await pag.fill('#vibHz', '5');
  await pag.fill('#vibEntrada', '1'); await pag.fill('#vibSalida', '0');
  await pag.click('#bVibrato');
  check((await estado()).includes('entrando de a poco durante 1 s'), 'mensaje: ' + (await estado()));
  e = await leer();
  const pico = (a, b) => Math.max(...e.vib.slice(a, b).map(Math.abs));
  check(pico(40, 60) < 0.1 && pico(240, 260) > 0.5 && pico(340, 480) > 0.98, 'cantidad: crece de a poco y llega a +-100 cents (' + pico(40, 60).toFixed(2) + ' -> ' + pico(240, 260).toFixed(2) + ' -> ' + pico(340, 480).toFixed(2) + ')');
  check(pico(0, 38) === 0 && pico(562, 601) === 0, 'fuera de la zona no hay vibrato');
  check(Math.abs(e.totales[410] - (e.semis[410] + e.vib[410])) < 1e-12 && Math.abs(e.totales[410]) > 0.05, 'al motor le llega el tono + el vibrato (' + e.totales[410].toFixed(3) + ' semitonos)');
  check(e.hayTono !== false, 'la curva gris del original sigue ahi');
  w = await bajarWav();
  const frecTarde = w.ciclos(2.2, 2.7), frecTemprano = w.ciclos(0.3, 0.5);
  const swing = (v) => Math.max(...v) - Math.min(...v);
  check(swing(frecTarde) > 20 && swing(frecTemprano) < 14, 'el WAV oscila ' + swing(frecTarde).toFixed(0) + ' Hz al final y apenas ' + swing(frecTemprano).toFixed(0) + ' Hz al principio');
  await pag.screenshot({ path: '/tmp/ui3_2_vibrato.png' });
  await pag.click('#bDeshacer');

  console.log('Vibrato instantaneo, cantidad y velocidad');
  await pag.fill('#vibCents', '50'); await pag.fill('#vibHz', '6'); await pag.fill('#vibEntrada', '0');
  await pag.click('#bVibrato');
  check((await estado()).includes('entrando de golpe'), 'mensaje: ' + (await estado()));
  e = await leer();
  const vi = e.vib.slice(40, 120);
  check(Math.max(...vi.map(Math.abs)) > 0.45 && Math.max(...vi.map(Math.abs)) <= 0.5 + 1e-9, 'entra de golpe y la cantidad es +-50 cents');
  let cr = 0; for (let j = 41; j < 560; j++) if (e.vib[j - 1] < 0 && e.vib[j] >= 0) cr++;
  check(cr >= 15 && cr <= 17, 'velocidad 6 Hz durante 2.6 s = ~16 ciclos (' + cr + ')');
  await pag.fill('#vibCents', '0');
  await pag.click('#bVibrato');
  check((await estado()).includes('mayor que 0'), 'una cantidad de 0 se rechaza con un aviso');
  await pag.click('#bQuitarVib');
  e = await leer();
  check(e.vib.every((v) => v === 0), 'Quitar vibrato lo saca');
  await pag.click('#bDeshacer'); await pag.click('#bDeshacer');
  e = await leer();
  check(e.vib.every((v) => v === 0) && e.hist === 0, 'y Deshacer vuelve hasta el principio');

  // ---------- Volumen ----------
  console.log('Fade in y fade out');
  await arrastrar(0.2, 1.2);
  await pag.click('#bFadeIn');
  e = await leer();
  check(e.gain[40] < 0.01 && Math.abs(e.gain[140] - 0.5) < 0.03 && e.gain[240] > 0.99 && e.gain[20] === 1 && e.gain[300] === 1, 'el volumen sube de 0 a 1 a lo largo de la seleccion');
  w = await bajarWav();
  const r1 = w.rms(0.25, 0.35), r2 = w.rms(0.65, 0.75), r3 = w.rms(1.1, 1.2);
  check(r1 < r2 && r2 < r3 && r1 < 0.2 * r3, 'el WAV sube: rms ' + r1.toFixed(0) + ' < ' + r2.toFixed(0) + ' < ' + r3.toFixed(0));
  check(w.rms(0.0, 0.15) > 10000 && w.rms(1.65, 1.95) > 10000, 'y lo de afuera queda con el volumen normal');
  await pag.screenshot({ path: '/tmp/ui3_3_fadein.png' });
  await pag.click('#bDeshacer');
  await arrastrar(1.8, 2.8);
  await pag.click('#bFadeOut');
  w = await bajarWav();
  const o1 = w.rms(1.85, 1.95), o2 = w.rms(2.25, 2.35), o3 = w.rms(2.7, 2.78);
  check(o1 > o2 && o2 > o3 && o3 < 0.2 * o1, 'fade out: rms ' + o1.toFixed(0) + ' > ' + o2.toFixed(0) + ' > ' + o3.toFixed(0));
  await pag.click('#bDeshacer');

  console.log('Volumen en dB');
  await arrastrar(1.0, 2.0);
  await pag.fill('#volDb', '-6');
  await pag.click('#bVolumen');
  w = await bajarWav();
  const sin6 = w.rms(0.2, 0.9), con6 = w.rms(1.65, 1.95);
  check(Math.abs(con6 / sin6 - 0.5) < 0.05, '-6 dB = la mitad de amplitud (' + (con6 / sin6).toFixed(3) + ')');
  check(Math.abs(w.rms(2.1, 2.9) / sin6 - 1) < 0.05, 'afuera de la zona no cambia');
  await pag.click('#bVolOrig');
  e = await leer();
  check(e.gain.every((v) => v === 1), 'Volumen original lo deja como estaba');
  await pag.click('#bDeshacer'); await pag.click('#bDeshacer');

  console.log('Efectos sobre un segmento (herramienta Mover)');
  await abrirAudio();
  await pag.click('#tCortar'); await tocar(1.0); await tocar(2.0);
  await pag.click('#tMover'); await tocar(1.5);
  await pag.click('#bFadeOut');
  check((await estado()).includes('el segmento'), 'mensaje: ' + (await estado()));
  e = await leer();
  check(e.gain[199] === 1 && e.gain[205] > 0.95 && e.gain[395] < 0.05 && e.gain[410] === 1, 'el fade out se aplica solo al segmento elegido');

  // ---------- Proyecto con efectos ----------
  console.log('Guardar y abrir un proyecto con efectos');
  await pag.click('#tSel'); await arrastrar(0.3, 1.3);
  await pag.fill('#vibCents', '40'); await pag.fill('#vibHz', '5.5'); await pag.fill('#vibEntrada', '0.3'); await pag.fill('#vibSalida', '0.1');
  await pag.click('#bVibrato');
  await pag.selectOption('#modoNota', 'deslizar'); await pag.selectOption('#notaDestino', '60');
  await arrastrar(1.6, 2.6); await pag.click('#bNota');
  const antes = await leer();
  const [dp] = await Promise.all([pag.waitForEvent('download', { timeout: 20000 }), pag.click('#bGuardarProy')]);
  await dp.saveAs('/tmp/proyecto_t3.estirador');
  const pag2 = await ctxt.newPage();
  pag2.on('pageerror', (er) => errores.push('pageerror2: ' + er.message));
  await pag2.goto('http://localhost:8767/');
  await pag2.setInputFiles('#archivoProy', '/tmp/proyecto_t3.estirador');
  let ok2 = false;
  for (let i = 0; i < 150 && !ok2; i++) { ok2 = (await pag2.textContent('#estado')).includes('Proyecto abierto'); if (!ok2) await pag2.waitForTimeout(100); }
  check(ok2, 'el proyecto se abre');
  const despues = await pag2.evaluate(() => { const S = window.estirador.estado(); return { gain: Array.from(S.est.gain), vib: Array.from(S.est.vib), semis: Array.from(S.est.semis) }; });
  check(JSON.stringify(despues.vib) === JSON.stringify(antes.vib) && JSON.stringify(despues.semis) === JSON.stringify(antes.semis) && JSON.stringify(despues.gain) === JSON.stringify(antes.gain),
        'vibrato, ida a la nota y volumen vuelven iguales');
  check(despues.vib.some((v) => v !== 0) && despues.semis.some((v) => v !== 0), 'y no estan vacios');
  await pag2.close();

  console.log('Pantalla chica');
  await pag.setViewportSize({ width: 412, height: 800 });
  await pag.waitForTimeout(300);
  await pag.screenshot({ path: '/tmp/ui3_4_telefono.png' });
  check(!(await pag.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), 'la pagina no se sale de la pantalla en un telefono');
  const anchoBarra = await pag.evaluate(() => { const b = document.getElementById('principal'); return [b.scrollWidth, b.clientWidth]; });
  check(anchoBarra[0] > anchoBarra[1], 'la barra principal se desliza con el dedo en un telefono vertical (' + anchoBarra[0] + ' px de contenido en ' + anchoBarra[1] + ' px)');

  check(errores.length === 0, 'sin errores en la consola' + (errores.length ? ': ' + errores.join(' | ') : ''));
  await nav.close(); srv.close();
  console.log(fallos ? '\n' + fallos + ' FALLOS' : '\nTodo bien');
  process.exit(fallos ? 1 : 0);
})().catch((er) => { console.error(er); srv.close(); process.exit(2); });
