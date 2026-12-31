# Estirador vocal (WORLD en el navegador)

Editor de voz que corre en una página web (también en el teléfono): abrís un audio, ves el tono
en un piano roll, y podés estirar, cortar, mover y afinar. Usa el vocoder WORLD compilado a
WebAssembly. Se puede instalar como app y funciona sin conexión.

## Qué hace

**Cómo está organizada la pantalla.** Arriba, una sola barra con lo que se usa siempre (Seleccionar,
Tono, Cortar, Mover, Deshacer, Reproducir, zoom). A la derecha hay cuatro pestañas que abren el
resto: **Archivo** (abrir, guardar, calidad), **Estirar** (estirar y borrar), **Afinar** y **Efectos**.
En un teléfono apaisado todas arrancan cerradas para dejar la onda lo más grande posible; al abrir
una, el panel flota sobre la onda y se cierra al tocar la misma pestaña o al tocar la onda. En
pantallas altas el panel empuja la onda en vez de taparla. Si la barra no entra, se desliza con el dedo.

- **Seleccionar**: arrastrá para elegir un tramo (los bordes naranjas se pueden ajustar).
- **Estirar**: alarga o acorta solo ese tramo (factor 2 = dura el doble). Con "Conservar resto"
  marcado queda el audio de antes y después; si no, queda solo el tramo estirado.
- **Cortar**: tocá donde quieras partir el audio en segmentos (podés arrastrar para ajustar antes
  de soltar). Los cortes se ven como líneas blancas con un triángulo arriba.
- **Mover**: tocá un segmento para elegirlo y arrastralo en el tiempo. Donde estaba queda en
  silencio, y pisa lo que haya donde cae. Si se pasa del final, el audio se alarga.
- **Borrar**: borra el segmento elegido (herramienta Mover) o el tramo seleccionado. Con "Cerrar
  hueco" se juntan las partes; sin eso queda silencio.
- **Afinar a la nota**: lleva cada nota cantada a su nota exacta (si cantó C4 con +30 cents, queda
  en C4; si cantó F3 con -25 cents, queda en F3). Actúa en la selección, o en todo el audio si no
  hay selección. Tres modos:
  - *Nota exacta (plana)*: cada nota queda en una línea recta, sin vibrato.
  - *Con algo de vibrato*: conserva la mitad del vibrato.
  - *Solo corregir desafinación*: centra la nota en su tono exacto pero conserva el vibrato.
  El porcentaje indica cuánto se acerca a la nota exacta (100 % = del todo).
- **Tono**: dibujá con el dedo o el mouse sobre las notas para cambiar el tono donde hay voz.
  **Tono original** vuelve atrás en la selección (o en todo). La curva gris es siempre el original.
- **Efectos sobre una zona** (tercera barra). La zona es la selección, o el segmento elegido con
  Mover. Si no hay ninguna, avisa.
  - *Llevar a otra nota*: **Deslizar hasta la nota** (empieza en el tono original y llega de a poco
    a la nota elegida), **Saltar a la nota** (toda la zona pasa a esa nota y conserva su vibrato) o
    **Subir/bajar semitonos** (acepta decimales; se acumula).
  - *Vibrato*: cantidad en cents, velocidad en Hz, **entrada** y **salida** en segundos. Entrada 0 =
    el vibrato empieza de golpe; entrada 1 = va creciendo durante 1 s. **Quitar vibrato** lo borra.
  - *Fade in / Fade out* sobre la zona, y *Volumen* en dB (-6 dB = la mitad). **Volumen original**
    lo restablece.
  - El vibrato y el volumen siguen al audio si después estirás, cortás, movés o borrás. Conviene
    poner el vibrato **después** de estirar: estirar un tramo con vibrato lo hace más lento.
- Deshacer (hasta 40 pasos), zoom (+ / −, o Ctrl + rueda), desplazamiento, reproducir y guardar WAV.
- **Guardar proyecto / Abrir proyecto**: guarda el audio y todas las ediciones en un archivo
  `.estirador` para seguir después. Al abrirlo se vuelve a analizar el audio, así que tarda lo mismo
  que la primera vez.
- **Instalar app**: en Chrome de Android aparece el botón "Instalar app" (o el menú ⋮ → "Instalar
  app"). En iPhone: Compartir → "Agregar a inicio". Después se abre desde el ícono y funciona sin
  internet.

## Qué reproduce el botón de reproducir

Abajo a la derecha, junto al selector de idioma, hay un botón que alterna entre **Selección** y **Todo**.
Con "Selección" (lo que viene por defecto), si hay una selección o un segmento elegido con Mover, Reproducir
suena solo eso y el mensaje de estado lo avisa; con "Todo" suena el audio completo desde el principio aunque
haya selección. Después de Estirar la selección queda sobre el tramo estirado, así que con "Selección" solo
se oye ese tramo. La elección se recuerda. `node test/ui_test6.js` lo comprueba.

## Idiomas

La página está en español, inglés, portugués, francés, alemán, italiano, japonés, chino, coreano y ruso.
Al abrirla usa el idioma del navegador (si no está entre esos, inglés); se puede cambiar con el
selector de abajo a la derecha y la elección queda recordada. Todos los textos están en `web/i18n.js`:
un bloque por idioma (`IDIOMAS.xx`) con las mismas claves. Para agregar un idioma, copiá el bloque `es`,
traducilo y poné el nombre en `nombre`; aparece solo en el selector. Si a un idioma le falta una clave,
se usa la del español. Las traducciones las escribió Claude y conviene que las revise gente que hable
cada idioma. `node test/ui_test5.js` comprueba detección, cambio, recuerdo y que no falte ninguna clave.

## Cómo está armado

```
src/world_wasm.cpp      capa sobre WORLD: analizar, sintetizar siguiendo un mapa de tiempo
third_party/world/      código de WORLD (Masanori Morise, licencia BSD modificada)
web/index.html          interfaz
web/editor.js           lógica de edición (cortes, mover, borrar, afinar, proyecto)
web/worker.js           corre WORLD en segundo plano
web/world.js            LO GENERA build.sh (WebAssembly embebido)
web/sw.js, manifest     app instalable y sin conexión
test/                   pruebas
build.sh                compila a WebAssembly
```

Todas las ediciones son operaciones sobre un "mapa de tiempo" con un valor por cada 5 ms: de qué
cuadro del audio original sale cada cuadro del resultado (o silencio), más el cambio de tono por
cuadro. Estirar es recorrer más despacio los cuadros de análisis de WORLD (tono, timbre y
aspereza) dentro del tramo; cortar y mover reordenan ese mapa; afinar ajusta el cambio de tono.
Luego WORLD sintetiza el audio siguiendo el mapa.

## Cómo compilarlo

Necesitás `web/world.js`, que sale de compilar con Emscripten. Lo más simple es GitHub:

1. Subí esta carpeta a un repositorio público de GitHub (rama `main`), incluida la carpeta oculta
   `.github`.
2. En Settings → Pages, elegí "GitHub Actions" como fuente.
3. Cada vez que subas cambios, `.github/workflows/publicar.yml` corre las pruebas, compila y
   publica la página. El link queda en Settings → Pages.

En tu PC: instalá Emscripten (en Arch, el paquete `emscripten`), corré `bash build.sh` y abrí la
carpeta `web` con `python -m http.server 8000` (hay que abrirla por http, no con doble clic).

## Pruebas

- `test/test_nativo.cpp`: el motor de C++ con una voz sintética (estirar, tono, formantes, silencios
  y saltos, vibrato). Se corre en GitHub antes de compilar.
- `node test/test_editor.js`: la lógica de edición, incluida la detección y afinado de notas. Se
  corre en GitHub antes de compilar.
- `node test/ui_test.js`, `ui_test2.js`, `ui_test3.js` (efectos) y `ui_test4.js` (pantalla apaisada y pestañas; `util_tabs.js` es un ayudante común): la página en Chrome sin pantalla, con un motor
  falso (`test/mock_world.js`) que reemplaza a WORLD. Necesitan Playwright; no corren en GitHub.

**No verificado** (no se pudo en el entorno donde se escribió):
- Cómo suena WORLD con voces reales, en particular tras cambios grandes de tono o muchos cortes.
- La detección de notas con canto real: se probó con voces sintéticas con vibrato de hasta ±0,6
  semitonos. Vibratos más anchos (±1 semitono o más) o glissandos largos pueden partir una nota
  en varias.
- Cómo suenan los efectos con canto real (se probaron con el motor falso y, el vibrato, con WORLD en C++ nativo y una voz sintética).
- Que no haya clics en los bordes de los segmentos movidos o cortados (no se agregó fundido).
- El rendimiento y la memoria en un teléfono.

## Límites conocidos

- Zumbido en voces susurradas o muy soplantes: D4C (el módulo de WORLD que estima cuánto de la voz
  es ruido) solo mide el ruido a partir de ~3 kHz y supone que por debajo de ~1,5 kHz todo es
  periódico. En un susurro con algo de voz eso sonaba como un zumbido tonal. Ahora se mide también
  la periodicidad real de los graves y, cuando es baja, se sube el ruido de esa zona
  (`corregir_aperiodicidad_graves` en `src/world_wasm.cpp`). Es una mejora moderada, no una solución
  total, y con voz limpia no cambia nada. Sigue sin reproducirse: ruidos de muy baja frecuencia
  (< ~70 Hz, como golpes de aire) y clics muy breves, que WORLD suaviza o pierde.

- Detección de tono frágil: Harvest y DIO reducen internamente la señal a ~8 kHz, y el contenido por
  encima de ~3,7 kHz se pliega sobre la banda del tono. En audios con bordes duros y mucho brillo,
  una nota clarísima podía darse por "sin voz" (y sonar como ruido) por diferencias de -40 dB en
  8-11 kHz, que dependían incluso del remuestreo. Ahora el tono se busca sobre una copia filtrada
  por debajo de 4 kHz (o 3 veces el tono máximo, si es mayor) en `src/world_wasm.cpp`; el espectro
  y la aperiodicidad siguen usando el audio original. `test/test_nativo.cpp` tiene una prueba con
  un recorte real (`test/emi_rafaga.h`) que fallaba sin el filtro.

- Errores de octava en voces graves: en voces de ~80 Hz el detector a veces dice el doble (160 Hz) en
  las sílabas fuertes, y la síntesis queda con el tono y la envolvente mal. `corregir_octavas` (en
  `src/world_wasm.cpp`) compara, en cada tramo sonoro, cuánto se parece la señal a sí misma desplazada un
  periodo y dos periodos: si la mayoría de los cuadros claros se parecen más a dos, baja el tramo una
  octava. Solo corrige el tono doble, no el contrario (el detector diciendo la mitad). La prueba usa un
  recorte real (`test/voz_grave_octava.h`).
- Aspereza / "susurro": WORLD decide cuadro a cuadro cuánto de la voz es ruido (aperiodicidad). Con
  su umbral por defecto (0,85) daba por ruido la mitad de los cuadros de voces brillantes o con algo
  de ruido de fondo, y al resintetizar sonaban como un susurro aunque el tono estuviera bien
  detectado. Ahora el umbral es 0 (se estima en todo cuadro con tono) en `src/world_wasm.cpp`; hay
  una prueba en `test/test_nativo.cpp` que lo cubre.

- Análisis del tono: ahora el valor por defecto es **preciso** (Harvest). El **rápido** (DIO) es unas
  15 veces más veloz pero con algunas voces (por ejemplo voces con muchas armónicas fuertes, o
  cortadas en ráfagas) se equivoca: no encuentra tono o lo detecta en una octava distinta, y al
  editar suena sin tono o desafinado. El método se elige **antes de abrir el audio**.

- Memoria: WORLD guarda varios números por cada 5 ms de audio. Audios largos o calidad alta
  pueden agotar la memoria de un teléfono. Empezá con audios cortos y calidad 22 kHz.
- Solo audio mono (se mezcla a mono al abrir).
- WORLD funciona mejor con voz sola; estirados muy grandes pueden sonar con artefactos.
- Todavía no hay edición de formantes en pantalla (el motor ya lo soporta).
