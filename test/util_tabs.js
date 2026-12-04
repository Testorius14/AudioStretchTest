// Ayudante para las pruebas de interfaz: los controles ahora viven en pestañas, y un control de una
// pestaña cerrada no se puede tocar. Esto hace que click/fill/selectOption abran la pestaña del
// control antes de actuar, y que antes de mover el mouse sobre el lienzo se vuelva a la pestaña de
// referencia ("estirar", la que esta abierta al empezar), asi el lienzo siempre esta donde se midio.
module.exports = function parchear(pag) {
  const abrir = (n) => pag.evaluate((x) => window.estirador.abrirTab(x), n);
  const tabDe = (sel) => pag.evaluate((s) => {
    const e = document.querySelector(s), p = e && e.closest('.panel');
    return p ? p.dataset.tab : null;
  }, sel);
  for (const m of ['click', 'fill', 'selectOption', 'tap', 'check', 'uncheck', 'setChecked', 'dblclick']) {
    const orig = pag[m].bind(pag);
    pag[m] = async (sel, ...resto) => {
      const t = typeof sel === 'string' ? await tabDe(sel) : null;
      if (t) await abrir(t);
      return orig(sel, ...resto);
    };
  }
  const mover = pag.mouse.move.bind(pag.mouse);
  pag.mouse.move = async (x, y, opt) => { await abrir('estirar'); return mover(x, y, opt); };
};
