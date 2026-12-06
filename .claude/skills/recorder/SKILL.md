---
name: recorder
description: Seslendirme kayıt ekranını (scripts/voice/recorder.html) yerel sunucuda Chrome'da açar. /run ya da "recorder'ı aç", "kayıt ekranını başlat" denince kullan.
---

# Kayıt ekranını aç

1. Sunucuyu arka planda başlat (tek komut, `run_in_background: true`):
   `node /Users/muhammedenesdurmus/Desktop/NS/NSArticles/scripts/voice/serve.mjs tr`
   İngilizce için son argüman `en`. Betik Chrome'u kendisi açar; adres `http://localhost:8765/scripts/voice/recorder.html?lang=tr`.
2. Kullanıcıya şunu söyle: mikrofon izni ver, "Kayıt klasörünü seç" ile `NSArticles/.tmp/voice/raw/` seç, Boşluk ile kaydet.
3. Kullanıcı "kaydettim" deyince sunucu sürecini durdur, sonra `scripts/voice/README.md` bölüm 2'deki işleme komutunu çalıştır.

Sunucu yalnız 127.0.0.1'i dinler, dosya yazmaz. Kullanıcı kendisi açmak isterse: `node scripts/voice/serve.mjs` (ya da `en`).
