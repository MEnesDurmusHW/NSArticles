/* NS video oynatıcı motoru (sahne sahne oynayan anlatımlı animasyon).
   Kullanım: NSVideo.mount(document.getElementById('player'), { narration: window.NS_NARRATION, scenes: [...] })
   Şema ve kurallar: .tmp/topics/4-3-animasyon.md, "Sözleşme". Stil: assets/css/video-player.css */
(function () {
  'use strict';

  /* Sitenin kökü (ses yolları kökten göreli): bu dosya assets/js/video-player.js */
  var SITE_ROOT = '';
  try {
    var cs = document.currentScript;
    if (cs && cs.src) SITE_ROOT = cs.src.replace(/assets\/js\/video-player\.js(\?.*)?$/, '');
  } catch (e) {}

  var I18N = {
    tr: {
      play: 'Oynat (boşluk)', pause: 'Duraklat (boşluk)',
      prev: 'Önceki sahne (sol ok)', next: 'Sonraki sahne (sağ ok)',
      captions: 'Altyazı (C)', restart: 'Baştan al (Home)',
      fullscreen: 'Tam ekran (F)', exitFullscreen: 'Tam ekrandan çık (F)',
      playSummary: 'Özeti oynat', replay: 'Baştan oynat',
      scene: 'Sahne {n}: {title}', keyScene: ' (ana sonuç)',
      min: 'dk', sec: 'sn', decimal: ','
    },
    en: {
      play: 'Play (space)', pause: 'Pause (space)',
      prev: 'Previous scene (left arrow)', next: 'Next scene (right arrow)',
      captions: 'Captions (C)', restart: 'Restart (Home)',
      fullscreen: 'Fullscreen (F)', exitFullscreen: 'Exit fullscreen (F)',
      playSummary: 'Play the summary', replay: 'Replay',
      scene: 'Scene {n}: {title}', keyScene: ' (key result)',
      min: 'min', sec: 's', decimal: '.'
    }
  };

  function mount(root, opts) {
    var $ = function (s, r) { return (r || root).querySelector(s); };
    var $$ = function (s, r) { return Array.prototype.slice.call((r || root).querySelectorAll(s)); };

    var narration = opts.narration;
    var TEMPO = opts.tempo || 1.15; /* anlatım ve sahne içi animasyon süreleri çarpanı (CSS --k ile aynı); sesli satırda süre sesten gelir */
    var langCode = (opts.lang || document.documentElement.lang || narration.lang || 'tr').toLowerCase().slice(0, 2);
    var t = {};
    var base = I18N[langCode] || I18N.tr;
    Object.keys(base).forEach(function (k) { t[k] = base[k]; });
    if (opts.i18n) Object.keys(opts.i18n).forEach(function (k) { t[k] = opts.i18n[k]; });
    var suffix = opts.trackSuffix || '';

    /* ---------------- Veri: sahneler ve anlatım satırları ---------------- */
    var SCENES = opts.scenes.map(function (s, i) {
      return { id: s.id, enter: s.enter, exit: s.exit, key: !!s.key, title: (narration.titles && narration.titles[i]) || s.title || s.id, lines: [] };
    });
    narration.lines.forEach(function (n) {
      var sc = SCENES[n.scene - 1];
      if (!sc) return;
      sc.lines.push({
        id: n.id, text: n.text, base: n.ms,
        ms: Math.round(n.ms * TEMPO),
        audio: n.audio ? SITE_ROOT + n.audio : null,
        words: n.words || null
      });
    });

    function fmtNum(v, dec, pre, suf) { return (pre || '') + v.toFixed(dec).replace('.', t.decimal) + (suf || ''); }
    function fmtTime(ms) { var s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
    function fmtDur(totalMs) {
      var s = Math.round(totalMs / 1000);
      return Math.floor(s / 60) + ' ' + t.min + ' ' + ('0' + (s % 60)).slice(-2) + ' ' + t.sec;
    }

    /* ---------------- Zaman çizelgesi ---------------- */
    var lines = [], total = 0;
    /* Sesli satırlarda boşluklar (ms): sahne başında ses öncesi, cümleler arası, sahne sonunda geçiş öncesi */
    var AUDIO_PRE = opts.audioPre != null ? opts.audioPre : 650;
    var AUDIO_GAP = opts.audioGap != null ? opts.audioGap : 700;
    var AUDIO_SCENE_GAP = opts.audioSceneGap != null ? opts.audioSceneGap : 1200;
    function layout() {
      var tt = 0; lines.length = 0;
      SCENES.forEach(function (s, si) {
        s.index = si; s.start = tt;
        s.el = $('#sc-' + s.id);
        s.lines.forEach(function (l, li) {
          l.sceneObj = s; l.i = li; l.idx = lines.length;
          /* sesli satırda sahne geçişinden sonra kısa nefes: ses sahnenin ilk satırında PRE ms gecikmeli başlar */
          l.pre = l.audio && li === 0 ? AUDIO_PRE : 0;
          l.start = tt; tt += l.ms; l.end = tt; lines.push(l);
        });
        s.end = tt;
      });
      total = tt;
    }
    layout();

    /* ---------------- Durum ve öğeler ---------------- */
    var player = root, stage = $('#stage');
    var subLine = $('#subLine'), sr = $('#sr');
    var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    var T = 0, cur = -1, curScene = null, playing = false, started = false, ended = false, lastTs = 0, zTop = 1;
    var counters = [];
    var audio = new Audio(); audio.preload = 'auto';
    stage.style.setProperty('--k', TEMPO);

    function isLocal() {
      var h = location.hostname;
      return location.protocol === 'file:' || !h || h === 'localhost' || h === '127.0.0.1' || h === '0.0.0.0' ||
        /^192\.168\./.test(h) || /^10\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h);
    }
    function track(name) {
      if (isLocal()) return;
      if (window.goatcounter && window.goatcounter.count) window.goatcounter.count({ path: name + suffix, event: true });
    }

    /* Kontrol etiketleri (dil sözlüğünden) */
    function label(sel, text) { var el = $(sel); if (el) el.setAttribute('aria-label', text); }
    label('#bPrev', t.prev); label('#bNext', t.next); label('#bCc', t.captions); label('#bRestart', t.restart);

    /* ---------------- İlerleme çubuğu ---------------- */
    var prog = $('#prog'), segs = [];
    SCENES.forEach(function (s, i) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'seg';
      b.setAttribute('aria-label', t.scene.replace('{n}', i + 1).replace('{title}', s.title));
      b.title = (i + 1) + '. ' + s.title;
      b.innerHTML = '<span class="seg-fill"></span>';
      if (s.key) { b.classList.add('seg-key'); b.title += t.keyScene; }
      b.addEventListener('click', function (e) {
        var r = b.getBoundingClientRect();
        var f = e.detail === 0 ? 0 : Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
        seekTime(s.start + f * (s.end - s.start));
      });
      prog.appendChild(b); segs.push(b);
    });
    function sizeSegs() { SCENES.forEach(function (s, i) { segs[i].style.flexGrow = (s.end - s.start); }); }
    sizeSegs();

    /* ---------------- Adım (scene step) mantığı ---------------- */
    function setStep(sc, step, instant, outer) {
      var el = sc.el;
      if (instant && !outer) el.classList.add('noanim');
      $$('[data-until]', el).forEach(function (n) { n.classList.toggle('out', +n.getAttribute('data-until') <= step); });
      $$('[data-at]', el).forEach(function (n) {
        var at = +n.getAttribute('data-at');
        var show = at <= step;
        var was = n.classList.contains('in');
        if (show && !was) { n.classList.add('in'); activateCounter(n, instant); }
        else if (!show && was) { n.classList.remove('in'); resetCounter(n); }
      });
      if (instant && !outer) { void el.offsetWidth; el.classList.remove('noanim'); }
    }
    function activateCounter(n, instant) {
      if (!n.hasAttribute('data-count')) return;
      var c = { el: n, to: parseFloat(n.getAttribute('data-to')), dec: +n.getAttribute('data-dec') || 0, pre: n.getAttribute('data-pre') || '', suf: n.getAttribute('data-suf') || '', start: T, dur: 1200 };
      counters = counters.filter(function (x) { return x.el !== n; });
      if (instant || reduce.matches || !playing) { n.textContent = fmtNum(c.to, c.dec, c.pre, c.suf); return; }
      n.textContent = fmtNum(0, c.dec, c.pre, c.suf);
      counters.push(c);
    }
    function resetCounter(n) {
      if (!n.hasAttribute('data-count')) return;
      counters = counters.filter(function (x) { return x.el !== n; });
      n.textContent = fmtNum(parseFloat(n.getAttribute('data-to')), +n.getAttribute('data-dec') || 0, n.getAttribute('data-pre') || '', n.getAttribute('data-suf') || '');
    }
    function tickCounters() {
      for (var i = counters.length - 1; i >= 0; i--) {
        var c = counters[i], p = Math.min(1, Math.max(0, (T - c.start) / c.dur));
        var e = 1 - Math.pow(1 - p, 3);
        c.el.textContent = fmtNum(c.to * e, c.dec, c.pre, c.suf);
        if (p >= 1) counters.splice(i, 1);
      }
    }

    function hideScene(sc) {
      if (sc.exitAnim) { try { sc.exitAnim.cancel(); } catch (e) {} sc.exitAnim = null; }
      sc.el.hidden = true;
      sc.el.classList.add('noanim');
      $$('[data-at].in', sc.el).forEach(function (n) { n.classList.remove('in'); resetCounter(n); });
      $$('[data-until].out', sc.el).forEach(function (n) { n.classList.remove('out'); });
      $$('[data-flip]', sc.el).forEach(function (n) { n.style.visibility = ''; n.classList.remove('flip-live'); });
      void sc.el.offsetWidth;
      sc.el.classList.remove('noanim');
    }

    function enterScene(sc, step, o) {
      o = o || {};
      var prev = curScene;
      var animate = !o.instant && !reduce.matches;
      // FLIP: önceki sahnedeki paylaşılan öğelerin konumu
      var from = {};
      if (prev && prev !== sc && animate) {
        $$('[data-flip]', prev.el).forEach(function (n) {
          if (n.classList.contains('in') || n.classList.contains('flip-live')) from[n.getAttribute('data-flip')] = n.getBoundingClientRect();
        });
      }
      // başka açık sahne varsa kapat
      SCENES.forEach(function (s) { if (s !== sc && s !== prev && !s.el.hidden) hideScene(s); });
      if (sc.el.hidden === false) hideScene(sc);

      // çıkış
      if (prev && prev !== sc) {
        var po = prev;
        $$('[data-flip]', po.el).forEach(function (n) {
          var id = n.getAttribute('data-flip');
          if (from[id] && sc.el.querySelector('[data-flip="' + id + '"]')) n.style.visibility = 'hidden';
        });
        if (animate) {
          var kf = po.exit === 'slide'
            ? [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(-3%)' }]
            : [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-1.5%)' }];
          po.exitAnim = po.el.animate(kf, { duration: Math.round(340 * TEMPO), easing: 'ease-in', fill: 'forwards' });
          po.exitAnim.onfinish = function () { if (po !== curScene) hideScene(po); };
        } else { hideScene(po); }
      }

      curScene = sc;
      var el = sc.el;
      el.style.zIndex = ++zTop;
      el.hidden = false;
      el.classList.add('noanim');
      for (var k = 0; k < step; k++) setStep(sc, k, true, true);
      // geçiş sırasında bekleyen sayaçlar
      el.classList.add('entering');
      // FLIP hedefleri: görünür yap, konumu ölç
      var flips = [];
      if (animate) {
        $$('[data-flip]', el).forEach(function (n) {
          var id = n.getAttribute('data-flip');
          if (from[id] && +n.getAttribute('data-at') <= step) { n.classList.add('flip-live'); flips.push([n, from[id]]); }
        });
      }
      var rects = flips.map(function (f) { return f[0].getBoundingClientRect(); });
      void el.offsetWidth;
      el.classList.remove('noanim');
      setStep(sc, step, o.instant);
      flips.forEach(function (f, i) {
        var n = f[0], r0 = f[1], r1 = rects[i];
        if (!r1.width) { n.classList.remove('flip-live'); return; }
        var s = r0.width / r1.width;
        var a = n.animate([
          { transformOrigin: '0 0', transform: 'translate(' + (r0.left - r1.left) + 'px,' + (r0.top - r1.top) + 'px) scale(' + s + ')' },
          { transformOrigin: '0 0', transform: 'none' }
        ], { duration: Math.round(1000 * TEMPO), easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
        a.onfinish = a.oncancel = function () { n.classList.remove('flip-live'); };
      });
      setTimeout(function () { el.classList.remove('entering'); }, 1100);
      // doruk sahnesi: aksan dalgası + yakınlaşarak giriş (yalnız opacity/transform)
      if (animate && sc.enter === 'burst') {
        el.animate([{ opacity: 0, transform: 'scale(0.93)' }, { opacity: 1, transform: 'none' }], { duration: Math.round(900 * TEMPO), easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
        var wash = $('#wash');
        if (wash) wash.animate([{ opacity: 0, transform: 'scale(0.6)' }, { opacity: 1, transform: 'scale(1)', offset: 0.35 }, { opacity: 0, transform: 'scale(1.25)' }], { duration: Math.round(1700 * TEMPO), easing: 'ease-out' });
      }
      setChapter(sc, !!prev && animate);
    }

    var chapN = $('#chapN'), chapT = $('#chapT');
    function setChapter(sc, anim) {
      var n = ('0' + (sc.index + 1)).slice(-2);
      function apply() { chapN.textContent = n; chapT.textContent = sc.title; }
      if (anim) {
        var wrap = chapN.parentNode;
        var a = wrap.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' });
        a.onfinish = function () { apply(); var b = wrap.animate([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 300 }); b.onfinish = function () { a.cancel(); }; };
      } else apply();
    }

    /* ---------------- Altyazı ---------------- */
    var litCount = -1, curWords = [];
    function showSub(ln, instant) {
      var ws = ln.text.split(' ');
      subLine.innerHTML = ws.map(function (w) { return '<span class="sw">' + w.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</span>'; }).join(' ');
      curWords = $$('.sw', subLine); litCount = -1;
      sr.textContent = ln.text;
      if (!instant && !reduce.matches) subLine.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'ease-out' });
      updateWords();
    }
    function updateWords() {
      var ln = lines[cur]; if (!ln) return;
      var n = curWords.length;
      var lit;
      if (ln.words && ln.words.length === n) {
        /* kelime zamanları (ms, satır başına göre): kelime t0'da yanar */
        var rel = T - ln.start - (ln.pre || 0);
        lit = 0;
        for (var i = 0; i < n; i++) { if (ln.words[i].t0 <= rel) lit = i + 1; else break; }
      } else {
        var span = Math.max(1, ln.ms - 900);
        lit = Math.min(n, Math.max(0, Math.floor(((T - ln.start - 250) / span) * n) + 1));
      }
      if (ended) lit = n;
      if (lit !== litCount) { for (var j = 0; j < n; j++) curWords[j].classList.toggle('on', j < lit); litCount = lit; }
    }

    /* ---------------- Satıra geçiş ---------------- */
    function goLine(idx, o) {
      o = o || {};
      var ln = lines[idx], sc = ln.sceneObj;
      if (sc !== curScene) enterScene(sc, ln.i, o); else setStep(sc, ln.i, o.instant);
      cur = idx;
      showSub(ln, o.instant);
      startAudio(ln);
      updateProgress(true);
    }

    /* ---------------- Ses: audio dolu satırda ana saat audio.currentTime olur ---------------- */
    function startAudio(ln) {
      if (!ln.audio) { try { audio.pause(); } catch (e) {} return; }
      if (audio.getAttribute('data-src') !== ln.audio) { audio.src = ln.audio; audio.setAttribute('data-src', ln.audio); }
      try { audio.pause(); audio.currentTime = 0; } catch (e) {}
      ln.audioDone = false;
      if (playing && !ln.pre) playAudio();
    }
    /* reddedilen play() her karede yeniden denenmesin: satır sessiz saatle devam eder */
    function playAudio() {
      var ln = lines[cur];
      var p = audio.play();
      if (p && p.catch) p.catch(function () { if (ln) ln.audioDone = true; });
    }
    /* iOS 17+: sessiz mod anahtarı açıkken de anlatım duyulsun */
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
    /* Safari/iOS sesi yalnız kullanıcı dokunuşu içinde başlatılan öğede çalar. Ses gecikmeli başlayacaksa
       öğeyi dokunuş anında sessizce bir kez başlatıp durdururuz; sonraki play() çağrıları izinli olur. */
    var primed = false, priming = false;
    function primeAudio() {
      if (primed) return;
      primed = true; priming = true; audio.muted = true;
      var done = function () {
        var ln = lines[cur];
        if (!(playing && ln && ln.audio && T - ln.start >= ln.pre)) { try { audio.pause(); audio.currentTime = 0; } catch (e) {} }
        audio.muted = false; priming = false;
      };
      var p = audio.play();
      if (p && p.then) p.then(done, function () { audio.muted = false; priming = false; primed = false; });
      else done();
    }
    /* Duraklatma ya da ileri sarmadan sonra sesi zaman çizelgesindeki yerine getirir */
    function syncAudio() {
      var ln = lines[cur]; if (!ln || !ln.audio) return;
      var at = (T - ln.start - ln.pre) / 1000;
      if (at < 0) { try { audio.currentTime = 0; } catch (e) {} ln.audioDone = false; primeAudio(); return; }
      if (isFinite(audio.duration) && at >= audio.duration) { ln.audioDone = true; return; }
      try { audio.currentTime = at; } catch (e) {}
      ln.audioDone = false; playAudio();
    }
    function applyDuration(ln, sec) {
      if (!isFinite(sec) || sec <= 0) return;
      var last = ln.sceneObj && ln.i === ln.sceneObj.lines.length - 1;
      var ms = (ln.pre || 0) + Math.ceil(sec * 1000) + (last ? AUDIO_SCENE_GAP : AUDIO_GAP);
      if (ln.ms === ms) return;
      var keep = lines[cur], off = keep ? T - keep.start : 0;
      ln.ms = ms;
      layout(); sizeSegs();
      if (keep) T = keep.start + off;
      updateProgress(true);
    }
    audio.addEventListener('loadedmetadata', function () {
      var ln = lines[cur];
      if (ln && ln.audio) applyDuration(ln, audio.duration);
    });
    /* ses bitince saat kendi akar; satırın kalanı cümle arası boşluk olur */
    audio.addEventListener('ended', function () { var ln = lines[cur]; if (ln && ln.audio) { ln.audioDone = true; T = Math.max(T, ln.start + ln.pre + audio.duration * 1000); } });
    /* Kayıtlı satırların sürelerini baştan öğren, çizelge ve ilerleme çubuğu doğru olsun */
    lines.forEach(function (ln) {
      if (!ln.audio) return;
      var a = new Audio(); a.preload = 'metadata';
      a.addEventListener('loadedmetadata', function () { applyDuration(ln, a.duration); });
      a.src = ln.audio;
    });

    /* ---------------- Saat ---------------- */
    var lastSec = -1;
    function updateProgress(force) {
      SCENES.forEach(function (s, i) {
        var p = Math.min(1, Math.max(0, (T - s.start) / (s.end - s.start)));
        segs[i].firstChild.style.transform = 'scaleX(' + p + ')';
      });
      var sec = Math.floor(T / 1000);
      if (force || sec !== lastSec) { lastSec = sec; $('#time').textContent = fmtTime(T) + ' / ' + fmtTime(total); }
    }
    function frame(ts) {
      if (!playing) return;
      var dt = Math.min(80, ts - lastTs); lastTs = ts;
      var ln = lines[cur];
      var at = ln && ln.audio && !priming && !audio.paused && audio.readyState > 1 ? ln.start + ln.pre + audio.currentTime * 1000 : -1;
      /* ses ilerliyorsa saat sesi izler; ses 1,5 sn'den fazla takılırsa saat kendi akar, video donmaz */
      if (at >= 0 && at > T - 1500) T = at;
      else if (at >= 0) T += dt;
      else {
        T += dt;
        if (ln && ln.audio && !priming && audio.paused && !ln.audioDone && T - ln.start >= ln.pre) playAudio();
      }
      if (T >= total) { finish(); return; }
      while (cur < lines.length - 1 && T >= lines[cur].end) goLine(cur + 1);
      tickCounters(); updateWords(); updateProgress();
      requestAnimationFrame(frame);
    }

    function setAnimsPlaying(on) {
      stage.getAnimations({ subtree: true }).forEach(function (a) {
        try { if (on) { if (a.playState === 'paused') a.play(); } else a.pause(); } catch (e) {}
      });
    }

    var bigWrap = $('#bigplayWrap'), bigCap = $('#bigplayCap');
    function setPlaying(on) {
      playing = on;
      player.classList.toggle('is-playing', on);
      $('#bPlay').setAttribute('aria-label', on ? t.pause : t.play);
      $('#bigplay').setAttribute('aria-label', ended ? t.replay : t.playSummary);
      setAnimsPlaying(on);
      if (on) {
        lastTs = performance.now(); requestAnimationFrame(frame);
        syncAudio();
        showUi();
      } else { try { audio.pause(); } catch (e) {} showUi(true); }
    }

    function play() {
      if (ended) { restart(true); return; }
      if (!started) { started = true; bigWrap.hidden = true; track('video-play'); firstStart(); }
      else { bigWrap.hidden = true; }
      setPlaying(true);
    }
    function pause() { if (playing) setPlaying(false); }
    function toggle() { playing ? pause() : play(); }

    function firstStart() {
      // poster sahnesini baştan, animasyonlu başlat
      T = 0;
      if (curScene) hideScene(curScene);
      curScene = null; cur = -1;
      goLine(0);
    }
    function restart(autoplay) {
      ended = false; counters = []; T = 0;
      SCENES.forEach(function (s) { if (!s.el.hidden) hideScene(s); });
      curScene = null; cur = -1;
      started = true; bigWrap.hidden = true; bigWrap.classList.remove('ended');
      if (!playing) { setPlaying(true); }
      goLine(0);
      if (autoplay && !playing) setPlaying(true);
      track('video-play');
    }
    function finish() {
      T = total; ended = true;
      updateProgress(true); updateWords();
      setPlaying(false);
      bigCap.textContent = t.replay;
      $('#bigplay').setAttribute('aria-label', t.replay);
      bigWrap.classList.add('ended');
      bigWrap.hidden = false;
      track('video-complete');
    }

    function seekTime(ms) {
      ended = false; bigWrap.hidden = true; bigWrap.classList.remove('ended');
      var idx = 0;
      for (var i = 0; i < lines.length; i++) { if (ms >= lines[i].start) idx = i; }
      if (!started) { started = true; track('video-play'); }
      T = lines[idx].start;
      counters = [];
      goLine(idx);
      updateProgress(true);
    }
    function nextScene() { var s = curScene ? curScene.index : -1; if (s + 1 < SCENES.length) seekTime(SCENES[s + 1].start); else finish(); }
    function prevScene() {
      var s = curScene ? curScene.index : 0;
      if (curScene && T - curScene.start > 2200) seekTime(curScene.start);
      else seekTime(SCENES[Math.max(0, s - 1)].start);
    }

    /* ---------------- Kontroller ---------------- */
    var idleTimer = null;
    function showUi(keep) {
      player.classList.remove('ui-idle');
      clearTimeout(idleTimer);
      if (!keep && playing) idleTimer = setTimeout(function () {
        var a = document.activeElement;
        if (playing && !(a && a.closest && a.closest('.controls'))) player.classList.add('ui-idle');
      }, 2800);
    }
    ['pointermove', 'pointerdown', 'keydown'].forEach(function (ev) { player.addEventListener(ev, function () { showUi(); }); });
    player.addEventListener('focusin', function () { showUi(); });

    var touchHidden = false;
    stage.addEventListener('pointerdown', function (e) { touchHidden = e.pointerType === 'touch' && player.classList.contains('ui-idle'); });
    stage.addEventListener('click', function (e) {
      if (e.target.closest('.controls, .bigplay-wrap, a, button')) return;
      if (touchHidden) { touchHidden = false; return; }
      if (!started) { play(); return; }
      toggle();
    });

    $('#bigplay').addEventListener('click', function () { play(); });
    $('#bPlay').addEventListener('click', toggle);
    $('#bPrev').addEventListener('click', prevScene);
    $('#bNext').addEventListener('click', nextScene);
    $('#bRestart').addEventListener('click', function () { restart(true); });
    var cc = $('#bCc');
    function setCc(on) { player.classList.toggle('cc-off', !on); cc.setAttribute('aria-pressed', on ? 'true' : 'false'); try { localStorage.setItem('ns-video-cc', on ? '1' : '0'); } catch (e) {} }
    cc.addEventListener('click', function () { setCc(player.classList.contains('cc-off')); });
    try { if (localStorage.getItem('ns-video-cc') === '0') setCc(false); } catch (e) {}
    $$('[data-act="restart"]').forEach(function (b) { b.addEventListener('click', function () { restart(true); }); });

    var fsBtn = $('#bFs');
    var fsEnabled = true; /* gerçek API yoksa CSS sahte tam ekran */
    var FS_IN = '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', FS_OUT = '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>';
    function isFs() { return !!(document.fullscreenElement || document.webkitFullscreenElement) || player.classList.contains('fs-fake'); }
    function syncFs() {
      var on = isFs();
      fsBtn.setAttribute('aria-label', on ? t.exitFullscreen : t.fullscreen);
      fsBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      fsBtn.querySelector('svg').innerHTML = on ? FS_OUT : FS_IN;
    }
    function fakeFs(on) {
      player.classList.toggle('fs-fake', on);
      document.documentElement.classList.toggle('fs-lock', on);
      try { if (on && screen.orientation && screen.orientation.lock && window.innerWidth > window.innerHeight) { screen.orientation.lock('landscape').catch(function () {}); } else if (!on && screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch (e) {}
      syncFs();
    }
    function toggleFs() {
      if (player.classList.contains('fs-fake')) { fakeFs(false); return; }
      var fe = document.fullscreenElement || document.webkitFullscreenElement;
      if (fe) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); return; }
      var req = player.requestFullscreen || player.webkitRequestFullscreen;
      if (!req) { fakeFs(true); return; }
      try {
        var p = req.call(player);
        if (p && p.then) p.then(function () { try { if (screen.orientation && screen.orientation.lock && window.innerWidth > window.innerHeight) screen.orientation.lock('landscape').catch(function () {}); } catch (e) {} }, function () { fakeFs(true); });
      } catch (e) { fakeFs(true); }
    }
    fsBtn.addEventListener('click', toggleFs);
    document.addEventListener('fullscreenchange', syncFs);
    document.addEventListener('webkitfullscreenchange', syncFs);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && player.classList.contains('fs-fake')) fakeFs(false); });

    document.addEventListener('keydown', function (e) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      var tg = e.target, tag = tg && tg.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (tg && tg.isContentEditable)) return;
      if (tg && tg.closest && tg.closest('.share-modal, .share-backdrop, details, summary')) return;
      var k = e.key;
      if (k === ' ' || k === 'k') {
        if (tag === 'BUTTON' || tag === 'A') { if (k === ' ') return; }
        e.preventDefault(); toggle();
      } else if (k === 'ArrowRight') { e.preventDefault(); if (!started) { play(); } else nextScene(); }
      else if (k === 'ArrowLeft') { e.preventDefault(); if (started) prevScene(); }
      else if (k === 'c' || k === 'C') { setCc(player.classList.contains('cc-off')); }
      else if (k === 'f' || k === 'F') { if (fsEnabled) toggleFs(); }
      else if (k === 'Home') { e.preventDefault(); restart(true); }
    });

    document.addEventListener('visibilitychange', function () { if (document.hidden) pause(); });

    /* ---------------- Metin dökümü ---------------- */
    var tb = opts.transcript ? document.querySelector(opts.transcript) : document.getElementById('transcriptBody');
    if (tb) tb.innerHTML = SCENES.map(function (s, i) {
      return '<h3>' + (i + 1) + '. ' + s.title + '</h3><p>' + s.lines.map(function (l) { return l.text.replace(/&/g, '&amp;').replace(/</g, '&lt;'); }).join(' ') + '</p>';
    }).join('');

    /* ---------------- Başlangıç: poster ---------------- */
    bigCap.textContent = t.playSummary + ' · ' + fmtDur(total);
    goLine(0, { instant: true });
    updateProgress(true);

    var api = {
      play: play, pause: pause, restart: restart, seekLine: function (i) { started = true; bigWrap.hidden = true; T = lines[i].start; goLine(i); },
      lines: lines, scenes: SCENES, get total() { return total; }
    };
    // hata ayıklama / ekran görüntüsü için
    window.__nsVideo = api;
    return api;
  }

  window.NSVideo = { mount: mount, i18n: I18N };
})();
