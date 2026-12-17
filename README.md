# SINGULARITY — Relativistic Black Hole Studio

Sıfır harici 3D kütüphane bağımlılığıyla (**TypeScript + WebGL2 / GLSL 300 es + WebGPU / WGSL**) geliştirilmiş, gerçek zamanlı göreli kara delik simülasyonu, ses-görsel stüdyosu ve 60 FPS offline video dışa aktarma aracı.

**Canlı Demo:** [https://shiin-0.github.io/SINGULARITY/](https://shiin-0.github.io/SINGULARITY/)

## Özellikler
- **Astrofizik & GLSL Gerçekçiliği:** Kerr spin çerçeve sürüklenmesi, Bardeen–Press–Teukolsky ISCO yarıçapı, Göreli Doppler Kayması (*Relativistic Beaming*), Planck *Blackbody* Kelvin disk sıcaklığı, kutupsal plazma jetleri ve Einstein halkası yıldız merceklenmesi.
- **Temporal Anti-Aliasing (TAA) & HDR Bloom:** Halton (2,3) alt-piksel titreşim, `RGBA16F` ping-pong FBO'larda 3×3 YCoCg *neighborhood clamping*, ayrılabilir Gauss Bloom ve ACES Filmic ton eşleme.
- **Ses-Görsel Senkronizasyon (Web Audio API):** Prosedürel uzay ambiyans sentezleyicisi, sürükle-bırak harici MP3/WAV/OGG desteği ve `AnalyserNode` 3-bant FFT (bas, orta, tiz) tepkimesi.
- **Canlı Fizik HUD & Offline 60 FPS Video Çıktısı:** *Gargantua*, *M87\**, *Sagittarius A\**, *Kuazar 3C 273* önayarları; `16:9` ve `9:16` (Reels/Shorts) çerçeve oranları; WebCodecs (`VideoEncoder`) ile sıfır kare düşmeli sabit 60 FPS MP4/WebM dışa aktarma.
- **Mobil & WebGPU:** Dokunmatik yörünge + *pinch-to-zoom* desteği ve seçilebilir **WebGPU Compute Shader (`WGSL`)** motoru.

## Geliştirme

```bash
npm install
npm run dev
```

## Test ve Derleme

```bash
npm run typecheck
npm test
npm run build
```
