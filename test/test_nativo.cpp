// Prueba nativa (sin navegador) de la capa world_wasm.cpp con una voz sintetica.
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <vector>

#include "emi_rafaga.h"
#include "voz_grave_octava.h"

extern "C" {
int w_analizar(const double*, int, int, double, double, double, int);
int w_cuadros();
double w_frame_period();
const double* w_f0_ptr();
int w_mapa_estirar(double, double, double, int, double*, int);
int w_largo_salida(int);
int w_render(const double*, int, const double*, const double*, double*, int);
}

static int fallos = 0;
#define CHECK(cond, ...)                \
  do {                                  \
    if (cond) {                         \
      printf("  OK    ");               \
    } else {                            \
      printf("  FALLO ");               \
      ++fallos;                         \
    }                                   \
    printf(__VA_ARGS__);                \
    printf("\n");                       \
  } while (0)

static std::vector<double> voz(int fs, double seg, double f0, double vib_hz = 3.0) {
  int n = (int)(fs * seg);
  std::vector<double> x(n);
  double fase = 0;
  for (int i = 0; i < n; ++i) {
    double t = (double)i / fs;
    double f = f0 + vib_hz * std::sin(2 * M_PI * 5.0 * t);  // vibrato suave (vib_hz = amplitud en Hz)
    fase += 2 * M_PI * f / fs;
    double s = 0;
    for (int h = 1; h <= 20 && h * f < fs / 2 - 500; ++h) s += std::sin(h * fase) / h;
    x[i] = 0.3 * s;
  }
  return x;
}

static double mediana_f0(double desde_s, double hasta_s) {
  int N = w_cuadros();
  double fp = w_frame_period();
  const double* f0 = w_f0_ptr();
  std::vector<double> v;
  for (int i = 0; i < N; ++i) {
    double t = i * fp / 1000.0;
    if (t >= desde_s && t <= hasta_s && f0[i] > 0) v.push_back(f0[i]);
  }
  if (v.empty()) return 0;
  std::sort(v.begin(), v.end());
  return v[v.size() / 2];
}

static bool finito(const std::vector<double>& y, double* pico, double* rms) {
  double s = 0, p = 0;
  for (double v : y) {
    if (!std::isfinite(v)) return false;
    p = std::max(p, std::fabs(v));
    s += v * v;
  }
  *pico = p;
  *rms = std::sqrt(s / y.size());
  return true;
}

int main() {
  const int fs = 22050;
  auto x = voz(fs, 3.0, 150.0);
  double pico, rms_in;
  finito(x, &pico, &rms_in);

  printf("Analisis (DIO)\n");
  int N = w_analizar(x.data(), (int)x.size(), fs, 5.0, 71.0, 800.0, 0);
  CHECK(N > 500, "cuadros = %d", N);
  double f0_orig = mediana_f0(0.2, 2.8);
  CHECK(std::fabs(f0_orig - 150) < 5, "F0 original ~150 Hz (medido %.1f)", f0_orig);

  printf("Estirar 1.0-2.0 s por 3, conservando el resto\n");
  double ini = 1.0, fin = 2.0, factor = 3.0;
  int out = w_mapa_estirar(ini, fin, factor, 1, nullptr, 0);
  std::vector<double> mapa(out);
  int out2 = w_mapa_estirar(ini, fin, factor, 1, mapa.data(), out);
  CHECK(out2 == out, "mapa = %d cuadros", out);
  bool monotono = true;
  for (int j = 1; j < out; ++j) monotono &= (mapa[j] >= mapa[j - 1]);
  CHECK(monotono, "mapa creciente");
  CHECK(std::fabs(mapa[out - 1] - (N - 1)) < 1.0, "el mapa termina en el ultimo cuadro (%.1f de %d)",
        mapa[out - 1], N - 1);
  int L = w_largo_salida(out);
  std::vector<double> y(L, 0.0);
  int r = w_render(mapa.data(), out, nullptr, nullptr, y.data(), L);
  double pico_y, rms_y;
  CHECK(r == 0, "render devolvio %d", r);
  CHECK(finito(y, &pico_y, &rms_y), "sin NaN ni infinitos");
  CHECK(std::fabs(L / (double)fs - 5.0) < 0.05, "duracion %.2f s (esperado ~5.0)", L / (double)fs);
  CHECK(pico_y < 2.0 && rms_y > 0.3 * rms_in && rms_y < 3.0 * rms_in,
        "nivel razonable (rms %.3f vs %.3f original, pico %.2f)", rms_y, rms_in, pico_y);

  // Re-analizar la salida: el tono del tramo estirado debe seguir en ~150 Hz
  w_analizar(y.data(), L, fs, 5.0, 71.0, 800.0, 0);
  double f0_estirado = mediana_f0(1.3, 3.7);
  CHECK(std::fabs(f0_estirado - 150) < 6, "tono del tramo estirado ~150 Hz (medido %.1f)", f0_estirado);
  double f0_antes = mediana_f0(0.2, 0.9);
  CHECK(std::fabs(f0_antes - 150) < 6, "tono antes del tramo ~150 Hz (medido %.1f)", f0_antes);

  printf("Solo el tramo (descartar el resto)\n");
  w_analizar(x.data(), (int)x.size(), fs, 5.0, 71.0, 800.0, 0);
  int o3 = w_mapa_estirar(ini, fin, factor, 0, nullptr, 0);
  std::vector<double> m3(o3);
  w_mapa_estirar(ini, fin, factor, 0, m3.data(), o3);
  int L3 = w_largo_salida(o3);
  std::vector<double> y3(L3, 0.0);
  r = w_render(m3.data(), o3, nullptr, nullptr, y3.data(), L3);
  CHECK(r == 0 && finito(y3, &pico_y, &rms_y), "render ok");
  CHECK(std::fabs(L3 / (double)fs - 3.0) < 0.05, "duracion %.2f s (esperado ~3.0)", L3 / (double)fs);

  printf("Cambio de tono +12 semitonos y formantes x1.2\n");
  std::vector<double> st(out, 12.0), fo(out, 1.2);
  w_analizar(x.data(), (int)x.size(), fs, 5.0, 71.0, 800.0, 0);
  std::vector<double> y4(L, 0.0);
  r = w_render(mapa.data(), out, st.data(), fo.data(), y4.data(), L);
  CHECK(r == 0 && finito(y4, &pico_y, &rms_y), "render ok");
  w_analizar(y4.data(), L, fs, 5.0, 71.0, 1200.0, 0);
  double f0_sube = mediana_f0(0.2, 0.9);
  CHECK(std::fabs(f0_sube - 300) < 12, "tono subido ~300 Hz (medido %.1f)", f0_sube);

  printf("Con Harvest\n");
  N = w_analizar(x.data(), (int)x.size(), fs, 5.0, 71.0, 800.0, 1);
  CHECK(N > 500, "cuadros = %d", N);
  CHECK(std::fabs(mediana_f0(0.2, 2.8) - 150) < 5, "F0 ~150 Hz (medido %.1f)", mediana_f0(0.2, 2.8));

  printf("Silencio y saltos en el mapa (cortar, mover, borrar)\n");
  w_analizar(x.data(), (int)x.size(), fs, 5.0, 71.0, 800.0, 0);
  {
    const int T = 600;  // 3 s
    std::vector<double> ms(T);
    for (int j = 0; j < T; ++j) ms[j] = (j >= 200 && j < 400) ? -1.0 : j;  // hueco de 1 a 2 s
    int Ls = w_largo_salida(T);
    std::vector<double> ys(Ls, 0.0);
    int rs = w_render(ms.data(), T, nullptr, nullptr, ys.data(), Ls);
    auto rms_en = [&](double d, double h) {
      size_t i0 = (size_t)(d * fs), i1 = std::min((size_t)(h * fs), ys.size());
      double s = 0;
      for (size_t i = i0; i < i1; ++i) s += ys[i] * ys[i];
      return std::sqrt(s / (i1 - i0));
    };
    double r_voz1 = rms_en(0.3, 0.9), r_hueco = rms_en(1.1, 1.9), r_voz2 = rms_en(2.1, 2.8);
    CHECK(rs == 0 && finito(ys, &pico_y, &rms_y), "render con silencio ok");
    CHECK(r_hueco < 1e-3, "el hueco queda en silencio (rms %.6f)", r_hueco);
    CHECK(r_voz1 > 0.2 * rms_in && r_voz2 > 0.2 * rms_in, "la voz antes y despues se conserva (rms %.3f y %.3f)", r_voz1, r_voz2);

    // salto: se saltea la parte de 1 a 2 s (borrar cerrando el hueco)
    std::vector<double> mj(400);
    for (int j = 0; j < 400; ++j) mj[j] = (j < 200) ? j : j + 200;
    int Lj = w_largo_salida(400);
    std::vector<double> yj(Lj, 0.0);
    rs = w_render(mj.data(), 400, nullptr, nullptr, yj.data(), Lj);
    CHECK(rs == 0 && finito(yj, &pico_y, &rms_y), "render con salto ok");
    CHECK(std::fabs(Lj / (double)fs - 2.0) < 0.05, "duracion %.2f s (esperado ~2.0)", Lj / (double)fs);
    CHECK(pico_y < 2.0 && rms_y > 0.3 * rms_in, "nivel razonable tras el salto (rms %.3f)", rms_y);
  }

  printf("Vibrato: semitonos que cambian cuadro a cuadro (+-1 semitono a 5.5 Hz)\n");
  {
    auto fija = voz(fs, 3.0, 150.0, 0.0);  // voz sin vibrato propio
    w_analizar(fija.data(), (int)fija.size(), fs, 5.0, 71.0, 800.0, 0);
    const int T = w_cuadros();
    std::vector<double> mv(T), st(T);
    for (int j = 0; j < T; ++j) {
      mv[j] = j;
      st[j] = 1.0 * std::sin(2 * M_PI * 5.5 * j * 0.005);
    }
    int Lv = w_largo_salida(T);
    std::vector<double> yv(Lv, 0.0);
    int rv = w_render(mv.data(), T, st.data(), nullptr, yv.data(), Lv);
    CHECK(rv == 0 && finito(yv, &pico_y, &rms_y), "render con vibrato ok");
    w_analizar(yv.data(), Lv, fs, 5.0, 71.0, 1200.0, 0);
    const double* f0v = w_f0_ptr();
    double mn = 1e9, mx = 0;
    int N2 = w_cuadros();
    for (int j = 0; j < N2; ++j) {
      double t = j * 0.005;
      if (t < 0.5 || t > 2.5 || f0v[j] <= 0) continue;
      mn = std::min(mn, f0v[j]);
      mx = std::max(mx, f0v[j]);
    }
    double esperado_mn = 150.0 * std::pow(2.0, -1.0 / 12), esperado_mx = 150.0 * std::pow(2.0, 1.0 / 12);
    CHECK(std::fabs(mn - esperado_mn) < 4.0, "el tono baja hasta %.1f Hz (esperado %.1f)", mn, esperado_mn);
    CHECK(std::fabs(mx - esperado_mx) < 4.0, "el tono sube hasta %.1f Hz (esperado %.1f)", mx, esperado_mx);
  }

  printf("Nota aguda real entre silencios (deteccion de tono frágil)\n");
  {
    // Recorte de un audio real. Sin filtrar la senal antes de buscar el tono, Harvest daba 0 de 50
    // cuadros con voz en esta nota de ~580 Hz, y la ráfaga se sintetizaba como ruido.
    std::vector<double> r(EMI_RAFAGA_N);
    for (int i = 0; i < EMI_RAFAGA_N; ++i) r[i] = EMI_RAFAGA[i] / 32768.0;
    int Nr = w_analizar(r.data(), EMI_RAFAGA_N, EMI_RAFAGA_FS, 5.0, 71.0, 800.0, 1);
    const double* f0r = w_f0_ptr();
    std::vector<double> v;
    for (int i = 0; i < Nr; ++i)
      if (f0r[i] > 0) v.push_back(f0r[i]);
    std::sort(v.begin(), v.end());
    CHECK((int)v.size() >= (int)(0.7 * Nr), "cuadros con tono: %d de %d (se pedian al menos %d)", (int)v.size(), Nr,
          (int)(0.7 * Nr));
    double med = v.empty() ? 0 : v[v.size() / 2];
    CHECK(std::fabs(1200 * std::log2(std::max(med, 1.0) / 580.0)) < 30, "el tono es ~580 Hz (medido %.1f)", med);
  }

  printf("Voz con ruido de fondo: no debe volverse un susurro\n");
  {
    // Voz de 150 Hz con ruido a -3 dB (SNR). Con el umbral por defecto de D4C (0.85) todos los
    // cuadros se marcaban como ruido y la voz resintetizada perdia unos 17 dB de claridad armonica.
    auto limpia = voz(fs, 2.0, 150.0, 0.0);
    unsigned st = 12345;
    double rl = 0;
    for (double v : limpia) rl += v * v;
    rl = std::sqrt(rl / limpia.size());
    std::vector<double> ruidosa(limpia.size());
    for (size_t i = 0; i < ruidosa.size(); ++i) {
      double u = 0;
      for (int k = 0; k < 12; ++k) { st = st * 1664525u + 1013904223u; u += (st >> 8) / 16777216.0; }
      ruidosa[i] = limpia[i] + (u - 6.0) * rl * 1.41;  // ~ -3 dB de SNR
    }
    w_analizar(ruidosa.data(), (int)ruidosa.size(), fs, 5.0, 71.0, 800.0, 1);
    int T = w_cuadros();
    std::vector<double> mr(T);
    for (int j = 0; j < T; ++j) mr[j] = j;
    int Lr = w_largo_salida(T);
    std::vector<double> yr(Lr, 0.0);
    int rr = w_render(mr.data(), T, nullptr, nullptr, yr.data(), Lr);
    auto claridad = [&](const std::vector<double>& s) {
      // dB entre los picos de las armonicas (k*150 Hz) y lo que hay entre ellas, con una DFT directa
      const int a = fs / 2, N = fs;  // 1 s a partir de la mitad
      auto pot = [&](double f) {
        double re = 0, im = 0;
        for (int i = 0; i < N; ++i) {
          double w = 0.5 - 0.5 * std::cos(2 * M_PI * i / N), ph = 2 * M_PI * f * i / fs;
          re += s[a + i] * w * std::cos(ph);
          im -= s[a + i] * w * std::sin(ph);
        }
        return re * re + im * im;
      };
      double h = 0, e = 0;
      int nh = 0;
      for (int k = 1; k <= 10; ++k, ++nh) { h += pot(150.0 * k); e += pot(150.0 * (k + 0.5)); }
      return 10 * std::log10(h / e);
    };
    double c_in = claridad(ruidosa), c_out = claridad(yr);
    CHECK(rr == 0 && finito(yr, &pico_y, &rms_y), "render ok");
    CHECK(c_out > c_in - 6.0, "la voz sigue con sus armonicas (claridad %.1f dB, el original %.1f dB)", c_out, c_in);
    CHECK(std::fabs(rms_y - rl * 1.8) < rl * 1.8, "nivel razonable (rms %.3f)", rms_y);
  }

  printf("Voz muy soplada: no debe sonar mas tonal que el original\n");
  {
    // Voz de 150 Hz casi tapada por ruido (SNR -6 dB), como un susurro con algo de voz. D4C da por
    // casi 100 % periodico todo lo que esta por debajo de ~1.5 kHz, y la resintesis sonaba como un
    // zumbido tonal. Se compara la periodicidad (autocorrelacion en el periodo del tono) de la
    // entrada y de la salida.
    auto limpia = voz(fs, 2.0, 150.0, 0.0);
    unsigned st = 777;
    double rl = 0;
    for (double v : limpia) rl += v * v;
    rl = std::sqrt(rl / limpia.size());
    std::vector<double> soplada(limpia.size());
    for (size_t i = 0; i < soplada.size(); ++i) {
      double u = 0;
      for (int k = 0; k < 12; ++k) { st = st * 1664525u + 1013904223u; u += (st >> 8) / 16777216.0; }
      soplada[i] = 0.5 * limpia[i] + (u - 6.0) * rl * 1.2;
    }
    w_analizar(soplada.data(), (int)soplada.size(), fs, 5.0, 71.0, 800.0, 1);
    int T = w_cuadros();
    std::vector<double> ms(T);
    for (int j = 0; j < T; ++j) ms[j] = j;
    int Ls = w_largo_salida(T);
    std::vector<double> ysop(Ls, 0.0);
    int rs = w_render(ms.data(), T, nullptr, nullptr, ysop.data(), Ls);
    auto periodicidad = [&](const std::vector<double>& s) {
      const int w = (int)(0.03 * fs), lo = fs / 400, hi = fs / 70, paso = (int)(0.01 * fs);
      double suma = 0;
      int cuenta = 0;
      for (int i = fs / 4; i + w + hi < (int)s.size() - fs / 4; i += paso) {
        double e0 = 0, m0 = 0;
        for (int k = 0; k < w; ++k) m0 += s[i + k];
        m0 /= w;
        for (int k = 0; k < w; ++k) e0 += (s[i + k] - m0) * (s[i + k] - m0);
        double mejor = 0;
        for (int L = lo; L < hi; ++L) {
          double m1 = 0;
          for (int k = 0; k < w; ++k) m1 += s[i + L + k];
          m1 /= w;
          double ab = 0, bb = 0;
          for (int k = 0; k < w; ++k) {
            double a = s[i + k] - m0, b = s[i + L + k] - m1;
            ab += a * b;
            bb += b * b;
          }
          if (e0 > 0 && bb > 0) mejor = std::max(mejor, ab / std::sqrt(e0 * bb));
        }
        suma += mejor;
        ++cuenta;
      }
      return suma / cuenta;
    };
    double p_in = periodicidad(soplada), p_out = periodicidad(ysop);
    CHECK(rs == 0 && finito(ysop, &pico_y, &rms_y), "render ok");
    CHECK(p_out < p_in + 0.12, "la salida no es mucho mas tonal que la entrada (periodicidad %.2f frente a %.2f)", p_out, p_in);
  }

  printf("Error de octava: voz grave que se detectaba al doble\n");
  {
    auto mediana_f0 = [&](double t0, double t1) {
      std::vector<double> v;
      const double* f0 = w_f0_ptr();
      double fp = w_frame_period() / 1000.0;
      for (int j = 0; j < w_cuadros(); ++j)
        if (j * fp >= t0 && j * fp <= t1 && f0[j] > 0) v.push_back(f0[j]);
      if (v.size() < 5) return 0.0;
      std::sort(v.begin(), v.end());
      return v[v.size() / 2];
    };
    std::vector<double> g(VOZ_GRAVE_N);
    for (int i = 0; i < VOZ_GRAVE_N; ++i) g[i] = VOZ_GRAVE[i] / 32768.0;
    w_analizar(g.data(), VOZ_GRAVE_N, VOZ_GRAVE_FS, 5.0, 71.0, 800.0, 1);
    double m = mediana_f0(0.17, 0.27);
    CHECK(m > 70 && m < 95, "la silaba grave sale cerca de 80 Hz y no de 160 (mediana %.0f Hz)", m);
    // Una voz que de verdad esta a 160 Hz no debe bajarse una octava.
    for (double hz : {160.0, 200.0, 300.0}) {
      auto v = voz(fs, 1.5, hz, 0.0);
      w_analizar(v.data(), (int)v.size(), fs, 5.0, 71.0, 800.0, 1);
      double mv = mediana_f0(0.3, 1.2);
      CHECK(std::fabs(mv - hz) < 0.05 * hz, "voz de %.0f Hz sigue en %.0f Hz (mediana %.0f)", hz, hz, mv);
    }
  }

  printf(fallos ? "\n%d FALLOS\n" : "\nTodo bien\n", fallos);
  return fallos ? 1 : 0;
}
