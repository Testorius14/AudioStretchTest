// Capa fina sobre WORLD para usar desde JavaScript (WebAssembly) o desde C++ nativo.
//
// Flujo:
//   1) w_analizar(...)        -> analiza el audio una sola vez (F0, espectro, aperiodicidad)
//   2) w_mapa_estirar(...)    -> arma un "mapa de tiempo": para cada cuadro de salida, de que
//                                cuadro (fraccionario) del original sale
//   3) w_render(...)          -> sintetiza audio siguiendo el mapa, con cambio opcional de
//                                tono (semitonos) y de formantes (razon) por cuadro
//
// El mapa de tiempo es la pieza clave: estirar un tramo es solo recorrer los cuadros
// del tramo mas despacio. Mas adelante el mismo mecanismo sirve para mover y recortar notas.

#include <algorithm>
#include <cmath>
#include <cstdlib>
#include <vector>

#include "world/cheaptrick.h"
#include "world/d4c.h"
#include "world/dio.h"
#include "world/harvest.h"
#include "world/stonemask.h"
#include "world/synthesis.h"

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#define API extern "C" EMSCRIPTEN_KEEPALIVE
#else
#define API extern "C"
#endif

namespace {

struct Estado {
  int fs = 0;
  double frame_period = 5.0;  // ms
  int frames = 0;
  int fft_size = 0;
  int bins = 0;
  std::vector<double> t, f0, sp, ap;  // sp y ap: frames * bins, contiguos
};

Estado E;

// Pasa-bajos Butterworth de 4.o orden aplicado hacia adelante y hacia atras (fase cero).
// Se usa SOLO para buscar el tono: Harvest y DIO reducen internamente la senal a ~8 kHz y lo que
// hay por encima de ~3.7 kHz se "pliega" sobre la banda donde buscan el tono. En audios con bordes
// duros o mucho brillo eso bastaba para que una ráfaga con tono clarisimo se diera por sin voz
// (la deteccion cambiaba de todo a nada con diferencias de -40 dB en 8-11 kHz).
void pasa_bajos_cero_fase(const double* x, int n, int fs, double fc, std::vector<double>* y) {
  y->assign(x, x + n);
  const double Q[2] = {0.54119610, 1.30656296};  // secciones de un Butterworth de 4.o orden
  const double w0 = 2.0 * M_PI * fc / fs, c = std::cos(w0), sn = std::sin(w0);
  for (int k = 0; k < 2; ++k) {
    const double alfa = sn / (2.0 * Q[k]), a0 = 1.0 + alfa;
    const double b0 = (1.0 - c) / 2.0 / a0, b1 = (1.0 - c) / a0, b2 = b0;
    const double a1 = -2.0 * c / a0, a2 = (1.0 - alfa) / a0;
    for (int pasada = 0; pasada < 2; ++pasada) {
      double x1 = 0, x2 = 0, y1 = 0, y2 = 0;
      for (int i = 0; i < n; ++i) {
        const int j = pasada == 0 ? i : n - 1 - i;
        const double xi = (*y)[j];
        const double yi = b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
        x2 = x1; x1 = xi; y2 = y1; y1 = yi;
        (*y)[j] = yi;
      }
    }
  }
}


// D4C solo mide la aperiodicidad a partir de ~3 kHz: fija el nodo de 0 Hz en -60 dB e interpola
// hacia ese valor, asi que por debajo de ~1.5 kHz todo cuadro con tono sale casi 100 % periodico
// (-40 dB). En voces susurradas o muy soplantes eso se oia como un zumbido tonal donde el original
// era un soplo. Aca se mide la periodicidad real de los graves (autocorrelacion normalizada, en el
// periodo del tono, sobre la senal filtrada por debajo de `fc`) y, solo cuando es menor que `r0`,
// se sube la aperiodicidad de los bins por debajo de `hz_max`. Con voz limpia (r >= r0) no cambia nada.
void corregir_aperiodicidad_graves(const double* x, int n, int fs, const double* t, const double* f0,
                                   int frames, double** ap, int bins, double r0, double fc,
                                   double hz_max) {
  std::vector<double> xl;
  pasa_bajos_cero_fase(x, n, fs, fc, &xl);
  std::vector<double> a(frames, 0.0);
  for (int i = 0; i < frames; ++i) {
    if (f0[i] <= 0) continue;
    const double T = fs / f0[i];
    const int w = std::max((int)(0.03 * fs), (int)(4 * T));
    const int s0 = (int)(t[i] * fs) - w / 2;
    double mejor = 0;
    for (int L = (int)(T * 0.97); L <= (int)(T * 1.03) + 1; ++L) {
      if (s0 < 0 || s0 + w + L >= n) continue;
      double ma = 0, mb = 0;
      for (int k = 0; k < w; ++k) { ma += xl[s0 + k]; mb += xl[s0 + k + L]; }
      ma /= w; mb /= w;
      double ab = 0, aa = 0, bb = 0;
      for (int k = 0; k < w; ++k) {
        const double u = xl[s0 + k] - ma, v = xl[s0 + k + L] - mb;
        ab += u * v; aa += u * u; bb += v * v;
      }
      if (aa > 1e-18 && bb > 1e-18) mejor = std::max(mejor, ab / std::sqrt(aa * bb));
    }
    a[i] = mejor < r0 ? std::sqrt(1.0 - mejor / r0) : 0.0;
  }
  std::vector<double> m(a);  // mediana de 5 cuadros para que no tiemble
  for (int i = 2; i < frames - 2; ++i) {
    double v[5] = {a[i - 2], a[i - 1], a[i], a[i + 1], a[i + 2]};
    std::sort(v, v + 5);
    m[i] = v[2];
  }
  for (int i = 0; i < frames; ++i) {
    if (m[i] <= 0) continue;
    for (int k = 0; k < bins; ++k) {
      if (k * (fs / 2.0) / (bins - 1) > hz_max) break;
      ap[i][k] = std::max(ap[i][k], m[i]);
    }
  }
}

std::vector<double*> filas(std::vector<double>& v, int n, int bins) {
  std::vector<double*> r(n);
  for (int i = 0; i < n; ++i) r[i] = v.data() + (size_t)i * bins;
  return r;
}


// Correlacion normalizada entre x[c, c+w) y x[c+lag, c+lag+w). Fuera de rango devuelve -2.
double correlacion_norm(const double* x, int n, long c, int lag, int w) {
  if (c < 0 || w < 8 || lag < 1 || c + lag + w > n) return -2.0;
  double ma = 0, mb = 0;
  for (int i = 0; i < w; ++i) { ma += x[c + i]; mb += x[c + lag + i]; }
  ma /= w; mb /= w;
  double ab = 0, aa = 0, bb = 0;
  for (int i = 0; i < w; ++i) {
    const double a = x[c + i] - ma, b = x[c + lag + i] - mb;
    ab += a * b; aa += a * a; bb += b * b;
  }
  return ab / std::sqrt(aa * bb + 1e-12);
}

// Corrige los errores de octava del detector de tono (el que dice 160 Hz cuando la voz canta a 80 Hz).
// Si el periodo verdadero es 2T, la senal se parece mas a si misma desplazada 2T que desplazada T.
// Se decide por tramo sonoro completo (por cuadro suelto saltaria entre 80 y 160 Hz): si la mayoria de
// los cuadros con senal clara se parecen mas a 2T que a T, se baja una octava el tono de ese tramo.
void corregir_octavas(const double* x, int n, int fs, const double* t, double* f0, int frames,
                      double f0_min) {
  std::vector<double> r1(frames, -2.0), r2(frames, -2.0);
  for (int i = 0; i < frames; ++i) {
    if (f0[i] <= 0) continue;
    const double T = fs / f0[i];
    const int w = (int)(2.5 * T);
    const long c = (long)(t[i] * fs) - w / 2;
    r1[i] = correlacion_norm(x, n, c, (int)std::lround(T), w);
    r2[i] = correlacion_norm(x, n, c, (int)std::lround(2 * T), w);
  }
  int i = 0;
  while (i < frames) {
    if (f0[i] <= 0) { ++i; continue; }
    int j = i;
    while (j < frames && f0[j] > 0) ++j;
    int informativos = 0, a_favor = 0;
    std::vector<double> votos;
    for (int k = i; k < j; ++k) {
      if (f0[k] / 2 < f0_min * 0.95 || r2[k] < -1.0 || r1[k] < -1.0) continue;
      if (std::max(r1[k], r2[k]) < 0.4) continue;
      ++informativos;
      if (r2[k] > r1[k] + 0.08 && r2[k] > 0.5) { ++a_favor; votos.push_back(f0[k]); }
    }
    if (informativos >= 3 && a_favor >= 0.6 * informativos) {
      std::sort(votos.begin(), votos.end());
      const double med = votos[votos.size() / 2];
      for (int k = i; k < j; ++k)
        if (f0[k] >= 0.75 * med && f0[k] <= 1.25 * med && f0[k] / 2 >= f0_min * 0.95) f0[k] *= 0.5;
    }
    i = j;
  }
}
}  // namespace

// Devuelve la cantidad de cuadros, o un numero negativo si algo falla.
API int w_analizar(const double* x, int n, int fs, double frame_period, double f0_min,
                   double f0_max, int usar_harvest) {
  if (!x || n <= 0 || fs <= 0 || frame_period <= 0) return -1;
  Estado nuevo;
  nuevo.fs = fs;
  nuevo.frame_period = frame_period;

  // Senal para buscar el tono: filtrada por debajo de ~4 kHz (o 3 veces el tono maximo, si es mayor).
  std::vector<double> filtrada;
  const double* xt = x;
  const double fc = std::max(4000.0, 3.0 * f0_max);
  if (fc < 0.45 * fs) {
    pasa_bajos_cero_fase(x, n, fs, fc, &filtrada);
    xt = filtrada.data();
  }

  if (usar_harvest) {
    HarvestOption opt;
    InitializeHarvestOption(&opt);
    opt.f0_floor = f0_min;
    opt.f0_ceil = f0_max;
    opt.frame_period = frame_period;
    nuevo.frames = GetSamplesForHarvest(fs, n, frame_period);
    nuevo.t.assign(nuevo.frames, 0.0);
    nuevo.f0.assign(nuevo.frames, 0.0);
    Harvest(xt, n, fs, &opt, nuevo.t.data(), nuevo.f0.data());
  } else {
    DioOption opt;
    InitializeDioOption(&opt);
    opt.f0_floor = f0_min;
    opt.f0_ceil = f0_max;
    opt.frame_period = frame_period;
    opt.speed = 2;
    nuevo.frames = GetSamplesForDIO(fs, n, frame_period);
    nuevo.t.assign(nuevo.frames, 0.0);
    std::vector<double> f0_crudo(nuevo.frames, 0.0);
    nuevo.f0.assign(nuevo.frames, 0.0);
    Dio(xt, n, fs, &opt, nuevo.t.data(), f0_crudo.data());
    StoneMask(xt, n, fs, nuevo.t.data(), f0_crudo.data(), nuevo.frames, nuevo.f0.data());
  }

  corregir_octavas(xt, n, fs, nuevo.t.data(), nuevo.f0.data(), nuevo.frames, f0_min);

  CheapTrickOption ct;
  InitializeCheapTrickOption(fs, &ct);
  ct.q1 = -0.15;
  ct.f0_floor = f0_min;
  ct.fft_size = GetFFTSizeForCheapTrick(fs, &ct);
  nuevo.fft_size = ct.fft_size;
  nuevo.bins = ct.fft_size / 2 + 1;

  nuevo.sp.assign((size_t)nuevo.frames * nuevo.bins, 0.0);
  nuevo.ap.assign((size_t)nuevo.frames * nuevo.bins, 0.0);
  auto sp_filas = filas(nuevo.sp, nuevo.frames, nuevo.bins);
  auto ap_filas = filas(nuevo.ap, nuevo.frames, nuevo.bins);

  CheapTrick(x, n, fs, nuevo.t.data(), nuevo.f0.data(), nuevo.frames, &ct, sp_filas.data());

  D4COption d4c;
  InitializeD4COption(&d4c);
  // Con el umbral por defecto de WORLD (0.85), D4C da por "pura aspereza" todo cuadro cuya medida de
  // sonoridad no lo supere, y la sintesis lo convierte en ruido: en voces brillantes o con algo de
  // ruido de fondo la mitad de los cuadros con tono sonaban como un susurro. Con 0 se estima la
  // aperiodicidad de cada cuadro que tiene tono (los cuadros sin tono ya salen como ruido igual).
  d4c.threshold = 0.0;
  D4C(x, n, fs, nuevo.t.data(), nuevo.f0.data(), nuevo.frames, nuevo.fft_size, &d4c,
      ap_filas.data());
  corregir_aperiodicidad_graves(x, n, fs, nuevo.t.data(), nuevo.f0.data(), nuevo.frames,
                                ap_filas.data(), nuevo.bins, 0.8, 2000.0, 3000.0);

  E = std::move(nuevo);
  return E.frames;
}

API int w_cuadros() { return E.frames; }
API int w_bins() { return E.bins; }
API int w_fft_size() { return E.fft_size; }
API double w_frame_period() { return E.frame_period; }
API int w_fs() { return E.fs; }
// Curva de F0 original (frames valores; 0 = sin voz). JS puede leerla para dibujarla.
API const double* w_f0_ptr() { return E.f0.data(); }

// Mapa de tiempo para estirar un tramo.
//   ini_s, fin_s    : tramo en segundos
//   factor          : 2 = el tramo dura el doble
//   conservar_resto : 1 = mantiene lo de antes y despues, 0 = solo el tramo estirado
//   mapa            : buffer de salida (puede ser null para solo contar)
//   capacidad       : cuantos valores caben en mapa
// Devuelve la cantidad de cuadros de salida (si mapa != null y no cabe, devuelve -1).
API int w_mapa_estirar(double ini_s, double fin_s, double factor, int conservar_resto,
                       double* mapa, int capacidad) {
  if (E.frames <= 1 || factor <= 0) return -1;
  const double ultimo = E.frames - 1;
  double a = std::max(0.0, std::min(ultimo, ini_s * 1000.0 / E.frame_period));
  double b = std::max(a, std::min(ultimo, fin_s * 1000.0 / E.frame_period));
  const double largo_tramo = (b - a) * factor;

  double total;
  if (conservar_resto)
    total = a + largo_tramo + (ultimo - b) + 1.0;
  else
    total = largo_tramo + 1.0;
  int out = std::max(2, (int)std::floor(total));
  if (!mapa) return out;
  if (out > capacidad) return -1;

  for (int j = 0; j < out; ++j) {
    double src;
    if (conservar_resto) {
      if (j < a)
        src = j;
      else if (j < a + largo_tramo)
        src = a + (j - a) / factor;
      else
        src = b + (j - a - largo_tramo);
    } else {
      src = a + j / factor;
    }
    mapa[j] = std::max(0.0, std::min(ultimo, src));
  }
  return out;
}

// Largo (en muestras) del audio que genera w_render para out_cuadros cuadros.
API int w_largo_salida(int out_cuadros) {
  return (int)((out_cuadros - 1) * E.frame_period / 1000.0 * E.fs) + 1;
}

// Sintetiza siguiendo el mapa.
//   mapa      : out_cuadros posiciones fraccionarias (en cuadros del original);
//               un valor negativo = silencio en ese cuadro
//   semitonos : null o out_cuadros valores (cambio de tono por cuadro)
//   formante  : null o out_cuadros razones (1 = sin cambio, >1 = formantes mas agudos)
//   y         : salida, y_length = w_largo_salida(out_cuadros)
// Devuelve 0 si salio bien.
API int w_render(const double* mapa, int out_cuadros, const double* semitonos,
                 const double* formante, double* y, int y_length) {
  if (E.frames <= 0 || !mapa || !y || out_cuadros < 2) return -1;
  if (y_length != w_largo_salida(out_cuadros)) return -2;
  const int bins = E.bins;
  const int N = E.frames;

  std::vector<double> f0(out_cuadros, 0.0);
  std::vector<double> sp((size_t)out_cuadros * bins), ap((size_t)out_cuadros * bins);
  std::vector<double> tmp(bins);

  for (int j = 0; j < out_cuadros; ++j) {
    // Un valor negativo en el mapa significa silencio (hueco dejado al mover o borrar).
    if (mapa[j] < 0.0) {
      f0[j] = 0.0;
      double* sil_sp = &sp[(size_t)j * bins];
      double* sil_ap = &ap[(size_t)j * bins];
      for (int k = 0; k < bins; ++k) {
        sil_sp[k] = 1e-16;
        sil_ap[k] = 1.0 - 1e-12;
      }
      continue;
    }
    double p = std::max(0.0, std::min((double)(N - 1), mapa[j]));
    int i0 = (int)std::floor(p);
    int i1 = std::min(i0 + 1, N - 1);
    double fr = p - i0;

    // F0: en escala logaritmica si los dos cuadros tienen voz; si no, el mas cercano
    double a = E.f0[i0], b = E.f0[i1];
    double f;
    if (a > 0 && b > 0)
      f = std::exp((1 - fr) * std::log(a) + fr * std::log(b));
    else
      f = (fr < 0.5) ? a : b;
    if (semitonos && f > 0) f *= std::pow(2.0, semitonos[j] / 12.0);
    f0[j] = f;

    const double* s0 = &E.sp[(size_t)i0 * bins];
    const double* s1 = &E.sp[(size_t)i1 * bins];
    const double* p0 = &E.ap[(size_t)i0 * bins];
    const double* p1 = &E.ap[(size_t)i1 * bins];
    double* so = &sp[(size_t)j * bins];
    double* po = &ap[(size_t)j * bins];

    for (int k = 0; k < bins; ++k) {
      double v0 = std::max(s0[k], 1e-16), v1 = std::max(s1[k], 1e-16);
      tmp[k] = (fr == 0.0) ? v0 : std::exp((1 - fr) * std::log(v0) + fr * std::log(v1));
      double q = (1 - fr) * p0[k] + fr * p1[k];
      po[k] = std::max(1e-12, std::min(1.0 - 1e-12, q));
    }

    double r = formante ? formante[j] : 1.0;
    if (r > 0 && std::fabs(r - 1.0) > 1e-6) {
      for (int k = 0; k < bins; ++k) {
        double pos = k / r;
        if (pos >= bins - 1) {
          so[k] = tmp[bins - 1];
        } else {
          int m = (int)pos;
          double g = pos - m;
          so[k] = (1 - g) * tmp[m] + g * tmp[m + 1];
        }
      }
    } else {
      for (int k = 0; k < bins; ++k) so[k] = tmp[k];
    }
  }

  auto sp_filas = filas(sp, out_cuadros, bins);
  auto ap_filas = filas(ap, out_cuadros, bins);
  Synthesis(f0.data(), out_cuadros, sp_filas.data(), ap_filas.data(), E.fft_size,
            E.frame_period, E.fs, y_length, y);
  return 0;
}

API void w_liberar() { E = Estado(); }
