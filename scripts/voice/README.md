# Ses kaydı akışı (4:3 videosu)

Kullanıcı satırları kendi okur, kayıt ekranı satır satır kaydeder, `process.py` temizler ve kelime zamanlarını çıkarır. Tüm yollar proje kökünden (`/Users/muhammedenesdurmus/Desktop/NS/NSArticles`) başlar.

## Kurulum (bir kez, yaklaşık 450 MB venv + 460 MB model)

Python 3.14 için `av` ve `onnxruntime` paketlerinin Intel Mac tekerleği yok, bu yüzden 3.13 kullanılır.

```
/usr/local/bin/python3.13 -m venv /Users/muhammedenesdurmus/Desktop/NS/NSArticles/.tmp/voice-venv
/Users/muhammedenesdurmus/Desktop/NS/NSArticles/.tmp/voice-venv/bin/pip install --only-binary=:all: imageio-ffmpeg faster-whisper
```

`imageio-ffmpeg` kendi ffmpeg ikilisini getirir (makinede ffmpeg yok). Whisper `small` modeli ilk çalıştırmada `.tmp/voice/models/` altına iner. Her şey `.tmp/` içinde kalır.

## 1. Kayıt

1. Chrome'da `scripts/voice/recorder.html` dosyasını aç (`?lang=en` ile İngilizce başlar; üstteki seçimle de değişir). Gerekirse `python3 -m http.server` ile `http://localhost:8000/scripts/voice/recorder.html`.
2. Kayıtlar tarayıcıda (IndexedDB, anahtar `{lang}/{id}`) tutulur; sayfa yenilense de kaybolmaz, yeniden alınan satır eskisinin üstüne yazılır. Hiçbir kayıt kendiliğinden inmez. Bitince "Kayıtları indir (N/27)" ile o dilin kayıtlarını tek `voice-{lang}.zip` olarak indir (içinde `{lang}/{id}.webm`; eksik satır varsa ekran kaç tane eksik olduğunu söyler). Satırdaki "indir" bağlantısı tek kaydı indirir, "Kayıtları temizle" (onaylı) seçili dilin kayıtlarını siler. İsteğe bağlı: "Klasöre de yaz" ile bir klasör seçersen kayıtlar ayrıca `{klasör}/{lang}/{id}.webm` olarak da yazılır.
3. Kısayollar: **Boşluk** başlat/durdur, **R** sil ve yeniden al, **P** dinle, **Enter** / **→** sonraki, **←** önceki.
4. İlk açılışta ipuçları kutusu çıkar (sessiz oda, mikrofona bir karış, seviye testi). Tepe seviyesi yaklaşık -12 ile -6 dBFS olsun; çubuk kırmızıya varırsa ekran "kırpılıyor" uyarısı verir.

## 2. İşleme

```
/Users/muhammedenesdurmus/Desktop/NS/NSArticles/.tmp/voice-venv/bin/python /Users/muhammedenesdurmus/Desktop/NS/NSArticles/scripts/voice/process.py --lang tr
```

Kayıt ekranından indirdiğin zip varsa komut önce onu `.tmp/voice/raw/{lang}/` altına açar: `~/Downloads/voice-{lang}.zip` varsa kendiliğinden bulur, başka yerdeyse `--zip /yol/voice-tr.zip` ver.

Her ham kayıt için: highpass 80 Hz, gürültü azaltma (`afftdn`), baş/sondaki sessizliği kırpıp 120 ms pay, iki geçişli loudnorm (-16 LUFS, mono), AAC m4a. Sonra Whisper (`small`) kelime zamanlarını çıkarır ve senaryo kelimeleriyle hizalar; altyazı senaryo metnini gösterir.

Çıktılar:
- `assets/video/4-3/{lang}/{id}.m4a`
- `assets/video/4-3/audio.{lang}.js`: `narration.{lang}.js`'den sonra yüklenir, eşleşen `id`'lere `audio` ve `words` yamar.

Seçenekler: `--only s05-l1,s05-l2` (yalnız bu satırlar; yama dosyasındaki diğerleri korunur), `--force` (önbelleği yok say), `--out <klasör>` (canlı `assets/` yerine başka yere yaz, test için), `--raw <klasör>`. Değişmeyen kayıtlar önbellekten geçer (`.tmp/voice/cache/`), ikinci çalıştırma hızlıdır.

Rapor: eksik satırlar, 15 sn üstü satırlar, süresi tahminden çok sapan satırlar, Whisper metni senaryodan çok ayrılan (yanlış okuma şüphesi) satırlar.

## 3. Sayfaya bağlama

Video HTML'inde `narration.{lang}.js` satırından hemen sonra, `video-player.js`'den önce ekle:

```html
<script src="../assets/video/4-3/narration.tr.js"></script>
<script src="../assets/video/4-3/audio.tr.js"></script>
<script src="../assets/js/video-player.js"></script>
```

İngilizce sayfada `en` ile aynı. Ses olmayan satırlar eskisi gibi tahmini süreyle akar, bu yüzden kısmi kayıtla da yayınlanabilir.
