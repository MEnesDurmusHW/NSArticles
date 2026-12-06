#!/usr/bin/env python3
"""Ham sesi temizler, kelime zamanlarını çıkarır, audio.{lang}.js üretir.

Kullanım (venv Python'u ile):
  .tmp/voice-venv/bin/python scripts/voice/process.py --lang tr

Girdi : .tmp/voice/raw/{lang}/{id}.(webm|aiff|wav|m4a|mp3|ogg|...)
Çıktı : assets/video/{video}/{lang}/{id}.m4a  ve  assets/video/{video}/audio.{lang}.js
Test için --out ile başka bir klasöre yönlendirilir (canlı assets'e dokunmaz).
"""
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
TMP = os.path.join(ROOT, '.tmp')
# Model ve önbellekler proje içi .tmp altında kalır (import'lardan ÖNCE ayarlanmalı).
os.environ.setdefault('HF_HOME', os.path.join(TMP, 'voice', 'hf'))
os.environ.setdefault('XDG_CACHE_HOME', os.path.join(TMP, 'voice', 'cache-xdg'))
os.environ.setdefault('TORCH_HOME', os.path.join(TMP, 'voice', 'torch'))
os.environ.setdefault('HF_HUB_DISABLE_TELEMETRY', '1')

import argparse
import difflib
import glob
import json
import re
import subprocess

import imageio_ffmpeg

FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
RAW_EXT = ('webm', 'ogg', 'opus', 'wav', 'aiff', 'aif', 'm4a', 'mp3', 'mp4', 'flac', 'caf')
PAD_MS = 120
TARGET_LUFS = -16


# ---------------------------------------------------------------- senaryo
def load_narration(path):
    """narration.{lang}.js içinden satırları okur: id, scene, text, ms."""
    src = open(path, encoding='utf-8').read()
    q = r'"((?:[^"\\]|\\.)*)"|\'((?:[^\'\\]|\\.)*)\''
    pat = re.compile(
        r'\{\s*id:\s*(?:%s)\s*,\s*scene:\s*(\d+)\s*,\s*text:\s*(?:%s)\s*,\s*ms:\s*(\d+)' % (q, q))
    lines = []
    for m in pat.finditer(src):
        g = m.groups()
        lid = g[0] if g[0] is not None else g[1]
        text = g[3] if g[3] is not None else g[4]
        text = json.loads('"' + text.replace('\\\'', "'") + '"') if '\\' in text else text
        lines.append({'id': lid, 'scene': int(g[2]), 'text': text, 'ms': int(g[5])})
    if not lines:
        sys.exit('Senaryo satırı okunamadı: ' + path)
    return lines


# ---------------------------------------------------------------- ffmpeg
def run(cmd):
    return subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)


def clean_audio(raw, out_m4a, work_dir, lid):
    """Temizlik + iki geçişli loudnorm. Başarılıysa None, değilse hata metni."""
    os.makedirs(work_dir, exist_ok=True)
    os.makedirs(os.path.dirname(out_m4a), exist_ok=True)
    wav = os.path.join(work_dir, lid + '.clean.wav')
    trim = ('silenceremove=start_periods=1:start_duration=0.04:'
            'start_threshold=-48dB:start_silence=%.3f' % (PAD_MS / 1000))
    chain = ','.join(['highpass=f=80', 'afftdn=nr=10:nf=-40:tn=1',
                      trim, 'areverse', trim, 'areverse'])
    r = run([FFMPEG, '-y', '-v', 'error', '-i', raw, '-af', chain,
             '-ac', '1', '-ar', '44100', wav])
    if r.returncode != 0 or not os.path.exists(wav):
        return 'ffmpeg temizlik hatası: ' + r.stderr.strip()[-300:]
    ln = 'loudnorm=I=%d:TP=-1.5:LRA=11' % TARGET_LUFS
    r = run([FFMPEG, '-y', '-hide_banner', '-nostats', '-i', wav,
             '-af', ln + ':print_format=json', '-f', 'null', '-'])
    m = re.findall(r'\{[^{}]*"input_i"[^{}]*\}', r.stderr, re.S)
    if not m:
        return 'loudnorm ölçümü okunamadı (kayıt boş olabilir)'
    st = json.loads(m[-1])
    try:
        if float(st['input_i']) < -60:
            return 'kayıt neredeyse sessiz'
    except ValueError:
        return 'kayıt sessiz (loudnorm -inf)'
    ln2 = (ln + ':measured_I=%s:measured_TP=%s:measured_LRA=%s:measured_thresh=%s:'
           'offset=%s:linear=true') % (st['input_i'], st['input_tp'], st['input_lra'],
                                       st['input_thresh'], st['target_offset'])
    r = run([FFMPEG, '-y', '-v', 'error', '-i', wav, '-af', ln2,
             '-ac', '1', '-ar', '44100', '-c:a', 'aac', '-b:a', '96k',
             '-movflags', '+faststart', out_m4a])
    if r.returncode != 0 or not os.path.exists(out_m4a):
        return 'ffmpeg loudnorm/aac hatası: ' + r.stderr.strip()[-300:]
    os.remove(wav)
    return None


def load_pcm(path):
    """16 kHz mono float32 dizi (faster-whisper'ın kendi av çözücüsü yerine ffmpeg)."""
    import numpy as np
    r = subprocess.run([FFMPEG, '-v', 'error', '-i', path, '-f', 'f32le', '-ac', '1', '-ar', '16000', '-'],
                       stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    return np.frombuffer(r.stdout, dtype=np.float32)


# ---------------------------------------------------------------- hizalama
TR_FOLD = str.maketrans({'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u',
                         'â': 'a', 'î': 'i', 'û': 'u', 'é': 'e', 'ñ': 'n'})


def norm(w):
    w = w.replace('İ', 'i').replace('I', 'ı').lower().translate(TR_FOLD)
    return re.sub(r'[^0-9a-z]', '', w)


def key(w):
    """Rakam içeren sözcük için yalnız rakamlar, değilse harfler."""
    n = norm(w)
    d = re.sub(r'[^0-9]', '', n)
    return ('#' + d) if d else n


def sim(a, b):
    ka, kb = key(a), key(b)
    if not ka or not kb:
        return 0.0
    if ka[0] == '#' or kb[0] == '#':
        return 1.0 if ka == kb else 0.0
    return difflib.SequenceMatcher(None, ka, kb).ratio()


def align(script, heard):
    """Needleman-Wunsch. script[i] -> heard[j] ya da None."""
    n, m = len(script), len(heard)
    GAP = -1.0
    S = [[0.0] * (m + 1) for _ in range(n + 1)]
    for i in range(1, n + 1):
        S[i][0] = i * GAP
    for j in range(1, m + 1):
        S[0][j] = j * GAP
    pair = [[0.0] * m for _ in range(n)]
    for i in range(n):
        for j in range(m):
            s = sim(script[i], heard[j])
            pair[i][j] = s * 3 if s >= 0.5 else -2.0
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            S[i][j] = max(S[i - 1][j - 1] + pair[i - 1][j - 1], S[i - 1][j] + GAP, S[i][j - 1] + GAP)
    res = [None] * n
    i, j = n, m
    while i > 0 and j > 0:
        if S[i][j] == S[i - 1][j - 1] + pair[i - 1][j - 1]:
            if pair[i - 1][j - 1] > 0:
                res[i - 1] = j - 1
            i, j = i - 1, j - 1
        elif S[i][j] == S[i - 1][j] + GAP:
            i -= 1
        else:
            j -= 1
    return res


def script_words(script_text, heard, lo, hi):
    """Senaryo kelimeleri için {w,t0,t1} (ms, satır sesinin başına göre)."""
    words = script_text.split(' ')
    n = len(words)
    t0 = [None] * n
    t1 = [None] * n
    if heard:
        a = align(words, [h['w'] for h in heard])
        for i, j in enumerate(a):
            if j is not None:
                t0[i], t1[i] = heard[j]['t0'], heard[j]['t1']
    matched = sum(1 for x in t0 if x is not None)
    i = 0
    while i < n:                       # eşleşmeyen aralıkları ağırlıkla doldur
        if t0[i] is not None:
            i += 1
            continue
        k = i
        while k < n and t0[k] is None:
            k += 1
        left = t1[i - 1] if i > 0 else lo
        right = t0[k] if k < n else hi
        if right <= left:
            right = left + 60 * (k - i)
        wts = [len(norm(words[x])) + 1 for x in range(i, k)]
        tot = float(sum(wts))
        cur = left
        for x, wt in zip(range(i, k), wts):
            nxt = cur + (right - left) * wt / tot
            t0[x], t1[x] = int(round(cur)), int(round(nxt))
            cur = nxt
        i = k
    out = []
    prev = 0
    for i in range(n):                 # tekdüze, negatif yok
        a0 = max(int(t0[i]), prev)
        a1 = max(int(t1[i]), a0)
        out.append({'w': words[i], 't0': a0, 't1': a1})
        prev = a0
    return out, matched


def similarity_to_script(script_text, heard_words):
    a = ''.join(key(w) for w in script_text.split(' '))
    b = ''.join(key(h['w']) for h in heard_words)
    if not a or not b:
        return 0.0
    return difflib.SequenceMatcher(None, a, b).ratio()


# ---------------------------------------------------------------- ana akış
def find_raw(raw_dir, lid):
    for ext in RAW_EXT:
        p = os.path.join(raw_dir, lid + '.' + ext)
        if os.path.exists(p):
            return p
    return None


def extract_zip(zip_path, raw_dir):
    """Zip içindeki ses dosyalarını raw_dir altına düz (yalnız dosya adıyla) açar; yol gezintisi yok."""
    import zipfile
    os.makedirs(raw_dir, exist_ok=True)
    n = 0
    with zipfile.ZipFile(zip_path) as z:
        for info in z.infolist():
            name = os.path.basename(info.filename)
            if info.is_dir() or not name or name.rsplit('.', 1)[-1].lower() not in RAW_EXT:
                continue
            with z.open(info) as src, open(os.path.join(raw_dir, name), 'wb') as dst:
                dst.write(src.read())
            n += 1
    print('Zip açıldı: %d kayıt -> %s' % (n, raw_dir))


def main():
    ap =argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--lang', required=True, choices=['tr', 'en'])
    ap.add_argument('--video', default='4-3')
    ap.add_argument('--raw', help='Ham kayıt klasörü (varsayılan .tmp/voice/raw/{lang})')
    ap.add_argument('--out', help='Çıktı kökü (varsayılan assets/video/{video}); m4a {out}/{lang}/ altına, audio.{lang}.js {out}/ altına')
    ap.add_argument('--model', default='small')
    ap.add_argument('--only', help='Virgülle ayrılmış satır id\'leri')
    ap.add_argument('--force', action='store_true', help='Önbelleği yok say')
    ap.add_argument('--zip', help='Kayıt ekranının indirdiği voice-{lang}.zip; önce ham klasöre açılır. Verilmezse ~/Downloads/voice-{lang}.zip varsa o kullanılır')
    args = ap.parse_args()

    zip_path = args.zip
    if not zip_path:
        cand = os.path.join(os.path.expanduser('~'), 'Downloads', 'voice-%s.zip' % args.lang)
        if os.path.isfile(cand):
            zip_path = cand
            print('Zip bulundu: %s' % cand)
    if zip_path:
        extract_zip(zip_path, args.raw or os.path.join(TMP, 'voice', 'raw', args.lang))

    narr =os.path.join(ROOT, 'assets', 'video', args.video, 'narration.%s.js' % args.lang)
    lines = load_narration(narr)
    raw_dir = args.raw or os.path.join(TMP, 'voice', 'raw', args.lang)
    out_root = os.path.abspath(args.out) if args.out else os.path.join(ROOT, 'assets', 'video', args.video)
    out_dir = os.path.join(out_root, args.lang)
    work_dir = os.path.join(TMP, 'voice', 'work', args.lang)
    cache_dir = os.path.join(TMP, 'voice', 'cache', args.lang)
    os.makedirs(cache_dir, exist_ok=True)
    only = set(args.only.split(',')) if args.only else None

    model = None
    patch = {}
    report = {'missing': [], 'errors': [], 'long': [], 'short': [], 'drift': [], 'weak': []}
    stats = []

    for ln in lines:
        lid = ln['id']
        if only and lid not in only:
            continue
        raw = find_raw(raw_dir, lid)
        if not raw:
            report['missing'].append(lid)
            continue
        m4a = os.path.join(out_dir, lid + '.m4a')
        cpath = os.path.join(cache_dir, lid + '.json')
        sig = [os.path.getmtime(raw), os.path.getsize(raw), args.model]
        cached = None
        if not args.force and os.path.exists(cpath) and os.path.exists(m4a):
            c = json.load(open(cpath))
            if c.get('sig') == sig:
                cached = c
        if cached:
            heard, duration = cached['heard'], cached['duration']
            print('[önbellek] %s' % lid)
        else:
            err = clean_audio(raw, m4a, work_dir, lid)
            if err:
                report['errors'].append('%s: %s' % (lid, err))
                print('[HATA] %s: %s' % (lid, err))
                continue
            if model is None:
                from faster_whisper import WhisperModel
                print('Whisper modeli yükleniyor (%s)...' % args.model)
                model = WhisperModel(args.model, device='cpu', compute_type='int8',
                                     download_root=os.path.join(TMP, 'voice', 'models'))
            segs, info = model.transcribe(load_pcm(m4a), language=args.lang, word_timestamps=True,
                                          beam_size=5, vad_filter=False,
                                          condition_on_previous_text=False)
            heard = []
            for s in segs:
                for w in (s.words or []):
                    t = w.word.strip()
                    if t:
                        heard.append({'w': t, 't0': int(round(w.start * 1000)), 't1': int(round(w.end * 1000))})
            duration = info.duration
            json.dump({'sig': sig, 'heard': heard, 'duration': duration}, open(cpath, 'w'))
            print('[işlendi]  %s  %.2f sn' % (lid, duration))

        dur_ms = int(round(duration * 1000))
        lo = heard[0]['t0'] if heard else 0
        hi = heard[-1]['t1'] if heard else dur_ms
        words, matched = script_words(ln['text'], heard, lo, hi)
        total = len(words)
        sc = similarity_to_script(ln['text'], heard)
        rel = os.path.relpath(m4a, ROOT).replace(os.sep, '/')
        patch[lid] = {'audio': rel, 'words': words}
        stats.append((lid, duration, sc, matched, total))
        est = ln['ms'] / 1000.0
        if duration > 15:
            report['long'].append('%s (%.1f sn)' % (lid, duration))
        if duration < 0.6 * est or duration > 2.0 * est:
            report['drift'].append('%s: ses %.1f sn, tahmin %.1f sn' % (lid, duration, est))
        if sc < 0.75:
            heard_txt = ' '.join(h['w'] for h in heard)
            report['weak'].append('%s (benzerlik %.2f)\n    senaryo: %s\n    duyulan: %s' % (lid, sc, ln['text'], heard_txt))

    # audio.{lang}.js : mevcut yamayı koru, yeni/yeniden işlenenleri üzerine yaz (--only ile kısmi çalıştırma)
    js_path = os.path.join(out_root, 'audio.%s.js' % args.lang)
    merged = {}
    if only and os.path.exists(js_path):
        mm = re.search(r'var P = (\{.*\});\n', open(js_path, encoding='utf-8').read(), re.S)
        if mm:
            merged = json.loads(mm.group(1))
    merged.update(patch)
    ordered = {ln['id']: merged[ln['id']] for ln in lines if ln['id'] in merged}
    os.makedirs(out_root, exist_ok=True)
    body = json.dumps(ordered, ensure_ascii=False, separators=(',', ':'))
    js = ('/* Otomatik üretildi: scripts/voice/process.py --lang %s. Elle düzenleme.\n'
          '   narration.%s.js\'den SONRA yüklenir; eşleşen satırlara audio ve words yamar. */\n'
          '(function () {\n'
          '  var d = window.NS_NARRATION;\n'
          '  if (!d || !d.lines) return;\n'
          '  var P = %s;\n'
          '  d.lines.forEach(function (l) {\n'
          '    var p = P[l.id];\n'
          '    if (p) { l.audio = p.audio; l.words = p.words; }\n'
          '  });\n'
          '})();\n') % (args.lang, args.lang, body)
    open(js_path, 'w', encoding='utf-8').write(js)

    print('\n=== RAPOR (%s) ===' % args.lang)
    print('Satır: %d, sesi olan: %d, yama dosyası: %s' % (len(lines), len(merged), js_path))
    for lid, d, sc, mt, tot in stats:
        print('  %-8s %5.1f sn  senaryo benzerliği %.2f  kelime eşleşmesi %d/%d' % (lid, d, sc, mt, tot))
    if report['missing']:
        print('EKSİK satırlar (%d): %s' % (len(report['missing']), ', '.join(report['missing'])))
    for k, title in (('errors', 'HATALI'), ('long', 'ÇOK UZUN (>15 sn)'),
                     ('drift', 'SÜRE SAPMASI (tahminin 0,6x altı ya da 2x üstü; kısa/uzun ya da kesik kayıt?)'),
                     ('weak', 'YANLIŞ OKUMA ŞÜPHESİ (whisper metni senaryodan çok farklı)')):
        if report[k]:
            print('%s:' % title)
            for x in report[k]:
                print('  - ' + x)
    if not any(report[k] for k in report):
        print('Sorun yok.')


if __name__ == '__main__':
    main()
