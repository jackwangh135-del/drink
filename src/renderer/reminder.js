'use strict';

/* ================================================================
 * 海浪背景：真实海面视频，两股泡沫在画面中央合拢
 * ================================================================ */
(function initOceanVideo() {
  const video = document.getElementById('oceanA');
  if (!video) return;

  const bg = document.querySelector('.ocean-bg');
  let failed = false;

  // 视频加载/解码失败时退回 CSS 里的首帧海面海报，避免整屏黑掉
  function fallbackToPoster() {
    if (failed) return;
    failed = true;
    if (bg) bg.classList.add('video-failed');
    try {
      video.pause();
    } catch (e) {
      /* 忽略 */
    }
  }

  video.addEventListener('error', fallbackToPoster);
  video.querySelectorAll('source').forEach((s) => s.addEventListener('error', fallbackToPoster));

  // 从海面首帧柔和淡入，避免提醒窗口出现的瞬间过于突兀。
  // 视频只播放一次，结束后停在浪花合拢的末帧，不重播，避免软件渲染下循环卡顿。
  requestAnimationFrame(() => {
    if (failed) return;
    video.classList.add('visible');
    const p = video.play();
    if (p && typeof p.catch === 'function') {
      p.catch((err) => {
        if (err && err.name === 'NotSupportedError') fallbackToPoster();
      });
    }
  });
})();

/* ================================================================
 * 声音：海浪环境音 + 语音「少爷请喝水」
 * ================================================================ */
const AudioFX = (function () {
  let ctx = null;
  let master = null;
  let volume = 0.8;
  let started = false;

  function ensureCtx() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = volume;
    master.connect(ctx.destination);
    return ctx;
  }

  function startAmbient() {
    const c = ensureCtx();
    if (!c) return;
    if (started) return;
    started = true;

    const len = c.sampleRate * 4;
    const buffer = c.createBuffer(1, len, c.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.02 * white) / 1.02;
      data[i] = lastOut * 3.2;
    }

    const src = c.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 520;

    const gain = c.createGain();
    gain.gain.value = 0.12;

    const lfo = c.createOscillator();
    lfo.frequency.value = 0.16;
    const lfoGain = c.createGain();
    lfoGain.gain.value = 0.06;
    lfo.connect(lfoGain);
    lfoGain.connect(gain.gain);

    src.connect(lp);
    lp.connect(gain);
    gain.connect(master);
    src.start();
    lfo.start();
  }

  function playChime() {
    const c = ensureCtx();
    if (!c) return;
    const now = c.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = now + i * 0.12;
      g.gain.setValueAtTime(0, start);
      g.gain.linearRampToValueAtTime(0.14, start + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.9);
      osc.connect(g);
      g.connect(master);
      osc.start(start);
      osc.stop(start + 0.95);
    });
  }

  function speak(text) {
    try {
      if (!('speechSynthesis' in window)) return;
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'zh-CN';
      utter.rate = 0.95;
      utter.pitch = 1.12;
      utter.volume = volume;
      const voices = window.speechSynthesis.getVoices();
      const zh =
        voices.find((v) => /zh[-_]CN/i.test(v.lang)) ||
        voices.find((v) => /^zh/i.test(v.lang));
      if (zh) utter.voice = zh;
      window.speechSynthesis.speak(utter);
    } catch (e) {
      /* 语音不可用时静默 */
    }
  }

  function start(cfg) {
    volume = cfg.sound ? Number(cfg.volume) || 0.8 : 0;
    if (!cfg.sound) return;
    try {
      const c = ensureCtx();
      if (c && c.state === 'suspended') c.resume();
      if (master) master.gain.value = volume;
      startAmbient();
      setTimeout(() => playChime(), 1800);
      setTimeout(() => speak('少爷请喝水'), 2600);
    } catch (e) {
      /* 忽略音频异常 */
    }
  }

  return { start };
})();

/* ================================================================
 * 交互
 * ================================================================ */
(function initActions() {
  // 提前解码角色立绘，避免它在 1.9s 入场动画开始时才首次解码造成掉帧
  const character = document.querySelector('.fish');
  if (character && typeof character.decode === 'function') {
    character.decode().catch(() => {});
  }

  const drinkBtn = document.getElementById('drinkBtn');
  const snoozeBtn = document.getElementById('snoozeBtn');
  const closeBtn = document.getElementById('closeBtn');
  const snoozeSelect = document.getElementById('snoozeSelect');
  let acted = false;

  function act(action) {
    if (acted) return;
    acted = true;
    [drinkBtn, snoozeBtn, closeBtn].forEach((b) => (b.disabled = true));
    const snoozeMinutes = Number(snoozeSelect && snoozeSelect.value) || 10;
    window.drinkAPI.reminderAction(action, snoozeMinutes).catch(() => {
      acted = false;
      [drinkBtn, snoozeBtn, closeBtn].forEach((b) => (b.disabled = false));
    });
  }

  drinkBtn.addEventListener('click', () => act('drink'));
  snoozeBtn.addEventListener('click', () => act('snooze'));
  closeBtn.addEventListener('click', () => act('close'));

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      act('drink');
    } else if (e.key === 'Escape') {
      e.preventDefault();
      act('close');
    }
  });

  window.drinkAPI
    .getConfig()
    .then((cfg) => {
      if (snoozeSelect && cfg.snoozeMinutes) {
        const exists = Array.from(snoozeSelect.options).some(
          (o) => Number(o.value) === cfg.snoozeMinutes
        );
        if (exists) snoozeSelect.value = String(cfg.snoozeMinutes);
      }
      AudioFX.start(cfg);
    })
    .catch(() => {});
})();
