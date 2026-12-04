// Prueba de la logica de edicion: node test/test_editor.js
const E = require('../web/editor.js');
let fallos = 0;
function check(c, msg) { console.log((c ? '  OK    ' : '  FALLO ') + msg); if (!c) fallos++; }
const cerca = (a, b, t = 1e-6) => Math.abs(a - b) <= t;

const n = 601; // 3 s a 5 ms
let est = E.estadoInicial(n);
check(est.mapa.length === n && est.mapa[100] === 100 && est.form[5] === 1, 'estado inicial es la identidad');

console.log('Estirar 1.0-2.0 s (cuadros 200-400) x3 conservando el resto');
let r = E.estirar(est, 200, 400, 3, true);
check(r.est.mapa.length === 1001, 'largo ' + r.est.mapa.length + ' (esperado 1001)');
let mono = true; for (let j = 1; j < r.est.mapa.length; j++) mono = mono && r.est.mapa[j] >= r.est.mapa[j - 1];
check(mono, 'el mapa es creciente');
check(cerca(r.est.mapa[100], 100), 'antes del tramo no cambia');
check(cerca(r.est.mapa[200 + 300], 200 + 100), 'a mitad del tramo estirado apunta a mitad del original');
check(cerca(r.est.mapa[1000], 600), 'termina en el ultimo cuadro original');
check(cerca(r.nuevoA, 200) && cerca(r.nuevoB, 800), 'nueva seleccion 200-800');

console.log('Estirar dos veces (composicion)');
let r2 = E.estirar(r.est, 200, 800, 0.5, true);
check(r2.est.mapa.length === 701, 'largo ' + r2.est.mapa.length + ' (esperado 701)');
// En r.est el cuadro 500 apunta al original 300 (200 + 300/3). Con x0.5 sobre 200-800,
// el cuadro 350 de la salida sale del cuadro 500 de r.est, o sea del original 300.
check(cerca(r2.est.mapa[350], 300, 1e-6), 'la composicion apunta al original correcto (' + r2.est.mapa[350] + ')');

console.log('Solo el tramo (descartar el resto)');
let r3 = E.estirar(est, 200, 400, 3, false);
check(r3.est.mapa.length === 601, 'largo ' + r3.est.mapa.length + ' (esperado 601)');
check(cerca(r3.est.mapa[0], 200) && cerca(r3.est.mapa[600], 400), 'va de 200 a 400');
check(cerca(r3.nuevoA, 0) && cerca(r3.nuevoB, 600), 'seleccion cubre todo');

console.log('Tramo demasiado corto');
check(E.estirar(est, 100, 101, 2, true) === null, 'devuelve null');

console.log('Tono');
const f0 = new Float64Array(n).fill(150);
for (let i = 250; i < 300; i++) f0[i] = 0; // zona sin voz
let c = E.curvaPitch(f0, est);
check(cerca(c[100], 150, 1e-6) && c[270] === 0, 'curva: 150 Hz con voz, 0 sin voz');
E.fijarTono(est, f0, 100, 120, 300);
c = E.curvaPitch(f0, est);
check(cerca(c[110], 300, 1e-6), 'fijar tono a 300 Hz');
check(cerca(est.semis[110], 12, 1e-6), 'equivale a +12 semitonos');
check(cerca(c[130], 150), 'fuera del rango no cambia');
let rr = E.estirar(est, 90, 130, 2, true);
const ci = E.curvaPitch(f0, rr.est);
check(cerca(ci[2 * 20 + 90], 300, 1), 'el cambio de tono acompana al estiramiento');

console.log('Notas');
check(E.nombreNota(69) === 'A4' && E.nombreNota(60) === 'C4', 'nombres de nota');
check(cerca(E.midiAHz(69), 440) && cerca(E.hzAMidi(880), 81), 'Hz <-> MIDI');
check(E.esTeclaNegra(61) && !E.esTeclaNegra(60), 'teclas negras');

console.log('WAV');
const w = E.aWav(new Float32Array([0, 0.5, -0.5, 1]), 22050);
const dv = new DataView(w);
check(w.byteLength === 52 && dv.getUint32(24, true) === 22050 && dv.getInt16(46, true) > 16000, 'cabecera y datos del WAV');

// =====================  Cortar, mover, borrar  =====================
console.log('Cortes: dividir y segmentos');
const e0 = E.estadoInicial(n);
let e1 = E.dividir(e0, 200); e1 = E.dividir(e1, 400);
check(JSON.stringify(e1.cortes) === '[200,400]', 'dos cortes: ' + JSON.stringify(e1.cortes));
check(e0.cortes.length === 0, 'dividir no modifica el original');
check(E.dividir(e1, 201) === null, 'no deja cortes a menos de 2 cuadros de otro');
check(E.dividir(e1, 1) === null && E.dividir(e1, n - 1) === null, 'no corta pegado a los bordes');
let sg = E.segmentoEn(e1, 300);
check(sg.c0 === 200 && sg.c1 === 400, 'segmento del medio 200-400');
sg = E.segmentoEn(e1, 0); check(sg.c0 === 0 && sg.c1 === 200, 'primer segmento 0-200');
sg = E.segmentoEn(e1, 600); check(sg.c0 === 400 && sg.c1 === n, 'ultimo segmento 400-' + n);

console.log('Mover un segmento');
let mv = E.mover(e1, 200, 400, 100);
check(mv.c0 === 300 && mv.c1 === 500, 'nuevo lugar 300-500');
check(mv.est.mapa.length === n, 'la linea de tiempo no cambia de largo');
check(mv.est.mapa[199] === 199 && mv.est.mapa[200] === -1 && mv.est.mapa[299] === -1, 'queda silencio donde estaba (200-299)');
check(mv.est.mapa[300] === 200 && mv.est.mapa[499] === 399, 'el segmento llega entero a 300-499');
check(mv.est.mapa[500] === 500 && mv.est.mapa[600] === 600, 'lo que estaba despues no se toca');
check(JSON.stringify(mv.est.cortes) === '[200,300,500]', 'cortes: ' + JSON.stringify(mv.est.cortes));
check(E.esSilencio(mv.est, 200, 300) && !E.esSilencio(mv.est, 300, 310), 'esSilencio');
check(e1.mapa[250] === 250, 'mover no modifica el original');
mv = E.mover(e1, 400, n, 100);
check(mv.est.mapa.length === 701 && mv.est.mapa[700] === 600 && mv.est.mapa[400] === -1, 'pasarse del final alarga la linea de tiempo');
check(JSON.stringify(mv.est.cortes) === '[200,400,500]', 'cortes al alargar: ' + JSON.stringify(mv.est.cortes));
mv = E.mover(e1, 200, 400, -500);
check(mv.c0 === 0 && mv.c1 === 200 && mv.est.mapa[0] === 200, 'no pasa del inicio (se pega en 0)');
check(E.mover(e1, 200, 400, 0) === null, 'mover 0 cuadros devuelve null');

console.log('Borrar');
let bo = E.borrar(e1, 200, 400, true);
check(bo.est.mapa.length === 401 && bo.est.mapa[199] === 199 && bo.est.mapa[200] === 400, 'cerrando el hueco: 401 cuadros y se juntan');
check(JSON.stringify(bo.est.cortes) === '[200]', 'cortes tras cerrar: ' + JSON.stringify(bo.est.cortes));
bo = E.borrar(e1, 200, 400, false);
check(bo.est.mapa.length === n && bo.est.mapa[300] === -1 && bo.est.mapa[400] === 400, 'dejando silencio: mismo largo y hueco de silencio');
check(JSON.stringify(bo.est.cortes) === '[200,400]', 'cortes tras silenciar');
check(E.borrar(e1, 0, n, true) === null, 'no deja borrar todo');
check(E.borrar(e1, 100, 100, true) === null, 'rango vacio devuelve null');

console.log('Estirar respeta los cortes');
r = E.estirar(e1, 250, 350, 2, true);
check(r.est.mapa.length === 701, 'largo ' + r.est.mapa.length + ' (esperado 701)');
check(JSON.stringify(r.est.cortes) === '[200,500]', 'los cortes se desplazan: ' + JSON.stringify(r.est.cortes));
const saltos = E.estadoInicial(20);
for (let j = 10; j < 20; j++) saltos.mapa[j] = 100 + (j - 10);
saltos.cortes = [10];
r = E.estirar(saltos, 5, 15, 2, true);
check(!Array.from(r.est.mapa).some((v) => v > 9.5 && v < 99.5), 'no interpola a traves de un corte (sin cuadros inventados)');
const conHueco = E.estadoInicial(20);
for (let j = 0; j < 20; j++) conHueco.mapa[j] = 100 + j;
conHueco.mapa[10] = -1;
r = E.estirar(conHueco, 5, 15, 2, true);
check(!Array.from(r.est.mapa).some((v) => v > -0.5 && v < 99.5), 'no interpola contra un silencio (sin valores a medio camino)');
check(E.curvaPitch(new Float64Array(20).fill(150), conHueco)[10] === 0, 'un silencio no tiene tono');

// =====================  Afinar a la nota  =====================
console.log('Afinar a la nota');
const NF = 800;
const cents = (hz, ref) => 1200 * Math.log2(hz / ref);
const C4 = E.midiAHz(60), E4 = E.midiAHz(64), A3 = E.midiAHz(57);
const vib = (j, amp) => amp * Math.sin(2 * Math.PI * 5.5 * j * 0.005);
const f0a = new Float64Array(NF);
for (let j = 50; j < 300; j++) f0a[j] = C4 * Math.pow(2, (30 + vib(j, 40)) / 1200);   // C4 +30 cents, vibrato +-40
for (let j = 310; j < 500; j++) f0a[j] = E4 * Math.pow(2, (-25 + vib(j, 30)) / 1200); // E4 -25 cents, vibrato +-30
let estA = E.estadoInicial(NF);
let ra = E.afinar(estA, f0a, 0, NF - 1, { retener: 0, fuerza: 1 });
check(ra.notas === 2, 'detecta 2 notas (' + ra.notas + ')');
let cA = E.curvaPitch(f0a, estA), dev1 = 0, dev2 = 0;
for (let j = 50; j < 300; j++) dev1 = Math.max(dev1, Math.abs(cents(cA[j], C4)));
for (let j = 310; j < 500; j++) dev2 = Math.max(dev2, Math.abs(cents(cA[j], E4)));
check(dev1 < 0.01, 'la nota de +30 cents queda exacta en C4 (desvio maximo ' + dev1.toFixed(4) + ' cents)');
check(dev2 < 0.01, 'la nota de -25 cents queda exacta en E4 (desvio maximo ' + dev2.toFixed(4) + ' cents)');
check(cA[0] === 0 && cA[305] === 0 && cA[600] === 0, 'donde no hay voz no se toca');
check(cerca(estA.semis[0], 0) && cerca(estA.semis[600], 0), 'semitonos sin cambio fuera de las notas');

estA = E.estadoInicial(NF);
ra = E.afinar(estA, f0a, 0, NF - 1, { retener: 1, fuerza: 1 });
cA = E.curvaPitch(f0a, estA);
const cc = []; for (let j = 50; j < 300; j++) cc.push(cents(cA[j], C4));
const ordenado = cc.slice().sort((a, b) => a - b);
check(Math.abs(ordenado[ordenado.length >> 1]) < 3, 'conservando el vibrato: la nota queda centrada en C4 (mediana ' + ordenado[ordenado.length >> 1].toFixed(2) + ' cents)');
check(ordenado[ordenado.length - 1] - ordenado[0] > 60, 'el vibrato se conserva (rango ' + (ordenado[ordenado.length - 1] - ordenado[0]).toFixed(0) + ' cents)');

estA = E.estadoInicial(NF);
E.afinar(estA, f0a, 0, NF - 1, { retener: 1, fuerza: 0.5 });
cA = E.curvaPitch(f0a, estA);
const c5 = []; for (let j = 50; j < 300; j++) c5.push(cents(cA[j], C4));
c5.sort((a, b) => a - b);
check(Math.abs(c5[c5.length >> 1] - 15) < 3, 'fuerza 50%: llega a la mitad del camino (mediana ' + c5[c5.length >> 1].toFixed(2) + ' cents, esperado ~15)');

console.log('Afinar: solo una parte, y notas pegadas');
estA = E.estadoInicial(NF);
E.afinar(estA, f0a, 0, 150, { retener: 0, fuerza: 1 });
check(estA.semis[100] !== 0 && estA.semis[200] === 0, 'solo cambia dentro del rango pedido');
const f0b = new Float64Array(400);
for (let j = 0; j < 200; j++) f0b[j] = C4 * Math.pow(2, (20 + vib(j, 30)) / 1200);
for (let j = 200; j < 400; j++) f0b[j] = E4 * Math.pow(2, (10 + vib(j, 30)) / 1200);
const estB = E.estadoInicial(400);
const dn = E.detectarNotas(f0b, estB, 0, 399);
check(dn.notas.length === 2 && Math.abs(dn.notas[0].j1 - 199) <= 6, 'dos notas pegadas, el limite cae cerca del cuadro 200 (' + dn.notas.map((x) => x.j0 + '-' + x.j1).join(', ') + ')');
E.afinar(estB, f0b, 0, 399, { retener: 0, fuerza: 1 });
const cB = E.curvaPitch(f0b, estB);
let salto = 0;
for (let j = 1; j < 400; j++) salto = Math.max(salto, Math.abs(12 * Math.log2(cB[j] / cB[j - 1])));
check(salto < 2, 'el salto entre notas pegadas se reparte en una rampa (maximo ' + salto.toFixed(2) + ' semitonos por cuadro, sin rampa seria 4)');
check(Math.abs(cents(cB[100], C4)) < 0.01 && Math.abs(cents(cB[300], E4)) < 0.01, 'las dos notas quedan exactas');

console.log('Afinar: vibrato ancho no se parte en varias notas');
const f0c = new Float64Array(400);
for (let j = 0; j < 400; j++) f0c[j] = A3 * Math.pow(2, vib(j, 80) / 1200);  // +-0.8 semitonos (vibrato ancho)
const estC = E.estadoInicial(400);
const rc = E.afinar(estC, f0c, 0, 399, { retener: 0, fuerza: 1 });
const cC = E.curvaPitch(f0c, estC);
let devC = 0; for (let j = 0; j < 400; j++) devC = Math.max(devC, Math.abs(cents(cC[j], A3)));
check(rc.notas === 1, 'una sola nota (' + rc.notas + ')');
check(devC < 0.01, 'queda plana en A3 (desvio maximo ' + devC.toFixed(4) + ' cents)');

console.log('Afinar: respeta cortes y silencios');
const estD = E.estadoInicial(NF);
estD.cortes = [150];
const dd = E.detectarNotas(f0a, estD, 0, NF - 1);
check(dd.notas.some((x) => x.j1 === 149) && dd.notas.some((x) => x.j0 === 150), 'una nota no cruza un corte');
const estE = E.estadoInicial(NF);
for (let j = 100; j < 130; j++) estE.mapa[j] = -1;
E.afinar(estE, f0a, 0, NF - 1, { retener: 0, fuerza: 1 });
check(estE.semis[110] === 0, 'el silencio no se afina');
const estF = E.estadoInicial(NF);
check(E.afinar(estF, new Float64Array(NF), 0, NF - 1, {}).notas === 0, 'sin voz: 0 notas');
E.restablecerTono(estA, 0, NF - 1);
check(estA.semis.every((v) => v === 0), 'restablecer tono');

// =====================  Proyecto  =====================
console.log('Archivo de proyecto');
const audioP = new Int16Array([0, 1000, -1000, 32767, -32768, 5, 7]);
const estP = { mapa: Float64Array.from([0, 1, 2, -1, 4]), semis: Float64Array.from([0, 0.5, 0, 0, -0.25]),
               form: Float64Array.from([1, 1, 1, 1, 1.2]), cortes: [2, 3] };
const bufP = E.guardarProyecto({ fs: 22050, fp: 5, f0min: 71, f0max: 800, harvest: true, cuadrosOrig: 5, audio: audioP, est: estP });
const pp = E.leerProyecto(bufP);
check(pp.fs === 22050 && pp.fp === 5 && pp.f0min === 71 && pp.f0max === 800 && pp.harvest === true && pp.cuadrosOrig === 5, 'parametros');
check(Array.from(pp.audio).join() === Array.from(audioP).join(), 'audio identico');
check(Array.from(pp.est.mapa).join() === Array.from(estP.mapa).join() && Array.from(pp.est.semis).join() === Array.from(estP.semis).join()
      && Array.from(pp.est.form).join() === Array.from(estP.form).join(), 'ediciones identicas (incluye el silencio)');
check(JSON.stringify(pp.est.cortes) === '[2,3]', 'cortes');
let lanzo = false; try { E.leerProyecto(new ArrayBuffer(40)); } catch (e) { lanzo = true; }
check(lanzo, 'un archivo cualquiera se rechaza');
lanzo = false; try { E.leerProyecto(bufP.slice(0, bufP.byteLength - 10)); } catch (e) { lanzo = true; }
check(lanzo, 'un proyecto cortado se rechaza');

// =====================  Volumen: fades  =====================
console.log('Fade in, fade out y volumen');
let ev = E.estadoInicial(601);
E.fade(ev, 200, 400, 'in');
check(ev.gain[200] === 0 && cerca(ev.gain[300], 0.5) && cerca(ev.gain[400], 1) && ev.gain[100] === 1 && ev.gain[500] === 1,
      'fade in: sube de 0 a 1 dentro de la zona y no toca lo de afuera');
const evo = E.estadoInicial(601);
E.fade(evo, 200, 400, 'out');
check(evo.gain[200] === 1 && cerca(evo.gain[300], 0.5) && cerca(evo.gain[400], 0) && evo.gain[500] === 1, 'fade out: baja de 1 a 0');
const evg = E.estadoInicial(601);
E.volumen(evg, 100, 200, -6.0206);
check(cerca(evg.gain[150], 0.5, 1e-4) && evg.gain[99] === 1 && evg.gain[201] === 1, 'volumen -6 dB = la mitad de amplitud, solo en la zona');
E.volumen(evg, 100, 200, 6.0206);
check(cerca(evg.gain[150], 1, 1e-3), '+6 dB lo deja como estaba');
E.fade(evg, 100, 200, 'in'); E.restablecerVolumen(evg, 100, 200);
check(evg.gain.every((v) => v === 1), 'restablecer volumen');

console.log('El volumen y el vibrato acompanan a estirar, mover y borrar');
r = E.estirar(ev, 200, 400, 2, true);
check(r.est.gain.length === r.est.mapa.length && r.est.vib.length === r.est.mapa.length, 'todos los canales tienen el largo nuevo');
check(cerca(r.est.gain[200], 0) && cerca(r.est.gain[400], 0.5) && cerca(r.est.gain[600], 1), 'estirar x2 estira tambien el fade');
const ev2 = E.estadoInicial(601);
E.fade(ev2, 200, 400, 'in'); ev2.cortes = [200, 400];
const mv2 = E.mover(ev2, 200, 400, 100);
check(mv2.est.gain[250] === 1 && cerca(mv2.est.gain[300], 0) && cerca(mv2.est.gain[400], 0.5), 'mover lleva el fade con el segmento y deja volumen neutro donde estaba');
const bo2 = E.borrar(ev2, 200, 400, true);
check(bo2.est.gain.length === 401 && bo2.est.vib.length === 401 && bo2.est.semis.length === 401, 'borrar cerrando el hueco acorta todos los canales');
const evv = E.estadoInicial(601);
E.aplicarVibrato(evv, 200, 400, { cents: 50, hz: 5, entrada: 0, salida: 0, fp: 5 });
evv.cortes = [200, 400];
const mv3 = E.mover(evv, 200, 400, 100);
check(mv3.est.vib[250] === 0 && cerca(mv3.est.vib[310], evv.vib[210]), 'mover lleva el vibrato con el segmento');
check(E.copiar(evv).vib !== evv.vib && cerca(E.copiar(evv).vib[210], evv.vib[210]), 'copiar hace una copia independiente del vibrato');
const viejo = { mapa: Float64Array.from([0, 1, 2, 3, 4]), semis: new Float64Array(5), form: new Float64Array(5).fill(1), cortes: [] };
check(E.estirar(viejo, 0, 4, 2, true).est.gain.every((v) => v === 1), 'un estado sin volumen (version anterior) se completa con valores neutros');

console.log('Aplicar el volumen al audio');
const yG = new Float32Array(2206).fill(1);
const gG = new Float64Array(21); for (let j = 0; j < 21; j++) gG[j] = j / 20;
E.aplicarGanancia(yG, 22050, 5, gG);
check(yG[0] === 0 && Math.abs(yG[1103] - 0.5) < 0.01 && Math.abs(yG[2205] - 1) < 0.01, 'rampa de 0 a 1 sobre el audio');
const yN = new Float32Array(100).fill(0.7);
E.aplicarGanancia(yN, 22050, 5, new Float64Array(5).fill(1));
check(yN.every((v) => Math.abs(v - 0.7) < 1e-6), 'sin cambios de volumen el audio queda igual');

// =====================  Vibrato  =====================
console.log('Vibrato');
const cruces = (arr, a, b) => { let c = 0; for (let j = a + 1; j < b; j++) if (arr[j - 1] < 0 && arr[j] >= 0) c++; return c; };
const picoEn = (arr, a, b) => { let m = 0; for (let j = a; j < b; j++) m = Math.max(m, Math.abs(arr[j])); return m; };
let ev3 = E.estadoInicial(601);
let rvib = E.aplicarVibrato(ev3, 100, 500, { cents: 50, hz: 5, entrada: 0, salida: 0, fp: 5 });
check(rvib.cuadros === 401, 'afecta los cuadros de la zona (' + rvib.cuadros + ')');
check(picoEn(ev3.vib, 100, 501) > 0.495 && picoEn(ev3.vib, 100, 501) <= 0.5 + 1e-9, 'cantidad: 50 cents = +-0.5 semitonos (pico ' + picoEn(ev3.vib, 100, 501).toFixed(3) + ')');
check(picoEn(ev3.vib, 0, 100) === 0 && picoEn(ev3.vib, 501, 601) === 0, 'fuera de la zona no hay vibrato');
const cr = cruces(ev3.vib, 100, 500);
check(cr >= 9 && cr <= 11, 'velocidad: 5 Hz durante 2 s = ~10 ciclos (' + cr + ')');
check(Math.abs(ev3.vib[105]) > 0.3, 'sin entrada gradual empieza de golpe (a los 25 ms ya vale ' + ev3.vib[105].toFixed(2) + ')');

let ev4 = E.estadoInicial(601);
E.aplicarVibrato(ev4, 100, 500, { cents: 50, hz: 5, entrada: 1, salida: 0, fp: 5 });
const picos4 = [100, 140, 180, 220, 260].map((j) => picoEn(ev4.vib, j, j + 40));   // un ciclo (0.2 s) cada uno
check(picos4[0] < 0.05 && picos4.every((p, i) => i === 0 || p >= picos4[i - 1] - 1e-9) && picos4[4] > 0.3,
      'con entrada gradual de 1 s va creciendo ciclo a ciclo: ' + picos4.map((p) => p.toFixed(2)).join(' < '));
check(picoEn(ev4.vib, 320, 500) > 0.49, 'y despues llega a la cantidad completa');

let ev5 = E.estadoInicial(601);
E.aplicarVibrato(ev5, 100, 500, { cents: 50, hz: 5, entrada: 0, salida: 0.5, fp: 5 });
check(picoEn(ev5.vib, 100, 180) > 0.49 && picoEn(ev5.vib, 490, 501) < 0.05, 'con salida gradual se apaga al final');
let ev6 = E.estadoInicial(601);
E.aplicarVibrato(ev6, 100, 500, { cents: 50, hz: 5, entrada: 0, fp: 5 });
check(Math.abs(ev6.vib[500]) < 1e-9 && Math.abs(ev6.vib[498]) < 0.05, 'por defecto se apaga en unos 60 ms (no termina en un salto)');

E.aplicarVibrato(ev3, 100, 500, { cents: 20, hz: 5, entrada: 0, salida: 0, fp: 5 });
check(picoEn(ev3.vib, 100, 501) < 0.201, 'aplicar de nuevo reemplaza (no suma): pico ' + picoEn(ev3.vib, 100, 501).toFixed(3));
const evSil = E.estadoInicial(601);
for (let j = 300; j < 320; j++) evSil.mapa[j] = -1;
E.aplicarVibrato(evSil, 100, 500, { cents: 50, hz: 5, entrada: 0, salida: 0, fp: 5 });
check(picoEn(evSil.vib, 300, 320) === 0, 'el silencio no lleva vibrato');
E.quitarVibrato(ev3, 200, 300);
check(picoEn(ev3.vib, 200, 301) === 0 && picoEn(ev3.vib, 100, 199) > 0, 'quitar vibrato solo en la zona');

const f0v = new Float64Array(601).fill(200);
const cv = E.curvaPitch(f0v, ev4);
check(cerca(cv[300], 200 * Math.pow(2, ev4.vib[300] / 12), 1e-9), 'la curva de tono incluye el vibrato');
const cvBase = E.curvaPitch(f0v, ev4, false);
check(cerca(cvBase[300], 200, 1e-9), 'y la curva original no');
const st = E.semitonosTotales(ev4);
check(cerca(st[300], ev4.vib[300]), 'los semitonos totales son tono + vibrato');
const estAV = E.estadoInicial(601);
E.aplicarVibrato(estAV, 100, 500, { cents: 50, hz: 5, entrada: 0, salida: 0, fp: 5 });
const vibAntes = estAV.vib.slice();
E.afinar(estAV, f0v, 0, 600, { retener: 0, fuerza: 1 });
check(estAV.vib.every((v, j) => v === vibAntes[j]), 'afinar no borra el vibrato (se pueden usar en cualquier orden)');
E.restablecerTono(estAV, 0, 600);
check(estAV.vib.every((v, j) => v === vibAntes[j]), 'restablecer el tono tampoco');

// =====================  Llevar una zona a otra nota  =====================
console.log('Ir a una nota');
const f0n = new Float64Array(601).fill(E.midiAHz(60) * Math.pow(2, 0.3 / 12));   // C4 + 30 cents
const E4m = 64, G4m = 67;
let estN = E.estadoInicial(601);
let rn = E.moverANota(estN, f0n, 100, 300, E4m);
let cn = E.curvaPitch(f0n, estN);
check(rn.cuadros === 201 && Math.abs(cents(cn[200], E.midiAHz(E4m))) < 0.01, 'mover a la nota: la zona queda exacta en E4');
check(cerca(cn[50], f0n[50], 1e-9) && cerca(cn[350], f0n[350], 1e-9), 'lo de afuera no cambia');
check(cerca(estN.semis[250], 3.7, 1e-9), 'subio 3.7 semitonos (de C4+30c a E4)');

const f0vn = new Float64Array(601);
for (let j = 0; j < 601; j++) f0vn[j] = E.midiAHz(60) * Math.pow(2, (30 + 40 * Math.sin(2 * Math.PI * 5.5 * j * 0.005)) / 1200);
estN = E.estadoInicial(601);
E.moverANota(estN, f0vn, 100, 400, E4m);
cn = E.curvaPitch(f0vn, estN);
const centrosN = []; for (let j = 100; j <= 400; j++) centrosN.push(cents(cn[j], E.midiAHz(E4m))); centrosN.sort((a, b) => a - b);
check(Math.abs(centrosN[centrosN.length >> 1]) < 3 && centrosN[centrosN.length - 1] - centrosN[0] > 60,
      'con vibrato: el centro queda en E4 y el vibrato se conserva (mediana ' + centrosN[centrosN.length >> 1].toFixed(2) + ' cents)');

estN = E.estadoInicial(601);
rn = E.transponer(estN, f0n, 100, 300, 12);
cn = E.curvaPitch(f0n, estN);
check(cerca(cn[200], 2 * f0n[200], 1e-6) && cerca(cn[301], f0n[301], 1e-9), 'subir 12 semitonos = el doble de frecuencia, solo en la zona');
E.transponer(estN, f0n, 100, 300, -0.5);
check(cerca(estN.semis[200], 11.5, 1e-9), 'acepta medios semitonos y se acumula');

console.log('Deslizar hasta una nota');
estN = E.estadoInicial(601);
rn = E.deslizarANota(estN, f0n, 100, 400, G4m, true);
cn = E.curvaPitch(f0n, estN);
check(Math.abs(cents(cn[100], f0n[100])) < 0.01, 'al principio de la zona no cambia nada');
check(Math.abs(cents(cn[400], E.midiAHz(G4m))) < 0.5, 'al final llega exacto a G4 (' + cents(cn[400], E.midiAHz(G4m)).toFixed(3) + ' cents)');
let creciente = true; for (let j = 101; j <= 400; j++) creciente = creciente && cn[j] >= cn[j - 1] - 1e-9;
check(creciente, 'sube de forma pareja, sin saltos ni vueltas');
check(cerca(cn[50], f0n[50], 1e-9) && cerca(cn[450], f0n[450], 1e-9), 'lo de afuera no cambia');
const mitad = cents(cn[250], f0n[250]);
check(Math.abs(mitad - (100 * (67 - (60.3))) / 2) < 5, 'a mitad de camino va por la mitad (' + mitad.toFixed(0) + ' cents)');
const paso0 = Math.abs(12 * Math.log2(cn[101] / cn[100])), pasoMedio = Math.abs(12 * Math.log2(cn[251] / cn[250]));
check(paso0 < pasoMedio / 3, 'la curva "suave" arranca despacio (' + paso0.toFixed(4) + ' vs ' + pasoMedio.toFixed(4) + ' semitonos por cuadro)');
estN = E.estadoInicial(601);
E.deslizarANota(estN, f0n, 100, 400, G4m, false);
cn = E.curvaPitch(f0n, estN);
check(Math.abs((estN.semis[250] - estN.semis[150]) - (estN.semis[350] - estN.semis[250])) < 1e-9, 'con curva lineal avanza parejo');
const f0g = f0n.slice(); for (let j = 200; j < 220; j++) f0g[j] = 0;
estN = E.estadoInicial(601);
E.deslizarANota(estN, f0g, 100, 400, G4m, true);
check(estN.semis[210] > estN.semis[199] && estN.semis[210] < estN.semis[221], 'un hueco sin voz en medio no corta el deslizamiento');
const sinVoz = E.estadoInicial(601);
check(E.deslizarANota(sinVoz, new Float64Array(601), 0, 600, 60, true).cuadros === 0 && sinVoz.semis.every((v) => v === 0), 'sin voz no hace nada');
check(E.moverANota(sinVoz, new Float64Array(601), 0, 600, 60).cuadros === 0, 'mover a la nota sin voz tampoco');

console.log('Proyecto con volumen y vibrato');
const estQ = E.estadoInicial(50);
E.fade(estQ, 10, 30, 'in'); E.aplicarVibrato(estQ, 5, 45, { cents: 40, hz: 6, entrada: 0.1, salida: 0.05, fp: 5 });
estQ.semis[7] = -0.75; estQ.cortes = [20];
const audQ = new Int16Array(200).map((_, i) => (i * 37) % 2000 - 1000);
const pq = E.leerProyecto(E.guardarProyecto({ fs: 22050, fp: 5, f0min: 71, f0max: 800, harvest: false, cuadrosOrig: 50, audio: audQ, est: estQ }));
check(['mapa', 'semis', 'form', 'gain', 'vib'].every((k) => Array.from(pq.est[k]).join() === Array.from(estQ[k]).join()), 'los cinco canales vuelven iguales');
check(JSON.stringify(pq.est.cortes) === '[20]' && Array.from(pq.audio).join() === Array.from(audQ).join(), 'cortes y audio');

// proyecto de la version anterior (solo semis y form): se arma a mano con el formato viejo
function proyectoV1() {
  const n = 5, nAudio = 4;
  const cab = new TextEncoder().encode(JSON.stringify({ v: 1, fs: 22050, fp: 5, f0min: 71, f0max: 800, harvest: false, cuadrosOrig: 5, nAudio, n, cortes: [2] }));
  const rel = (x) => (8 - (x % 8)) % 8;
  const off0 = 8 + cab.length + rel(8 + cab.length), offF = off0 + nAudio * 2 + rel(nAudio * 2);
  const buf = new ArrayBuffer(offF + n * 8 * 3), u8 = new Uint8Array(buf);
  u8.set([0x45, 0x56, 0x50, 0x31]); new DataView(buf).setUint32(4, cab.length, true); u8.set(cab, 8);
  new Int16Array(buf, off0, nAudio).set([1, 2, 3, 4]);
  new Float64Array(buf, offF, n).set([0, 1, 2, 3, 4]);
  new Float64Array(buf, offF + n * 8, n).set([0, 0.5, 0, 0, 0]);
  new Float64Array(buf, offF + n * 16, n).set([1, 1, 1, 1, 1.5]);
  return buf;
}
const p1 = E.leerProyecto(proyectoV1());
check(Array.from(p1.est.semis).join() === '0,0.5,0,0,0' && p1.est.form[4] === 1.5 && JSON.stringify(p1.est.cortes) === '[2]', 'un proyecto de la version anterior se abre');
check(p1.est.gain.length === 5 && p1.est.gain.every((v) => v === 1) && p1.est.vib.every((v) => v === 0), 'y se le agregan volumen y vibrato neutros');

console.log(fallos ? '\n' + fallos + ' FALLOS' : '\nTodo bien');
process.exit(fallos ? 1 : 0);
