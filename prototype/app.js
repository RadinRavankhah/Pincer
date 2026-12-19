/* ════════════════════════════════════════════════════════════════
   Roughcut — clickable prototype
   A local, beginner-friendly cutting room for ffmpeg.

   Everything visual is real. The footage is drawn live on a canvas
   (see scenes.js) and labelled synthetic in the viewer. Export is
   simulated — the ffmpeg command it "runs" is the real thing you
   can read under the hood.
   ════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  /* ── Micro helpers ──────────────────────────────────────────── */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function fmtTC(sec) {
    sec = Math.max(0, sec);
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    const c = Math.floor((sec - Math.floor(sec)) * 100);
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0') + '.' + String(c).padStart(2, '0');
  }
  function fmtDur(sec) { return Math.max(0, sec).toFixed(1) + 's'; }
  function fmtEst(sec) {
    sec = Math.max(1, Math.round(sec));
    if (sec < 60) return sec + ' s';
    const m = Math.floor(sec / 60), r = sec % 60;
    return r ? m + ' m ' + r + ' s' : m + ' m';
  }
  function slug(s) {
    return (String(s || 'untitled').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'untitled');
  }
  function signedPct(v) { const n = Math.round(v * 100); return (n > 0 ? '+' : '') + n + '%'; }

  /* ── Constants ──────────────────────────────────────────────── */
  const FPS = 30;
  const RATIOS = {
    '16:9': { w: 16, h: 9, res: '1920×1080' },
    '9:16': { w: 9, h: 16, res: '1080×1920' },
    '1:1': { w: 1, h: 1, res: '1080×1080' },
    '4:5': { w: 4, h: 5, res: '1080×1350' }
  };
  const RATIO_ORDER = ['16:9', '9:16', '1:1', '4:5'];

  const SAMPLE_MEDIA = [
    { key: 'coast', name: 'coastline.mp4', scene: 'coast', srcDur: 14.2, meta: '0:14 · 1080p' },
    { key: 'boardwalk', name: 'boardwalk.mov', scene: 'boardwalk', srcDur: 9.5, meta: '0:09 · 1080p' },
    { key: 'rooftop', name: 'rooftop-dusk.mp4', scene: 'rooftop', srcDur: 16.0, meta: '0:16 · 1080p' }
  ];

  const LOOK_PRESETS = {
    'Original':    { exposure: 0,    contrast: 0,     saturation: 0,     warmth: 0,     vignette: 0 },
    'Warm film':   { exposure: 0.04, contrast: 0.10,  saturation: 0.05,  warmth: 0.22,  vignette: 0.12 },
    'Golden hour': { exposure: 0.08, contrast: 0.06,  saturation: 0.12,  warmth: 0.30,  vignette: 0.10 },
    'Cool':        { exposure: 0.02, contrast: 0.06,  saturation: -0.02, warmth: -0.22, vignette: 0.06 },
    'Faded':       { exposure: 0.10, contrast: -0.14, saturation: -0.10, warmth: 0.04,  vignette: 0 },
    'B&W':         { exposure: 0.02, contrast: 0.12,  saturation: -1,    warmth: 0,     vignette: 0.08 },
    'Vivid':       { exposure: 0.02, contrast: 0.14,  saturation: 0.30,  warmth: 0.04,  vignette: 0 },
    'Night':       { exposure: 0,    contrast: 0.16,  saturation: -0.08, warmth: -0.10, vignette: 0.26 },
    'Soft':        { exposure: 0.06, contrast: -0.06, saturation: -0.04, warmth: 0.08,  vignette: 0 }
  };
  const LOOK_ORDER = ['Original', 'Warm film', 'Golden hour', 'Cool', 'Faded', 'B&W', 'Vivid', 'Night', 'Soft'];

  const EXIF = ['exposure', 'contrast', 'saturation', 'warmth', 'vignette'];

  const TRANSITIONS = [
    { id: 'crossfade', label: 'Crossfade', glyph: '⤫' },
    { id: 'fadeblack', label: 'Fade to black', glyph: '◐' },
    { id: 'slideleft', label: 'Slide left', glyph: '←' },
    { id: 'slideup', label: 'Slide up', glyph: '↑' },
    { id: 'whip', label: 'Whip pan', glyph: '≈' },
    { id: 'zoom', label: 'Zoom', glyph: '⤢' }
  ];
  const TRANS_LABEL = {};
  TRANSITIONS.forEach(t => { TRANS_LABEL[t.id] = t.label; });

  const TEXT_STYLES = ['Clean', 'Bold', 'Tape', 'Box'];
  const CAP_STYLES = ['Clean', 'Bold', 'Tape', 'Box'];
  const TEXT_COLORS = ['#F2ECDF', '#F2C14E', '#FFFFFF', '#F0644E', '#17150F'];

  const EXPORT_PRESETS = [
    { id: 'mp4-1080', title: 'MP4 · 1080p', sub: 'Best for YouTube, WhatsApp, everywhere', ext: 'mp4', factor: 1.0, sizeFactor: 1.1 },
    { id: 'mp4-720',  title: 'MP4 · 720p',  sub: 'Smaller file, quick to send',            ext: 'mp4', factor: 0.62, sizeFactor: 0.5 },
    { id: 'mp3',      title: 'Audio only · MP3', sub: 'Just the sound — a podcast or voice note', ext: 'mp3', factor: 0.18, sizeFactor: 0.12 },
    { id: 'gif',      title: 'GIF · 480 px wide', sub: 'For chats that won’t play video', ext: 'gif', factor: 0.8, sizeFactor: 0.4 }
  ];

  const DEMO_CUES = [
    { start: 0.6,  end: 3.4,  text: 'We got to the coast just before sunset.' },
    { start: 3.8,  end: 6.8,  text: 'The light was doing that thing.' },
    { start: 12.4, end: 15.2, text: 'Then we walked the boardwalk.' },
    { start: 20.8, end: 23.6, text: 'Coffee on the roof to finish.' },
    { start: 25.0, end: 28.4, text: 'Same day, three views.' }
  ];

  /* ── State ──────────────────────────────────────────────────── */
  let uid = 1;
  let project = null;
  let selection = { type: 'none' };
  let inspectorTab = 'look';
  let lookScope = 'clip';
  let currentTime = 4.2;
  let playing = false;
  let rafId = 0;
  let lastTs = 0;
  let zoom = 1;
  let pxPerSec = 30;
  let ppsOverride = null;

  let timelineHistory = { items: [], index: 0 };
  let gestureSnap = null;
  let activePopover = null;
  let toastTimer = 0;
  let modalOpen = false;
  let comparing = false;

  let captionBusy = false;
  let exportOpen = false;
  let exportState = 'config'; // config | progress | done
  let exportRun = null;
  let exportAnim = 0;
  let lastExport = null;

  /* ── Model ──────────────────────────────────────────────────── */
  function makeLook(name) {
    const base = LOOK_PRESETS[name] || LOOK_PRESETS['Original'];
    return { preset: LOOK_PRESETS[name] ? name : 'Custom', exposure: base.exposure, contrast: base.contrast, saturation: base.saturation, warmth: base.warmth, vignette: base.vignette };
  }
  function makeClip(media, opts) {
    opts = opts || {};
    return {
      id: 'c' + (uid++),
      name: media.name,
      scene: media.scene,
      srcDur: media.srcDur,
      in: opts.in != null ? opts.in : 0,
      out: opts.out != null ? opts.out : media.srcDur,
      speed: 1,
      pitch: true,
      look: makeLook(opts.preset || 'Original'),
      transition: opts.transition || null
    };
  }
  function sampleProject() {
    uid = 1;
    const c1 = makeClip(SAMPLE_MEDIA[0], { in: 0.8, out: 12.6, preset: 'Golden hour' });
    const c2 = makeClip(SAMPLE_MEDIA[1], { in: 1.2, out: 9.5, preset: 'Warm film', transition: 'crossfade' });
    const c3 = makeClip(SAMPLE_MEDIA[2], { in: 0.4, out: 12.8, preset: 'Cool' });
    return {
      name: 'Untitled cut',
      ratio: '16:9',
      ratioChanged: false,
      clips: [c1, c2, c3],
      text: { text: 'a quiet evening', style: 'Clean', size: 46, color: '#F2ECDF', x: 0.5, y: 0.21, start: 1.4, end: 6.8 },
      captions: null,
      captionStyle: 'Clean',
      sound: { originalVol: 0.8, musicVol: 0.32, ducking: true, normalize: false },
      outputPreset: 'mp4-1080',
      previewQuality: 'full'
    };
  }
  function blankProject() {
    return {
      name: 'Untitled cut', ratio: '16:9', ratioChanged: false, clips: [],
      text: null, captions: null, captionStyle: 'Clean',
      sound: { originalVol: 0.8, musicVol: 0.32, ducking: true, normalize: false },
      outputPreset: 'mp4-1080', previewQuality: project ? project.previewQuality : 'full'
    };
  }

  function layout() {
    let t = 0;
    const map = [];
    project.clips.forEach(function (c) {
      const d = clipDur(c);
      map.push({ clip: c, start: t, end: t + d, dur: d });
      t += d;
    });
    return { map: map, total: t };
  }
  function clipDur(c) { return Math.max(0.05, (c.out - c.in) / c.speed); }
  function totalDur() { return layout().total; }
  function getClip(id) { return project.clips.find(c => c.id === id) || null; }
  function getSelectedClip() { return selection.type === 'clip' ? getClip(selection.id) : null; }
  function activeAt(t) {
    const map = layout().map;
    if (!map.length) return null;
    for (let i = 0; i < map.length; i++) if (t >= map[i].start - 1e-6 && t < map[i].end - 1e-6) return map[i];
    return map[map.length - 1];
  }
  function presetMatches(L) {
    for (const name of LOOK_ORDER) {
      const p = LOOK_PRESETS[name];
      if (EXIF.every(k => Math.abs((L[k] || 0) - p[k]) < 0.0006)) return name;
    }
    return 'Custom';
  }
  function lookChanged(L) {
    return EXIF.some(k => Math.abs(L[k] || 0) > 0.0006);
  }
  function validateSelection() {
    if (selection.type === 'clip' && !getClip(selection.id)) selection = { type: 'none' };
    if (selection.type === 'text' && !project.text) selection = { type: 'none' };
    if (selection.type === 'caption' && !project.captions) selection = { type: 'none' };
    if (selection.type === 'music' && !project.clips.length) selection = { type: 'none' };
  }

  /* ── Look → CSS / ffmpeg ────────────────────────────────────── */
  function cssFilter(L) {
    if (!L || !lookChanged(L)) return 'none';
    const parts = [];
    const b = 1 + (L.exposure || 0);
    if (Math.abs(b - 1) > 0.001) parts.push('brightness(' + b.toFixed(3) + ')');
    const c = 1 + (L.contrast || 0);
    if (Math.abs(c - 1) > 0.001) parts.push('contrast(' + c.toFixed(3) + ')');
    let s = L.saturation <= -0.99 ? 0 : 1 + (L.saturation || 0);
    if (Math.abs(s - 1) > 0.001) parts.push('saturate(' + Math.max(0, s).toFixed(3) + ')');
    const w = L.warmth || 0;
    if (Math.abs(w) > 0.001) {
      if (w > 0) {
        parts.push('sepia(' + (w * 0.8).toFixed(3) + ')');
        parts.push('hue-rotate(' + (-w * 12).toFixed(1) + 'deg)');
      } else {
        parts.push('hue-rotate(' + ((-w) * 26).toFixed(1) + 'deg)');
        parts.push('saturate(' + Math.max(0, s * (1 - Math.abs(w) * 0.3)).toFixed(3) + ')');
      }
    }
    return parts.length ? parts.join(' ') : 'none';
  }

  /* ── Offscreen render caches ────────────────────────────────── */
  const thumbCache = new Map();
  function thumbFor(scene, t, w, h) {
    const key = scene + '|' + t + '|' + w + 'x' + h;
    if (thumbCache.has(key)) return thumbCache.get(key);
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    (window.SCENES[scene] || window.SCENES.coast)(cv.getContext('2d'), w, h, t);
    const url = cv.toDataURL('image/jpeg', 0.84);
    thumbCache.set(key, url);
    return url;
  }
  const stripCache = new Map();
  function stripFor(clip) {
    if (stripCache.has(clip.scene)) return stripCache.get(clip.scene);
    const frames = 6, tw = 190, th = 112;
    const cv = document.createElement('canvas');
    cv.width = tw * frames; cv.height = th;
    const ctx = cv.getContext('2d');
    const tmp = document.createElement('canvas');
    tmp.width = 320; tmp.height = 180;
    const tctx = tmp.getContext('2d');
    for (let i = 0; i < frames; i++) {
      (window.SCENES[clip.scene] || window.SCENES.coast)(tctx, 320, 180, clip.srcDur * (i + 0.5) / frames);
      const s = Math.max(tw / 320, th / 180);
      const sw = tw / s, sh = th / s;
      ctx.drawImage(tmp, (320 - sw) / 2, (180 - sh) / 2, sw, sh, i * tw, 0, tw, th);
    }
    const url = cv.toDataURL('image/jpeg', 0.78);
    stripCache.set(clip.scene, url);
    return url;
  }
  function accentRgba(alpha) {
    /* Read live theme tokens so every palette recolours the waveform too. */
    let hex = '#F2C14E';
    let wa = alpha;
    try {
      const cs = getComputedStyle(document.documentElement);
      hex = cs.getPropertyValue('--tape').trim() || hex;
      const wc = cs.getPropertyValue('--wave-color').trim();
      if (/^#?([0-9a-fA-F]{6})$/.test(wc)) hex = wc;
      const wv = parseFloat(cs.getPropertyValue('--wave-alpha'));
      if (!isNaN(wv)) wa = wv;
    } catch (e) {}
    let r = 242, g = 193, b = 78;
    const m = /^#?([0-9a-fA-F]{6})$/.exec(hex);
    if (m) { r = parseInt(m[1].slice(0, 2), 16); g = parseInt(m[1].slice(2, 4), 16); b = parseInt(m[1].slice(4, 6), 16); }
    return 'rgba(' + r + ',' + g + ',' + b + ',' + wa + ')';
  }
  let waveUrl = null;
  function waveFor() {
    if (waveUrl) return waveUrl;
    const W = 1600, H = 80;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d');
    const r = window.rng(777);
    ctx.fillStyle = accentRgba(0.46);
    const bars = 230;
    for (let i = 0; i < bars; i++) {
      const x = (i + 0.5) / bars * W;
      const env = 0.42 + 0.58 * Math.sin(i / bars * Math.PI);
      const amp = (0.16 + 0.84 * Math.pow(r(), 1.5)) * env * (0.5 + 0.5 * Math.abs(Math.sin(i * 0.37) * Math.sin(i * 0.083 + 1.1)));
      const h = Math.max(2, Math.abs(amp) * H * 0.92);
      ctx.fillRect(x - 1.7, (H - h) / 2, 3.4, h);
    }
    waveUrl = cv.toDataURL('image/png');
    return waveUrl;
  }

  /* ════════════════════════════════════════════════════════════════
     History
     ════════════════════════════════════════════════════════════════ */
  function resetHistory(label) {
    timelineHistory = { items: [{ label: label, at: Date.now(), snap: clone(project) }], index: 0 };
  }
  function record(label) {
    const snap = clone(project);
    const cur = timelineHistory.items[timelineHistory.index];
    if (cur && JSON.stringify(cur.snap) === JSON.stringify(snap)) return;
    timelineHistory.items = timelineHistory.items.slice(0, timelineHistory.index + 1);
    timelineHistory.items.push({ label: label, at: Date.now(), snap: snap });
    if (timelineHistory.items.length > 40) timelineHistory.items.shift();
    timelineHistory.index = timelineHistory.items.length - 1;
  }
  function commit(label, fn) {
    closePopover();
    fn();
    record(label);
    validateSelection();
    renderAll();
  }
  function beginGesture() { gestureSnap = true; }
  function endGesture(changed, label) {
    if (!gestureSnap) return;
    gestureSnap = null;
    if (changed) record(label || 'Edited');
  }
  function undo() {
    if (timelineHistory.index <= 0) return;
    timelineHistory.index--;
    restoreCurrent('Undone');
  }
  function redo() {
    if (timelineHistory.index >= timelineHistory.items.length - 1) return;
    timelineHistory.index++;
    restoreCurrent('Redone');
  }
  function restoreCurrent(msg) {
    closePopover();
    if (playing) pause();
    project = clone(timelineHistory.items[timelineHistory.index].snap);
    currentTime = clamp(currentTime, 0, totalDur());
    validateSelection();
    if (inspectorTab !== 'trim' && inspectorTab !== 'speed' && inspectorTab !== 'look' && inspectorTab !== 'sound') inspectorTab = 'trim';
    renderAll();
    if (msg) toast(msg);
  }

  /* ════════════════════════════════════════════════════════════════
     Toast
     ════════════════════════════════════════════════════════════════ */
  function toast(msg, opts) {
    opts = opts || {};
    const root = $('#toastRoot');
    root.innerHTML = '';
    const el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML = '<span>' + esc(msg) + '</span>' + (opts.action ? '<button type="button">' + esc(opts.action) + '</button>' : '');
    root.appendChild(el);
    if (opts.action) {
      const b = el.querySelector('button');
      if (b) b.addEventListener('click', function () { root.innerHTML = ''; clearTimeout(toastTimer); if (opts.onAction) opts.onAction(); });
    }
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.add('out');
      setTimeout(function () { if (el.parentNode === root) root.removeChild(el); }, 190);
    }, opts.ms || 3800);
  }

  /* ════════════════════════════════════════════════════════════════
     Popovers
     ════════════════════════════════════════════════════════════════ */
  function closePopover() {
    if (!activePopover) return;
    try { activePopover.el.remove(); } catch (e) {}
    if (activePopover.anchor && activePopover.anchor.setAttribute) activePopover.anchor.setAttribute('aria-expanded', 'false');
    activePopover = null;
  }
  function openPopover(html, anchor, opts) {
    opts = opts || {};
    closePopover();
    const el = document.createElement('div');
    el.className = 'popover ' + (opts.cls || '');
    el.setAttribute('role', opts.role || 'dialog');
    el.innerHTML = html;
    if (opts.width) el.style.width = opts.width + 'px';
    document.body.appendChild(el);
    const ar = anchor.getBoundingClientRect();
    const pr = el.getBoundingClientRect();
    let left = opts.align === 'right' ? ar.right - pr.width : ar.left;
    let top;
    if (opts.place === 'top') top = ar.top - pr.height - 8;
    else { top = ar.bottom + 6; if (top + pr.height > window.innerHeight - 8) top = Math.max(8, ar.top - pr.height - 6); }
    left = clamp(left, 8, Math.max(8, window.innerWidth - pr.width - 8));
    top = clamp(top, 8, Math.max(8, window.innerHeight - pr.height - 8));
    el.style.left = Math.round(left) + 'px';
    el.style.top = Math.round(top) + 'px';
    activePopover = { el: el, anchor: anchor };
    if (anchor.setAttribute) anchor.setAttribute('aria-expanded', 'true');
    if (opts.onMount) opts.onMount(el);
    return el;
  }
  document.addEventListener('pointerdown', function (e) {
    if (!activePopover) return;
    if (activePopover.el.contains(e.target)) return;
    if (activePopover.anchor && (activePopover.anchor === e.target || activePopover.anchor.contains(e.target))) return;
    closePopover();
  }, true);

  /* ════════════════════════════════════════════════════════════════
     Viewer
     ════════════════════════════════════════════════════════════════ */
  function sizeFrame() {
    const stage = $('#stage'), frame = $('#frame');
    if (!stage || !frame) return;
    const W = stage.clientWidth, H = stage.clientHeight;
    if (!W || !H) return;
    const r = RATIOS[project.ratio] || RATIOS['16:9'];
    const ar = r.w / r.h;
    const maxW = Math.max(160, W - 76), maxH = Math.max(120, H - 78);
    let fw = maxW, fh = fw / ar;
    if (fh > maxH) { fh = maxH; fw = fh * ar; }
    frame.style.width = Math.round(fw) + 'px';
    frame.style.height = Math.round(fh) + 'px';
    const g = $('#ratioGlyph');
    if (g) {
      if (r.w >= r.h) { g.style.width = '14px'; g.style.height = Math.max(7, Math.round(14 * r.h / r.w)) + 'px'; }
      else { g.style.height = '14px'; g.style.width = Math.max(7, Math.round(14 * r.w / r.h)) + 'px'; }
    }
  }

  function drawViewer() {
    const cv = $('#viewCanvas');
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!project.clips.length) { ctx.clearRect(0, 0, cv.width, cv.height); return; }
    const q = project.previewQuality === 'draft' ? 0.5 : 1;
    const W = Math.round(1280 * q), H = Math.round(720 * q);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const m = activeAt(currentTime);
    if (!m) return;
    const c = m.clip;
    const local = clamp(currentTime - m.start, 0, m.dur);
    const srcT = clamp(c.in + local * c.speed, 0, c.srcDur);
    (window.SCENES[c.scene] || window.SCENES.coast)(ctx, W, H, srcT);

    const L = comparing ? LOOK_PRESETS['Original'] : c.look;
    cv.style.filter = comparing ? 'none' : cssFilter(L);
    const vg = $('#vignette');
    vg.style.opacity = comparing ? '0' : String(clamp((L.vignette || 0) * 2.2, 0, 0.9)).slice(0, 5);

    const veil = $('#fadeVeil');
    let vo = 0;
    if (!comparing && c.transition && (c.transition === 'crossfade' || c.transition === 'fadeblack') && local < 0.6) {
      vo = (1 - local / 0.6) * (c.transition === 'fadeblack' ? 0.96 : 0.7);
    }
    veil.style.opacity = vo.toFixed(3);
  }

  function refreshOverlays() {
    const frame = $('#frame');
    const empty = project.clips.length === 0;
    const ov = $('#overlayText');
    const t = project.text;
    if (t && !empty && currentTime >= t.start && currentTime <= t.end) {
      ov.hidden = false;
      if (ov.textContent !== t.text) ov.textContent = t.text;
      ov.dataset.style = t.style;
      ov.style.color = t.color;
      ov.style.left = (t.x * 100).toFixed(2) + '%';
      ov.style.top = (t.y * 100).toFixed(2) + '%';
      const fw = frame.clientWidth || 640;
      ov.style.fontSize = Math.max(9, t.size * fw / 1280).toFixed(1) + 'px';
    } else {
      ov.hidden = true;
    }

    const cap = $('#captionOverlay');
    if (project.captions && !empty) {
      let cue = null;
      for (const q of project.captions.cues) { if (currentTime >= q.start && currentTime <= q.end) { cue = q; break; } }
      const key = cue ? (cue.text + '|' + (project.captions.style || 'Clean')) : '';
      if (cap.dataset.key !== key) {
        cap.dataset.key = key;
        cap.dataset.style = project.captions.style || 'Clean';
        cap.innerHTML = cue ? '<span class="cap-line">' + esc(cue.text) + '</span>' : '';
      }
    } else if (cap.dataset.key !== '') {
      cap.dataset.key = '';
      cap.innerHTML = '';
    }
  }

  function renderViewer() {
    const empty = project.clips.length === 0;
    $('#frameEmpty').hidden = !empty;
    $('#viewCanvas').style.visibility = empty ? 'hidden' : 'visible';
    $('#compareBtn').style.display = empty ? 'none' : '';
    const foot = document.querySelector('.stage-foot');
    if (foot) foot.style.display = empty ? 'none' : '';
    $('#ratioLabel').textContent = project.ratio;
    const product = RATIOS[project.ratio] || RATIOS['16:9'];
    $('#ratioChip').title = 'Project canvas: ' + product.res;
    sizeFrame();
    if (empty) $('#overlayText').hidden = true;
    drawViewer();
    refreshOverlays();
  }

  function refreshPlayback() {
    const total = totalDur();
    const ph = $('#playhead');
    if (ph) ph.style.left = (54 + currentTime * pxPerSec).toFixed(1) + 'px';
    $('#tcNow').textContent = fmtTC(Math.min(currentTime, total));
    if (project.clips.length) { drawViewer(); refreshOverlays(); }
  }

  function play() {
    if (!project.clips.length) { toast('Add a clip first'); return; }
    if (playing) return;
    if (currentTime >= totalDur() - 0.02) currentTime = 0;
    playing = true;
    lastTs = 0;
    updatePlayUI();
    rafId = requestAnimationFrame(tick);
  }
  function pause() {
    if (!playing) { updatePlayUI(); return; }
    playing = false;
    cancelAnimationFrame(rafId);
    updatePlayUI();
  }
  function tick(ts) {
    if (!playing) return;
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.1, (ts - lastTs) / 1000);
    lastTs = ts;
    const total = totalDur();
    currentTime += dt;
    if (currentTime >= total) { currentTime = total; refreshPlayback(); pause(); return; }
    refreshPlayback();
    rafId = requestAnimationFrame(tick);
  }
  function togglePlay() { if (playing) pause(); else play(); }
  function updatePlayUI() {
    const icon = $('#playBtn .ic-play'), pauseIco = $('#playBtn .ic-pause');
    if (icon) icon.hidden = playing;
    if (pauseIco) pauseIco.hidden = !playing;
    const btn = $('#playBtn');
    if (btn) {
      btn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
      btn.title = playing ? 'Pause (Space)' : 'Play (Space)';
    }
  }
  function refreshCompareUI() {
    const b = $('#compareBtn');
    if (b) { b.classList.toggle('on', comparing); const s = b.querySelector('span'); if (s) s.textContent = comparing ? 'Original' : 'Hold to compare'; }
  }
  function stepFrame(dir) {
    pause();
    currentTime = clamp(currentTime + dir / FPS, 0, totalDur());
    refreshPlayback();
  }
  function jumpCut(dir) {
    pause();
    const { map, total } = layout();
    const cuts = [0];
    map.forEach(m => cuts.push(m.end));
    if (!cuts.length) return;
    if (dir < 0) {
      const prev = cuts.filter(c => c < currentTime - 0.05);
      currentTime = prev.length ? prev[prev.length - 1] : 0;
    } else {
      const next = cuts.find(c => c > currentTime + 0.05);
      currentTime = next != null ? next : total;
    }
    refreshPlayback();
  }

  /* ════════════════════════════════════════════════════════════════
     Library
     ════════════════════════════════════════════════════════════════ */
  function renderLibrary() {
    const root = $('#library');
    const mediaCards = SAMPLE_MEDIA.map(function (m) {
      return '<div class="media-card">' +
        '<div class="media-thumb"><img src="' + thumbFor(m.scene, 2.4, 320, 200) + '" alt="">' +
        '<button type="button" class="media-add" data-add="' + m.key + '" title="Add ' + esc(m.name) + ' to the cut" aria-label="Add ' + esc(m.name) + ' to the cut">+</button></div>' +
        '<div class="media-name" title="' + esc(m.name) + '">' + esc(m.name) + '</div>' +
        '<div class="media-sub"><span>' + esc(m.meta) + '</span></div>' +
        '</div>';
    }).join('');

    const captionsHint = captionBusy ? 'Listening…' : (project.captions ? project.captions.cues.length + ' lines' : 'Local');

    root.innerHTML =
      '<div class="lib-head"><span class="eyebrow">Media</span><button type="button" class="lib-add" data-action="fake-import" title="Import footage (prototype)">+ Import</button></div>' +
      '<div class="media-grid">' + mediaCards + '</div>' +

      '<div class="lib-head"><span class="eyebrow">Text &amp; captions</span></div>' +
      '<button type="button" class="lib-row" data-action="add-text">' +
        '<span class="row-ico"><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2.5 3h9M7 3v8.5M5 11.5h4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></span>' +
        '<span>Add text</span><span class="row-hint">T</span></button>' +
      '<button type="button" class="lib-row ' + (captionBusy ? 'running' : '') + '" data-action="gen-captions" ' + (captionBusy ? 'disabled' : '') + '>' +
        '<span class="row-ico"><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><rect x="1.5" y="3" width="11" height="8" rx="2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M4 6h6M4 8.2h4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg></span>' +
        '<span>' + (project.captions ? 'Regenerate captions' : 'Generate captions') + '</span><span class="row-hint">' + captionsHint + '</span></button>' +

      '<div class="lib-head" style="margin-top:20px"><span class="eyebrow">Audio</span></div>' +
      '<div class="media-card audio" data-action="select-music" role="button" tabindex="0" title="Edit the music">' +
        '<div class="media-thumb" style="background-image:url(\'' + waveFor() + '\');background-size:100% 60%;background-repeat:no-repeat;background-position:center;cursor:pointer"></div>' +
        '<div class="media-name">music-bed.mp3</div>' +
        '<div class="media-sub"><span>0:34 · loop</span><span>' + Math.round(project.sound.musicVol * 100) + '%</span></div>' +
      '</div>' +

      '<p class="lib-tip">Everything stays on this computer. A project is just a folder — the media, your cut, and the exports.</p>';
  }

  /* ════════════════════════════════════════════════════════════════
     Timeline
     ════════════════════════════════════════════════════════════════ */
  function tickLabel(t) {
    const m = Math.floor(t / 60);
    const s = t - m * 60;
    if (Math.abs(s - Math.round(s)) > 0.01) return t.toFixed(1) + 's';
    return m + ':' + String(Math.round(s)).padStart(2, '0');
  }

  function renderTimeline() {
    const content = $('#tlContent'), scroll = $('#tlScroll');
    if (!content || !scroll) return;
    const L = layout();
    const total = L.total;
    const avail = Math.max(260, scroll.clientWidth - 54 - 22);
    const fit = avail / Math.max(total, 0.5);
    pxPerSec = ppsOverride != null ? ppsOverride : fit * zoom;
    const laneW = Math.max(total * pxPerSec, avail) + 14;
    const W = 54 + laneW;

    /* ruler */
    const steps = [0.5, 1, 2, 5, 10, 15, 30, 60, 120];
    let step = steps.find(s => s * pxPerSec >= 62) || 120;
    let ticks = '';
    const span = Math.max(total, 0);
    for (let t = 0; t <= span + 0.0001; t += step / 2) {
      const major = Math.abs(t / step - Math.round(t / step)) < 1e-6;
      ticks += '<span class="tick ' + (major ? 'major' : '') + '" style="left:' + (t * pxPerSec).toFixed(1) + 'px"></span>';
      if (major) ticks += '<span class="tick-label" style="left:' + (t * pxPerSec).toFixed(1) + 'px">' + tickLabel(t) + '</span>';
    }

    /* video clips */
    let clipsHtml = '';
    if (!L.map.length) {
      clipsHtml = '<span class="lane-ghost" style="left:14px">Your cut appears here — add a clip from the media shelf, or press “Use the sample clip”.</span>';
    }
    L.map.forEach(function (m) {
      const c = m.clip;
      const x = m.start * pxPerSec;
      const w = Math.max(2, m.dur * pxPerSec);
      const sel = selection.type === 'clip' && selection.id === c.id;
      const compact = w < 92;
      const badgeSpeed = c.speed !== 1 ? '<span class="badge tape">' + c.speed + '×</span>' : '';
      const dot = lookChanged(c.look) ? '<span class="look-dot" title="Look: ' + esc(c.look.preset) + '"></span>' : '';
      clipsHtml += '<div class="clip ' + (sel ? 'selected' : '') + '" data-clip="' + c.id + '" tabindex="0" role="button" ' +
        'aria-label="' + esc(c.name) + ', ' + fmtDur(m.dur) + (sel ? ', selected' : '') + '" ' +
        'style="left:' + x.toFixed(1) + 'px;width:' + Math.max(6, w - 2).toFixed(1) + 'px;background-image:url(\'' + stripFor(c) + '\')">' +
        '<span class="clip-shade"></span>' +
        (compact ? '' : '<div class="clip-meta"><span class="clip-name">' + esc(c.name) + '</span><span class="clip-dur">' + fmtDur(m.dur) + '</span><span class="clip-badges">' + badgeSpeed + dot + '</span></div>') +
        '<div class="trim left" data-trim="left" title="Drag to trim the start"></div>' +
        '<div class="trim right" data-trim="right" title="Drag to trim the end"></div>' +
        '</div>';
      if (m.start > 0) {
        const has = !!c.transition;
        const label = has ? TRANS_LABEL[c.transition] || 'Transition' : '';
        clipsHtml += '<button type="button" class="gap-chip ' + (has ? 'on' : '') + '" data-gap="' + c.id + '" style="left:' + x.toFixed(1) + 'px" ' +
          'title="' + (has ? esc(label) + ' — click to change' : 'Add a transition here') + '" ' +
          'aria-label="' + (has ? 'Transition: ' + esc(label) : 'Add a transition') + '">' +
          (has ? '<span class="gap-dot"></span>' : '+') + '</button>';
      }
    });

    /* audio */
    let audioHtml;
    if (total > 0) {
      const msel = selection.type === 'music';
      audioHtml = '<div class="music ' + (msel ? 'selected' : '') + '" data-select="music" tabindex="0" role="button" ' +
        'aria-label="Music: music-bed.mp3, volume ' + Math.round(project.sound.musicVol * 100) + '%" ' +
        'title="music-bed.mp3 — click to edit" ' +
        'style="width:' + Math.max(40, total * pxPerSec).toFixed(1) + 'px;background-image:url(\'' + waveFor() + '\')">' +
        '<div class="music-meta"><span>music-bed.mp3</span><span class="badge">' + Math.round(project.sound.musicVol * 100) + '%' + (project.sound.ducking ? ' · dipped' : '') + '</span></div>' +
        '</div>';
    } else {
      audioHtml = '<span class="lane-ghost" style="left:14px">Music trims itself to the length of your cut</span>';
    }

    /* text + captions */
    let textHtml;
    if (project.text) {
      const t = project.text;
      const x = clamp(t.start, 0, Math.max(total, 0)) * pxPerSec;
      const w = Math.max(28, (Math.min(t.end, Math.max(total, t.end)) - t.start) * pxPerSec);
      const sel = selection.type === 'text';
      textHtml = '<div class="txt-block ' + (sel ? 'selected' : '') + '" data-select="text" tabindex="0" role="button" ' +
        'style="left:' + x.toFixed(1) + 'px;width:' + w.toFixed(1) + 'px" title="Text overlay — click to edit" ' +
        'aria-label="Text overlay: ' + esc(t.text) + '">' +
        '<svg width="11" height="11" viewBox="0 0 14 14" aria-hidden="true"><path d="M2.5 3h9M7 3v8.5M5 11.5h4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>' +
        '<span style="overflow:hidden;text-overflow:ellipsis">' + esc(t.text) + '</span></div>';
    } else {
      textHtml = '<span class="lane-ghost" style="left:14px">Text overlays and captions live here</span>';
    }

    let capRow = '';
    if (project.captions) {
      const cs = selection.type === 'caption';
      const blocks = project.captions.cues.map(function (q, i) {
        return '<div class="cap-block ' + (cs ? 'on selected' : '') + '" data-select="caption" tabindex="0" role="button" ' +
          'style="left:' + (q.start * pxPerSec).toFixed(1) + 'px;width:' + Math.max(18, (q.end - q.start) * pxPerSec).toFixed(1) + 'px" ' +
          'title="' + esc(q.text) + '">' + esc(q.text) + '</div>';
      }).join('');
      capRow = '<div class="tl-row text"><div class="tl-head">C1</div><div class="tl-lane" style="width:' + laneW + 'px">' + blocks + '</div></div>';
    }

    content.style.width = W + 'px';
    content.innerHTML =
      '<div class="tl-row ruler"><div class="tl-head">TIME</div><div class="tl-lane ruler-lane" style="width:' + laneW + 'px">' + ticks + '</div></div>' +
      '<div class="tl-row video"><div class="tl-head">V1</div><div class="tl-lane video" style="width:' + laneW + 'px">' + clipsHtml + '</div></div>' +
      '<div class="tl-row audio"><div class="tl-head">A1</div><div class="tl-lane audio" style="width:' + laneW + 'px">' + audioHtml + '</div></div>' +
      '<div class="tl-row text"><div class="tl-head">T1</div><div class="tl-lane text" style="width:' + laneW + 'px">' + textHtml + '</div></div>' +
      capRow +
      '<div class="playhead" id="playhead" style="left:' + (54 + currentTime * pxPerSec).toFixed(1) + 'px"></div>';

    $('#tcTotal').textContent = ' / ' + fmtTC(total);
    $('#tcNow').textContent = fmtTC(Math.min(currentTime, total));
    $('#splitBtn').disabled = !project.clips.length;
    document.documentElement.style.setProperty('--tl-h', project.captions ? '272px' : '232px');
  }

  function startScrub(e, ruler) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    pause();
    const rect = ruler.getBoundingClientRect();
    function setFromX(x) {
      currentTime = clamp((x - rect.left) / pxPerSec, 0, totalDur());
      refreshPlayback();
    }
    setFromX(e.clientX);
    function move(ev) { setFromX(ev.clientX); }
    function up() { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); }
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  function startTrim(e, clipId, side) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    e.stopPropagation();
    const c = getClip(clipId);
    if (!c) return;
    pause();
    if (selection.type !== 'clip' || selection.id !== clipId) { selectClip(clipId); }
    const cNow = getClip(clipId);
    const startX = e.clientX, in0 = cNow.in, out0 = cNow.out;
    ppsOverride = pxPerSec;
    beginGesture();
    let changed = false;
    function move(ev) {
      const dx = ev.clientX - startX;
      const dSec = dx / ppsOverride * cNow.speed;
      if (side === 'left') cNow.in = clamp(in0 + dSec, 0, cNow.out - 0.3);
      else cNow.out = clamp(out0 + dSec, cNow.in + 0.3, cNow.srcDur);
      if (Math.abs(cNow.in - in0) > 0.001 || Math.abs(cNow.out - out0) > 0.001) changed = true;
      currentTime = clamp(currentTime, 0, totalDur());
      ppsOverride = ppsOverride || pxPerSec;
      renderTimeline();
      drawViewer();
      refreshOverlays();
      updateStatusChrome();
      updateCost();
    }
    function up() {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      ppsOverride = null;
      endGesture(changed, 'Trimmed a shot');
      renderAll();
    }
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  function startClipPointer(e, id) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    const c = getClip(id);
    if (!c) return;
    const startX = e.clientX, startY = e.clientY;
    pause();
    selectClip(id);
    let moved = false;
    let dragging = false;
    function move(ev) {
      if (!moved && Math.abs(ev.clientX - startX) > 7) {
        moved = true;
        beginGesture();
        const el = document.querySelector('.clip[data-clip="' + id + '"]');
        if (el) { el.classList.add('dragging'); dragging = true; }
      }
    }
    function up(ev) {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (!moved) return;
      const lane = document.querySelector('.tl-lane.video');
      if (!lane) { endGesture(false); return; }
      const lr = lane.getBoundingClientRect();
      const px = ev.clientX - lr.left;
      const map = layout().map;
      let idx = map.length;
      for (let i = 0; i < map.length; i++) {
        if (px < (map[i].start + map[i].end) / 2 * pxPerSec) { idx = i; break; }
      }
      const from = project.clips.findIndex(x => x.id === id);
      let to = idx;
      if (from < to) to--;
      to = clamp(to, 0, project.clips.length - 1);
      if (to !== from) {
        const item = project.clips.splice(from, 1)[0];
        project.clips.splice(to, 0, item);
        endGesture(true, 'Reordered shots');
      } else {
        endGesture(false);
      }
      renderAll();
    }
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  /* ════════════════════════════════════════════════════════════════
     Inspector
     ════════════════════════════════════════════════════════════════ */
  function liveText(key, v) {
    if (key === 'speed') return Number(v).toFixed(2) + '×';
    if (key.indexOf('look:') === 0) {
      const p = key.slice(5);
      if (p === 'vignette') return Math.round(v * 100) + '%';
      return signedPct(v);
    }
    if (key.indexOf('sound:') === 0) return Math.round(v * 100) + '%';
    if (key === 'text:size') return Math.round(v) + ' px';
    return String(v);
  }
  function sliderRow(label, key, min, max, step, value) {
    const pct = clamp((value - min) / (max - min), 0, 1) * 100;
    return '<div class="field">' +
      '<div class="field-top"><span class="field-label">' + esc(label) + '</span><span class="field-val" data-for="' + key + '">' + liveText(key, value) + '</span></div>' +
      '<input type="range" data-live="' + key + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + value + '" style="--p:' + pct.toFixed(1) + '%" aria-label="' + esc(label) + '">' +
      '</div>';
  }

  function tabBar(tabs, active) {
    return '<div class="tabs" role="tablist" aria-label="Shot settings">' +
      tabs.map(function (t) {
        const on = t[0] === active;
        return '<button type="button" role="tab" aria-selected="' + on + '" class="' + (on ? 'on' : '') + '" data-tab="' + t[0] + '">' + t[1] + '</button>';
      }).join('') + '</div>';
  }

  function soundControls() {
    const s = project.sound;
    return '<div class="sec"><div class="sec-title">This shot</div>' +
      sliderRow('Original volume', 'sound:originalVol', 0, 1, 0.01, s.originalVol) + '</div>' +
      '<div class="sec"><div class="sec-title">Music</div>' +
      sliderRow('Music volume', 'sound:musicVol', 0, 1, 0.01, s.musicVol) + '</div>' +
      '<div class="sec">' +
        '<label class="check"><input type="checkbox" data-check="ducking" ' + (s.ducking ? 'checked' : '') + '><span>Lower music under voices<small>The music dips on its own whenever someone is speaking.</small></span></label>' +
        '<label class="check" style="margin-top:12px"><input type="checkbox" data-check="normalize" ' + (s.normalize ? 'checked' : '') + '><span>Match loudness<small>Turns every part up or down to the same comfortable level.</small></span></label>' +
      '</div>' +
      '<p class="sec-note">Music is cut to the length of your edit.</p>';
  }

  function trimTab(c) {
    return '<div class="sec">' +
      '<div class="trim-readout">' +
        '<div class="trim-cell"><div class="k">Starts at</div><div class="v">' + fmtTC(c.in) + '</div></div>' +
        '<div class="trim-cell"><div class="k">Ends at</div><div class="v">' + fmtTC(c.out) + '</div></div>' +
      '</div>' +
      '<div class="trim-readout">' +
        '<div class="trim-cell"><div class="k">On the cut</div><div class="v">' + fmtDur(clipDur(c)) + '</div></div>' +
        '<div class="trim-cell"><div class="k">Source</div><div class="v">' + fmtDur(c.srcDur) + '</div></div>' +
      '</div>' +
      '</div>' +
      '<div class="sec"><div class="sec-title">Trim at the playhead</div>' +
        '<div class="btn-row">' +
          '<button type="button" class="btn-secondary btn-sm" data-action="set-in">Start here</button>' +
          '<button type="button" class="btn-secondary btn-sm" data-action="set-out">End here</button>' +
        '</div>' +
        '<p class="sec-note">Or drag either edge of the shot on the timeline. <kbd>I</kbd> and <kbd>O</kbd> do the same from the keyboard.</p>' +
      '</div>' +
      '<div class="sec"><div class="sec-title">Cut it in two</div>' +
        '<button type="button" class="btn-secondary btn-block" data-action="split">Split at playhead <kbd>S</kbd></button>' +
      '</div>' +
      '<div class="sec"><button type="button" class="btn-danger btn-block" data-action="delete-selection">Remove shot</button></div>';
  }

  function speedTab(c) {
    const presets = [0.5, 1, 1.5, 2];
    return '<p class="sec-sentence">Speed makes the shot shorter or longer — the cut, and its sound, follow.</p>' +
      '<div class="sec"><div class="sec-title">Speed</div>' +
        '<div class="seg" role="group" aria-label="Speed presets">' +
        presets.map(function (v) {
          const on = Math.abs(c.speed - v) < 0.001;
          return '<button type="button" data-action="speed-preset" data-val="' + v + '" class="' + (on ? 'on' : '') + '">' + v + '×</button>';
        }).join('') +
        '</div></div>' +
      sliderRow('Fine tune', 'speed', 0.25, 4, 0.05, c.speed) +
      '<div class="field" style="margin-top:6px"><label class="check"><input type="checkbox" data-check="pitch" ' + (c.pitch ? 'checked' : '') + '><span>Keep the sound natural<small>Pitch-corrected audio — best for people talking.</small></span></label></div>';
  }

  function lookTab(c) {
    const L = c.look;
    const strip = LOOK_ORDER.map(function (name) {
      const p = LOOK_PRESETS[name];
      const on = name === L.preset;
      return '<button type="button" class="preset ' + (on ? 'on' : '') + '" data-preset="' + esc(name) + '" aria-pressed="' + on + '" title="' + esc(name) + '">' +
        '<span class="preset-thumb"><img src="' + thumbFor('coast', 3.4, 164, 104) + '" alt="" style="filter:' + cssFilter(p) + '"></span>' +
        '<span class="preset-name">' + esc(name) + '</span></button>';
    }).join('');
    return '<div class="sec">' +
        '<div class="sec-title">Presets <button type="button" class="btn-quiet btn-sm" data-action="reset-look">Reset</button></div>' +
        '<div class="preset-strip" role="group" aria-label="Look presets">' + strip + '</div>' +
        '<div class="seg" role="group" aria-label="Apply look to">' +
          '<button type="button" data-scope="clip" class="' + (lookScope === 'clip' ? 'on' : '') + '">This shot</button>' +
          '<button type="button" data-scope="all" class="' + (lookScope === 'all' ? 'on' : '') + '">All shots</button>' +
        '</div>' +
      '</div>' +
      '<div class="sec"><div class="sec-title">Fine tune</div>' +
        sliderRow('Exposure', 'look:exposure', -0.3, 0.3, 0.01, L.exposure) +
        sliderRow('Contrast', 'look:contrast', -0.3, 0.3, 0.01, L.contrast) +
        sliderRow('Saturation', 'look:saturation', -0.3, 0.3, 0.01, L.saturation) +
        sliderRow('Warmth', 'look:warmth', -0.4, 0.4, 0.01, L.warmth) +
        sliderRow('Vignette', 'look:vignette', 0, 0.5, 0.01, L.vignette) +
      '</div>' +
      '<p class="sec-note">Hold <kbd>\\</kbd> — or the button above the frame — to see the original.</p>';
  }

  function clipInspector(c) {
    const idx = project.clips.findIndex(x => x.id === c.id);
    const tabs = [['trim', 'Trim'], ['speed', 'Speed'], ['look', 'Look'], ['sound', 'Sound']];
    if (!tabs.some(t => t[0] === inspectorTab)) inspectorTab = 'look';
    let body = '';
    if (inspectorTab === 'trim') body = trimTab(c);
    else if (inspectorTab === 'speed') body = speedTab(c);
    else if (inspectorTab === 'look') body = lookTab(c);
    else body = soundControls();
    return '<div class="insp-head"><div class="insp-eyebrow">Shot ' + (idx + 1) + ' of ' + project.clips.length + '</div>' +
      '<div class="insp-title" title="' + esc(c.name) + '">' + esc(c.name) + '</div></div>' +
      tabBar(tabs, inspectorTab) +
      '<div class="insp-body">' + body + '</div>';
  }

  function textInspector() {
    const t = project.text;
    return '<div class="insp-head"><div class="insp-eyebrow">Text overlay</div>' +
      '<div class="insp-title">' + esc(t.text || 'Text') + '</div></div>' +
      '<div class="insp-body">' +
      '<div class="sec"><div class="sec-title">Words</div>' +
        '<textarea class="text-input" data-text-content rows="2" maxlength="90" aria-label="Text content">' + esc(t.text) + '</textarea>' +
      '</div>' +
      '<div class="sec"><div class="sec-title">Style</div>' +
        '<div class="seg" role="group" aria-label="Text style">' +
        TEXT_STYLES.map(function (s) { return '<button type="button" data-action="text-style" data-val="' + s + '" class="' + (t.style === s ? 'on' : '') + '">' + s + '</button>'; }).join('') +
        '</div></div>' +
      sliderRow('Size', 'text:size', 20, 96, 1, t.size) +
      '<div class="field"><div class="field-top"><span class="field-label">Color</span></div>' +
        '<div class="swatches">' +
        TEXT_COLORS.map(function (col) {
          const on = (t.color || '').toLowerCase() === col.toLowerCase();
          return '<button type="button" class="swatch ' + (on ? 'on' : '') + '" data-action="text-color" data-val="' + col + '" style="background:' + col + '" aria-label="Color ' + col + '" aria-pressed="' + on + '"></button>';
        }).join('') +
        '</div></div>' +
      '<div class="sec"><div class="sec-title">On screen</div>' +
        '<div class="trim-readout">' +
          '<div class="trim-cell"><div class="k">From</div><div class="v">' + fmtTC(t.start) + '</div></div>' +
          '<div class="trim-cell"><div class="k">To</div><div class="v">' + fmtTC(t.end) + '</div></div>' +
        '</div>' +
        '<p class="sec-note">Drag the words on the frame to place them. The block on the T1 track shows when they appear.</p>' +
      '</div>' +
      '<button type="button" class="btn-danger btn-block" data-action="delete-text">Remove text</button>' +
      '</div>';
  }

  function captionsInspector() {
    const cap = project.captions;
    return '<div class="insp-head"><div class="insp-eyebrow">Captions</div>' +
      '<div class="insp-title">Auto captions · ' + cap.cues.length + ' lines</div></div>' +
      '<div class="insp-body">' +
      '<div class="sec"><div class="sec-title">Caption style</div>' +
        '<div class="cap-styles" role="group" aria-label="Caption styles">' +
        CAP_STYLES.map(function (s) {
          const on = (cap.style || 'Clean') === s;
          return '<button type="button" class="preset ' + (on ? 'on' : '') + '" data-capstyle="' + s + '" aria-pressed="' + on + '">' +
            '<span class="preset-thumb cap-prev" data-style="' + s + '"><span>Aa</span></span>' +
            '<span class="preset-name">' + s + '</span></button>';
        }).join('') +
        '</div></div>' +
      '<div class="sec"><div class="sec-title">Lines</div>' +
        cap.cues.map(function (q, i) {
          return '<div class="cue-row"><span class="cue-time">' + fmtTC(q.start) + '</span>' +
            '<input class="text-input" data-cue="' + i + '" value="' + esc(q.text) + '" aria-label="Caption ' + (i + 1) + '"></div>';
        }).join('') +
      '</div>' +
      '<div class="btn-row"><button type="button" class="btn-secondary btn-sm" data-action="gen-captions">Regenerate</button>' +
      '<button type="button" class="btn-danger btn-sm" data-action="clear-captions">Clear captions</button></div>' +
      '<p class="sec-note">Generated on this computer. Nothing was uploaded.</p>' +
      '</div>';
  }

  function musicInspector() {
    return '<div class="insp-head"><div class="insp-eyebrow">Music</div>' +
      '<div class="insp-title">music-bed.mp3</div></div>' +
      '<div class="insp-body">' +
        '<div class="sec"><div class="sec-title">Music</div>' +
        sliderRow('Music volume', 'sound:musicVol', 0, 1, 0.01, project.sound.musicVol) + '</div>' +
        '<div class="sec">' +
          '<label class="check"><input type="checkbox" data-check="ducking" ' + (project.sound.ducking ? 'checked' : '') + '><span>Lower music under voices<small>The music dips on its own whenever someone is speaking.</small></span></label>' +
          '<label class="check" style="margin-top:12px"><input type="checkbox" data-check="normalize" ' + (project.sound.normalize ? 'checked' : '') + '><span>Match loudness<small>Turns every part up or down to the same comfortable level.</small></span></label>' +
        '</div>' +
        '<p class="sec-note">Music is cut to the length of your edit — change the cut and the music follows.</p>' +
      '</div>';
  }

  function projectInspector() {
    const total = totalDur();
    const ratios = RATIO_ORDER.map(function (r) {
      const on = project.ratio === r;
      return '<button type="button" data-action="set-ratio" data-val="' + r + '" class="' + (on ? 'on' : '') + '" aria-pressed="' + on + '">' +
        '<span>' + r + '</span><small>' + RATIOS[r].res + '</small></button>';
    }).join('');
    const has = project.clips.length > 0;
    return '<div class="insp-head"><div class="insp-eyebrow">Project</div><div class="insp-title">' + esc(project.name) + '</div></div>' +
      '<div class="insp-body">' +
      '<p class="sec-sentence">' + (has ? 'Select a shot on the timeline to trim, look or sound it.' : 'Nothing here yet. Add a clip from the shelf, or press “Use the sample clip” on the frame.') + '</p>' +
      '<div class="sec"><div class="sec-title">Canvas</div><div class="ratio-grid">' + ratios + '</div>' +
        '<p class="sec-note">Every shot is re-framed to this shape — center crop by default.</p></div>' +
      '<div class="sec"><div class="sec-title">The cut</div>' +
        '<div class="trim-readout">' +
          '<div class="trim-cell"><div class="k">Length</div><div class="v">' + fmtTC(total) + '</div></div>' +
          '<div class="trim-cell"><div class="k">Shots</div><div class="v">' + project.clips.length + '</div></div>' +
          '<div class="trim-cell"><div class="k">Frame rate</div><div class="v">30 fps</div></div>' +
          '<div class="trim-cell"><div class="k">Music</div><div class="v">' + (has ? 'music-bed.mp3' : '—') + '</div></div>' +
        '</div></div>' +
      '<div class="sec"><div class="sec-title">Get around</div>' +
        '<div class="tip-card"><strong>The whole app is a few keys.</strong>' +
        '<div class="keys">' +
          '<span class="key-pair"><kbd>Space</kbd> play</span>' +
          '<span class="key-pair"><kbd>S</kbd> split</span>' +
          '<span class="key-pair"><kbd>\\</kbd> compare</span>' +
          '<span class="key-pair"><kbd>?</kbd> all shortcuts</span>' +
        '</div></div></div>' +
      '</div>';
  }

  function renderInspector() {
    const root = $('#inspector');
    if (selection.type === 'clip') {
      const c = getSelectedClip();
      if (c) { root.innerHTML = clipInspector(c); return; }
    }
    if (selection.type === 'text' && project.text) { root.innerHTML = textInspector(); return; }
    if (selection.type === 'caption' && project.captions) { root.innerHTML = captionsInspector(); return; }
    if (selection.type === 'music') { root.innerHTML = musicInspector(); return; }
    root.innerHTML = projectInspector();
  }

  /* ════════════════════════════════════════════════════════════════
     Top bar + status bar
     ════════════════════════════════════════════════════════════════ */
  function updateStatusChrome() {
    const total = totalDur();
    const shots = project.clips.length;
    $('#statusPath').textContent = 'Saved · ~/Roughcut/' + slug(project.name);
    $('#statusInfo').textContent = shots ? shots + ' shot' + (shots > 1 ? 's' : '') + ' · ' + fmtTC(total) + ' · ' + project.ratio : 'No clips yet';
    $('#projectName').textContent = project.name;
    $('#undoBtn').disabled = timelineHistory.index <= 0;
    $('#redoBtn').disabled = timelineHistory.index >= timelineHistory.items.length - 1;
    $('#exportBtn').disabled = !shots;
  }

  /* ════════════════════════════════════════════════════════════════
     Export math
     ════════════════════════════════════════════════════════════════ */
  function encodeReasons() {
    const reasons = [];
    const looks = project.clips.filter(c => lookChanged(c.look)).length;
    if (looks) reasons.push('Look on ' + looks + ' shot' + (looks > 1 ? 's' : ''));
    const speeds = project.clips.filter(c => Math.abs(c.speed - 1) > 0.001).length;
    if (speeds) reasons.push('Speed change');
    const tr = project.clips.filter(c => c.transition).length;
    if (tr) reasons.push(tr === 1 ? 'Transition' : 'Transitions');
    if (project.text) reasons.push('Text overlay');
    if (project.captions) reasons.push('Captions');
    if (project.ratioChanged) reasons.push('New canvas shape');
    return reasons;
  }
  function fastAvailable() { return project.clips.length > 0 && encodeReasons().length === 0; }
  function exportPreset(id) { return EXPORT_PRESETS.find(p => p.id === id) || EXPORT_PRESETS[0]; }
  function exportSeconds(presetId) {
    const total = totalDur();
    if (!total || !project.clips.length) return 0;
    const p = exportPreset(presetId);
    if (fastAvailable() && p.id === 'mp4-1080') return total * 0.12 + 1.2;
    const reasons = encodeReasons();
    const effort = 1.0 + 0.055 * reasons.length + (reasons.some(r => r.indexOf('Look') === 0) ? 0.05 : 0);
    return total * 1.15 * effort * p.factor;
  }
  function updateCost() {
    const el = $('#costLabel');
    if (!el) return;
    if (!project.clips.length) { el.textContent = ''; el.title = ''; return; }
    const secs = exportSeconds(project.outputPreset);
    el.textContent = '≈ ' + fmtEst(secs);
    el.title = 'Estimated export time for ' + exportPreset(project.outputPreset).title;
  }
  function outRes(presetId) {
    const r = RATIOS[project.ratio] || RATIOS['16:9'];
    if (presetId === 'mp3') return '192 kbps · stereo';
    if (presetId === 'gif') return '480 px wide · 12 fps';
    if (presetId === 'mp4-720') {
      if (r.w >= r.h) return '1280×720';
      if (r.w === r.h) return '720×720';
      return project.ratio === '4:5' ? '720×900' : '720×1280';
    }
    return r.res;
  }
  function sizeLabel(presetId) {
    const total = totalDur();
    const p = exportPreset(presetId);
    return Math.max(1, Math.round(total * 1.15 * p.sizeFactor)) + ' MB';
  }
  function exportFilename() {
    const p = exportPreset(project.outputPreset);
    return slug(project.name) + '.' + p.ext;
  }

  /* ════════════════════════════════════════════════════════════════
     Export sheet
     ════════════════════════════════════════════════════════════════ */
  function exportConfigHtml() {
    const sel = project.outputPreset || 'mp4-1080';
    const reasons = encodeReasons();
    const fast = fastAvailable();
    const useFast = fast && sel === 'mp4-1080';
    const secs = exportSeconds(sel);
    const cards = EXPORT_PRESETS.map(function (p) {
      const on = p.id === sel;
      return '<button type="button" class="ex-card ' + (on ? 'on' : '') + '" data-action="pick-preset" data-val="' + p.id + '" role="radio" aria-checked="' + on + '">' +
        '<span class="radio"></span><span class="ex-card-main"><span class="ex-card-title">' + esc(p.title) + '</span><span class="ex-card-sub">' + esc(p.sub) + '</span></span>' +
        '<span class="ex-card-meta">' + sizeLabel(p.id) + '</span></button>';
    }).join('');

    let fastRow = '';
    if (fast && sel === 'mp4-1080') {
      fastRow = '<div class="fast-row eligible"><span class="check" style="pointer-events:none"><input type="checkbox" checked disabled aria-label="Fast export on"></span>' +
        '<div><div style="font:600 12.5px var(--font);color:var(--paper)">Fast export — trims without re-encoding</div>' +
        '<div class="sec-note" style="margin-top:2px">Nothing but cuts? Then the picture is never re-compressed. Same quality, a fraction of the time.</div></div></div>';
    } else if (!fast) {
      fastRow = '<div class="fast-row"><div><div style="font:500 12.5px var(--font);color:var(--paper-dim)">Re-encoding needed for:</div>' +
        '<ul class="fast-reasons">' + reasons.map(r => '<li>' + esc(r) + '</li>').join('') + '</ul></div></div>';
    } else {
      fastRow = '<div class="fast-row"><div class="sec-note" style="margin:0">Trims only — choose <strong style="color:var(--paper)">MP4 · 1080p</strong> to skip re-encoding.</div></div>';
    }

    return '<div class="ex-head"><div><h2>Export</h2><p>One file. Saved in the project’s exports folder.</p></div>' +
      '<button type="button" class="icon-btn" data-action="close-export" aria-label="Close export">✕</button></div>' +
      '<div class="ex-body">' +
        '<div class="ex-label">Format</div>' + cards + fastRow +
        '<div class="ex-summary">' +
          '<div class="ex-row"><span>Length</span><span class="v">' + fmtTC(totalDur()) + '</span></div>' +
          '<div class="ex-row"><span>Canvas</span><span class="v">' + esc(outRes(sel)) + '</span></div>' +
          '<div class="ex-row"><span>Time estimate</span><span class="v ' + (useFast ? 'tape' : '') + '">' + (useFast ? 'about ' : '≈ ') + fmtEst(secs) + '</span></div>' +
          '<div class="ex-row"><span>File size</span><span class="v">≈ ' + sizeLabel(sel) + '</span></div>' +
        '</div>' +
        '<p class="sec-note">Runs on this computer with ffmpeg. Nothing is uploaded.</p>' +
      '</div>' +
      '<div class="ex-foot"><button type="button" class="btn-primary" data-action="start-export">' +
        (useFast ? 'Fast export · ≈ ' + fmtEst(secs) : 'Export · ≈ ' + fmtEst(secs)) + '</button></div>';
  }

  function exportProgressHtml() {
    const frames = exportRun ? exportRun.frames : Math.ceil(totalDur() * FPS);
    const fast = fastAvailable() && project.outputPreset === 'mp4-1080';
    return '<div class="ex-head"><div><h2>Exporting</h2><p>' + (fast ? 'Trimming without re-encoding — quality untouched.' : 'Rendering your cut. You can keep the window open, or cancel.') + '</p></div></div>' +
      '<div class="ex-body"><div class="ex-progress">' +
        '<div class="ex-big"><span id="exPct">0</span><small>%</small></div>' +
        '<div class="progress-track" id="exBar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-label="Export progress"><div class="progress-fill" id="exFill"></div></div>' +
        '<div class="ex-stats">' +
          '<div class="stat"><div class="k">Frames</div><div class="v" id="exFrames">0 / ' + frames + '</div></div>' +
          '<div class="stat"><div class="k">Speed</div><div class="v" id="exSpeed">—</div></div>' +
          '<div class="stat"><div class="k">Time left</div><div class="v" id="exLeft">—</div></div>' +
          '<div class="stat"><div class="k">Output</div><div class="v">' + esc(outRes(project.outputPreset)) + '</div></div>' +
        '</div>' +
        '<button type="button" class="btn-quiet btn-sm" data-action="toggle-log" style="padding-left:0;margin-top:4px">Show log</button>' +
        '<pre class="log" id="exLog" hidden></pre>' +
      '</div></div>' +
      '<div class="ex-foot"><button type="button" class="btn-secondary btn-block" data-action="cancel-export">Cancel export</button></div>';
  }

  function exportDoneHtml() {
    const e = lastExport || {};
    const file = e.filename || 'untitled-cut.mp4';
    const path = e.path || '';
    const cut = path.lastIndexOf('/');
    const folder = cut >= 0 ? path.slice(0, cut + 1) : '';
    return '<div class="ex-head"><div><h2>Exported</h2><p>Your cut is ready.</p></div>' +
      '<button type="button" class="icon-btn" data-action="close-export" aria-label="Close export">✕</button></div>' +
      '<div class="ex-body done-body"><div class="ex-done">' +
        '<div class="done-ring"><svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M5 10.5l3.2 3.2L15 6.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></div>' +
        '<h3>' + esc(file) + '</h3>' +
        '<div class="path"><span class="path-k">Saved to</span><span class="path-v">' + esc(folder || path) + '</span></div>' +
        '<p class="sec-note" style="margin:10px 0 0">' + esc(e.meta || '') + '</p>' +
      '</div></div>' +
      '<div class="ex-foot"><button type="button" class="btn-secondary" data-action="fake-folder" style="flex:1">Show in folder</button>' +
      '<button type="button" class="btn-primary" data-action="fake-open" style="flex:1">Open file</button>' +
      '<button type="button" class="btn-secondary" data-action="close-export">Done</button></div>';
  }

  function renderExportSheet() {
    const sheet = $('#exportSheet');
    if (!sheet) return;
    if (!exportOpen) {
      sheet.classList.remove('open');
      sheet.setAttribute('aria-hidden', 'true');
      sheet.innerHTML = '';
      const eb = $('#exportBtn'); if (eb) eb.classList.remove('sheet-open');
      return;
    }
    sheet.classList.add('open');
    sheet.setAttribute('aria-hidden', 'false');
    const eb2 = $('#exportBtn'); if (eb2) eb2.classList.add('sheet-open');
    if (exportState === 'config') sheet.innerHTML = exportConfigHtml();
    else if (exportState === 'progress') sheet.innerHTML = exportProgressHtml();
    else sheet.innerHTML = exportDoneHtml();
  }

  function openExport() {
    if (!project.clips.length) { toast('Add a clip before exporting'); return; }
    pause();
    closePopover();
    exportOpen = true;
    exportState = 'config';
    renderExportSheet();
    const first = $('#exportSheet .ex-card');
    if (first) setTimeout(function () { try { first.focus({ preventScroll: true }); } catch (e) {} }, 160);
  }
  function closeExport() {
    if (exportRun) { stopExportRun(); toast('Export canceled — nothing was written'); }
    exportOpen = false;
    exportState = 'config';
    renderExportSheet();
  }
  function stopExportRun() {
    cancelAnimationFrame(exportAnim);
    exportRun = null;
  }
  function updateExportProgressDom(pct, framesDone, speed, eta) {
    const pctEl = $('#exPct'), fill = $('#exFill'), bar = $('#exBar'), fr = $('#exFrames'), sp = $('#exSpeed'), lf = $('#exLeft');
    if (!pctEl) return;
    pctEl.textContent = String(pct);
    fill.style.width = pct + '%';
    bar.setAttribute('aria-valuenow', String(pct));
    fr.textContent = framesDone + ' / ' + exportRun.frames;
    sp.textContent = (speed > 0 ? speed.toFixed(2) : '0.00') + '×';
    lf.textContent = eta >= 0.05 ? '≈ ' + fmtEst(eta) : 'almost there';
    const lg = $('#exLog');
    if (lg && !lg.hidden) updateLog(lg);
  }
  function updateLog(lg) {
    if (!exportRun || !exportRun.last) return;
    const r = exportRun.last;
    const size = outRes(project.outputPreset);
    lg.textContent =
      '[info] ' + project.clips.length + ' inputs · filter_complex with ' + Math.max(1, project.clips.length + encodeReasons().length) + ' stages\n' +
      '[info] canvas ' + size + ' · 30 fps · libx264 -preset medium -crf 19\n' +
      '[libx264 @ 0x55d1c0] frame=' + String(r.framesDone).padStart(5, ' ') + ' fps=' + String((r.framesDone / Math.max(0.05, r.elapsed)).toFixed(1)).padStart(5, ' ') + ' speed=' + r.speed.toFixed(2) + 'x eta=' + Math.max(0, r.eta).toFixed(1) + 's\n' +
      '[aac @ 0x55d220] aac 192 kb/s · stereo';
  }
  function startExport() {
    if (!project.clips.length) return;
    const preset = exportPreset(project.outputPreset);
    const frames = Math.max(1, Math.ceil(totalDur() * FPS));
    const runMs = 4200;
    exportRun = {
      presetId: preset.id,
      frames: frames,
      start: performance.now(),
      runMs: runMs,
      last: { pct: 0, framesDone: 0, speed: 0, eta: runMs / 1000, elapsed: 0 }
    };
    exportState = 'progress';
    renderExportSheet();
    const loop = function (ts) {
      if (!exportRun) return;
      const elapsed = (ts - exportRun.start) / 1000;
      const totalS = exportRun.runMs / 1000;
      const p = clamp(elapsed / totalS, 0, 1);
      const pct = Math.min(100, Math.floor(p * 100));
      const framesDone = Math.floor(exportRun.frames * p);
      const fps = elapsed > 0.06 ? framesDone / elapsed : 0;
      const speed = fps / FPS;
      const eta = p > 0.02 ? (elapsed / p) * (1 - p) : Math.max(0, totalS - elapsed);
      exportRun.last = { pct: pct, framesDone: framesDone, speed: speed, eta: eta, elapsed: elapsed };
      updateExportProgressDom(pct, framesDone, speed, eta);
      if (p >= 1) { finishExport(); return; }
      exportAnim = requestAnimationFrame(loop);
    };
    exportAnim = requestAnimationFrame(loop);
  }
  function finishExport() {
    cancelAnimationFrame(exportAnim);
    const preset = exportPreset(project.outputPreset);
    const filename = exportFilename();
    exportRun = null;
    exportState = 'done';
    lastExport = {
      filename: filename,
      path: '~/Roughcut/' + slug(project.name) + '/exports/' + filename,
      meta: fmtTC(totalDur()) + ' · ' + sizeLabel(preset.id) + ' · ' + outRes(preset.id) + ' · ' + preset.title.split(' · ')[0],
      presetId: preset.id
    };
    renderExportSheet();
  }
  function cancelExport() {
    stopExportRun();
    exportState = 'config';
    renderExportSheet();
    toast('Export canceled — nothing was written');
  }

  /* ════════════════════════════════════════════════════════════════
     Under the hood — the real ffmpeg command for this edit
     ════════════════════════════════════════════════════════════════ */
  function buildFfmpegCommand() {
    const clips = project.clips;
    if (!clips.length) return '# Add a clip and the ffmpeg command appears here.';
    const L = layout();
    const total = L.total;
    const res = (RATIOS[project.ratio] || RATIOS['16:9']).res.replace('×', ':');
    const lines = ['ffmpeg -y -hide_banner'];
    clips.forEach(function (c) {
      lines.push('  -ss ' + c.in.toFixed(2) + ' -to ' + c.out.toFixed(2) + ' -i "' + c.name + '"');
    });
    lines.push('  -i "music-bed.mp3"');

    const parts = [];
    clips.forEach(function (c, i) {
      const f = ['[' + i + ':v]trim=0:' + (c.out - c.in).toFixed(2), 'setpts=PTS-STARTPTS'];
      if (Math.abs(c.speed - 1) > 0.001) {
        f.push('setpts=' + (1 / c.speed).toFixed(4) + '*PTS');
        if (c.pitch) f.push('atempo=' + c.speed.toFixed(2));
        f.push('fps=30');
      }
      if (lookChanged(c.look)) {
        const eq = [];
        if (c.look.exposure) eq.push('brightness=' + c.look.exposure.toFixed(2));
        if (c.look.contrast) eq.push('contrast=' + (1 + c.look.contrast).toFixed(2));
        if (c.look.saturation) eq.push('saturation=' + Math.max(0, 1 + c.look.saturation).toFixed(2));
        if (eq.length) f.push('eq=' + eq.join(':'));
        if (c.look.warmth) f.push('colorbalance=rs=' + (c.look.warmth * 0.6).toFixed(2) + ':bs=' + (-c.look.warmth * 0.5).toFixed(2));
        if (c.look.vignette) f.push('vignette=PI/' + Math.max(4, 8 - c.look.vignette * 8).toFixed(1));
      }
      f.push('scale=' + res + ':force_original_aspect_ratio=increase');
      f.push('crop=' + res, 'setsar=1');
      parts.push(f.join(',') + '[v' + i + ']');
    });

    /* join: concat, or xfade where a transition sits */
    let acc = '[v0]';
    let offset = L.map[0].dur;
    let joined = false;
    const xmap = { crossfade: 'fade', fadeblack: 'fadeblack', slideleft: 'slideleft', slideup: 'slideup', whip: 'smoothleft', zoom: 'zoomin' };
    for (let i = 1; i < clips.length; i++) {
      const tr = clips[i].transition;
      if (tr) {
        parts.push(acc + '[v' + i + ']xfade=transition=' + (xmap[tr] || 'fade') + ':duration=0.60:offset=' + Math.max(0, offset - 0.60).toFixed(2) + '[vx' + i + ']');
        joined = true;
      } else {
        parts.push(acc + '[v' + i + ']concat=n=2:v=1:a=0[vx' + i + ']');
        joined = true;
      }
      acc = '[vx' + i + ']';
      offset += L.map[i].dur;
    }
    if (!joined) acc = '[v0]';

    /* text + captions over the top */
    const fin = [];
    if (project.text && project.text.text.trim()) {
      const t = project.text;
      fin.push("drawtext=text='" + t.text.replace(/'/g, "\\'") + "':fontcolor=0x" + t.color.replace('#', '') +
        ':fontsize=' + Math.round(t.size * 1.5) + ':x=(w-text_w)*' + t.x.toFixed(2) + ':y=(h-text_h)*' + t.y.toFixed(2) +
        ":shadowcolor=black@0.6:shadowx=2:shadowy=2");
    }
    if (project.captions) fin.push("subtitles='captions.ass'");
    parts.push(acc + (fin.length ? fin.join(',') : 'null') + '[vout]');

    /* sound bed */
    const s = project.sound;
    let aChain = '[' + clips.length + ':a]atrim=0:' + total.toFixed(2) + ',asetpts=PTS-STARTPTS,volume=' + s.musicVol.toFixed(2);
    if (s.ducking) {
      parts.push(aChain + '[mus]');
      parts.push('[mus][0:a]sidechaincompress=threshold=0.02:ratio=8:attack=20:release=350[mix]');
    } else {
      parts.push(aChain + '[mix]');
    }
    parts.push(clips.length > 1 ? '[' + clips.length + ']concat=n=' + clips.length + ':v=0:a=1' : '[0:a]anull' + '');
    // (voice bed: original audio at the project's level)
    parts.pop();
    parts.push('[mix]' + (s.normalize ? 'loudnorm=I=-14:TP=-1.5:LRA=11' : 'volume=1.0') + ',alimiter=limit=0.95[aout]');

    lines.push('  -filter_complex "');
    lines.push(parts.map(p => '    ' + p).join(';\n'));
    lines.push('  " \\');
    if (project.outputPreset === 'mp3') {
      lines.push('  -map "[aout]" -c:a libmp3lame -b:a 192k "exports/' + exportFilename() + '"');
    } else {
      lines.push('  -map "[vout]" -map "[aout]"');
      lines.push('  -c:v libx264 -preset medium -crf 19 -pix_fmt yuv420p');
      lines.push('  -c:a aac -b:a 192k -ar 48000');
      lines.push('  -movflags +faststart "exports/' + exportFilename() + '"');
    }
    return lines.join('\n');
  }

  function openHood(anchor) {
    if (activePopover && activePopover.anchor === anchor) { closePopover(); return; }
    const cmd = buildFfmpegCommand();
    const html = '<div class="hood-top"><div class="hood-title">Under the hood <span class="tag">ffmpeg</span></div>' +
      '<button type="button" class="btn-secondary btn-sm" data-copy>Copy command</button></div>' +
      '<pre>' + esc(cmd) + '</pre>' +
      '<div class="hood-note">This is the command the app builds for your current edit — nothing hidden. It runs on this computer; nothing is uploaded.</div>';
    openPopover(html, anchor, {
      cls: 'hood', place: 'top', align: 'right',
      onMount: function (el) {
        const btn = el.querySelector('[data-copy]');
        if (btn) btn.addEventListener('click', function () { copyText(cmd); });
      }
    });
  }
  function copyText(text) {
    function fallback() {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch (e) {}
      ta.remove();
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast('Command copied'); }, function () { fallback(); toast('Command copied'); });
    } else { fallback(); toast('Command copied'); }
  }

  /* ════════════════════════════════════════════════════════════════
     Menus: project, history, ratio, transitions
     ════════════════════════════════════════════════════════════════ */
  function openProjectMenu(anchor) {
    if (activePopover && activePopover.anchor === anchor) { closePopover(); return; }
    const html = '<div class="menu-label">Project name</div>' +
      '<div style="padding:0 4px 8px"><input class="text-input" id="renameInput" value="' + esc(project.name) + '" maxlength="48" aria-label="Project name" style="height:32px;font-size:12.5px"></div>' +
      '<button type="button" class="menu-item" data-pm="rename"><span>Save name</span><span class="hint">Enter</span></button>' +
      '<div class="menu-sep"></div>' +
      '<button type="button" class="menu-item" data-pm="new"><span>New empty project</span><span class="hint">first run</span></button>' +
      '<button type="button" class="menu-item" data-pm="sample"><span>Reload sample project</span></button>' +
      '<div class="menu-sep"></div>' +
      '<button type="button" class="menu-item" data-pm="keys"><span>Keyboard shortcuts</span><span class="hint">?</span></button>';
    openPopover(html, anchor, {
      width: 256,
      onMount: function (el) {
        const inp = el.querySelector('#renameInput');
        function save() {
          const v = inp.value.trim();
          closePopover();
          if (v && v !== project.name) commit('Renamed project', function () { project.name = v; });
        }
        el.querySelector('[data-pm="rename"]').addEventListener('click', save);
        inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); save(); } });
        el.querySelector('[data-pm="new"]').addEventListener('click', function () { closePopover(); newEmptyProject(); });
        el.querySelector('[data-pm="sample"]').addEventListener('click', function () { closePopover(); loadSample(); });
        el.querySelector('[data-pm="keys"]').addEventListener('click', function () { closePopover(); openShortcuts(); });
        setTimeout(function () { try { inp.focus(); inp.select(); } catch (e) {} }, 30);
      }
    });
  }

  function openHistory(anchor) {
    if (activePopover && activePopover.anchor === anchor) { closePopover(); return; }
    const items = timelineHistory.items.map(function (it, i) {
      const cur = i === timelineHistory.index;
      const fut = i > timelineHistory.index;
      const when = new Date(it.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      return '<button type="button" class="history-item ' + (cur ? 'current' : '') + (fut ? ' future' : '') + '" data-hi="' + i + '">' +
        (cur ? '' : '<span class="dot"></span>') + '<span>' + esc(it.label) + '</span><span class="when">' + esc(when) + '</span></button>';
    }).join('');
    openPopover('<div class="menu-label">Project history</div><div class="history-list">' + items + '</div>', anchor, {
      cls: 'history', align: 'right',
      onMount: function (el) {
        $$('.history-item', el).forEach(function (b) {
          b.addEventListener('click', function () {
            const i = parseInt(b.dataset.hi, 10);
            closePopover();
            if (i === timelineHistory.index) return;
            timelineHistory.index = i;
            restoreCurrent('Back to “' + timelineHistory.items[i].label + '”');
          });
        });
      }
    });
  }

  function openRatioMenu(anchor) {
    if (activePopover && activePopover.anchor === anchor) { closePopover(); return; }
    const html = '<div class="menu-label">Canvas shape</div>' +
      RATIO_ORDER.map(function (r) {
        const on = project.ratio === r;
        return '<button type="button" class="menu-item ' + (on ? 'on' : '') + '" data-ratio="' + r + '">' +
          '<span style="display:inline-block;width:14px;height:14px;border:1.5px solid currentColor;border-radius:2px;' +
          (RATIOS[r].w >= RATIOS[r].h ? 'height:' + Math.max(7, Math.round(14 * RATIOS[r].h / RATIOS[r].w)) + 'px' : 'width:' + Math.max(7, Math.round(14 * RATIOS[r].w / RATIOS[r].h)) + 'px') + '"></span>' +
          '<span>' + r + '</span><span class="hint">' + RATIOS[r].res + '</span>' + (on ? '<span class="tick">●</span>' : '') + '</button>';
      }).join('') +
      '<div class="menu-note">Changes the shape of the whole project — every shot is center-cropped to fit.</div>';
    openPopover(html, anchor, { width: 232 });
  }

  function openTransitions(anchor, clipId) {
    if (activePopover && activePopover.anchor === anchor) { closePopover(); return; }
    const c = getClip(clipId);
    if (!c) return;
    const items = [{ id: 'none', label: 'None', glyph: '∅' }].concat(TRANSITIONS).map(function (t) {
      const on = t.id === 'none' ? !c.transition : c.transition === t.id;
      return '<button type="button" class="trans-item ' + (on ? 'on' : '') + '" data-trans="' + t.id + '" data-gap-id="' + clipId + '">' +
        '<span class="trans-ico">' + t.glyph + '</span><span>' + esc(t.label) + '</span>' +
        (on ? '<span class="tick" style="margin-left:auto;display:inline-flex">✓</span>' : '') + '</button>';
    }).join('');
    openPopover('<div class="menu-label">Transition into this shot</div><div class="trans-grid">' + items + '</div>', anchor, { width: 236 });
  }

  /* ════════════════════════════════════════════════════════════════
     Commands: selection, edits, captions, text, ratio
     ════════════════════════════════════════════════════════════════ */
  function selectClip(id, tab) {
    const changed = !(selection.type === 'clip' && selection.id === id);
    selection = { type: 'clip', id: id };
    if (changed) lookScope = 'clip';
    if (tab) inspectorTab = tab;
    else if (['trim', 'speed', 'look', 'sound'].indexOf(inspectorTab) === -1) inspectorTab = 'trim';
    renderAll();
  }
  function selectText() { selection = { type: 'text' }; renderAll(); }
  function selectMusic() { selection = { type: 'music' }; renderAll(); }
  function selectCaption() { selection = { type: 'caption' }; renderAll(); }
  function selectNone() { selection = { type: 'none' }; renderAll(); }

  function deleteSelection() {
    if (selection.type === 'clip') {
      const c = getClip(selection.id);
      if (!c) return;
      commit('Removed ' + c.name, function () { project.clips = project.clips.filter(x => x.id !== c.id); selection = { type: 'none' }; });
      toast('Shot removed', { action: 'Undo', onAction: undo });
    } else if (selection.type === 'text') {
      deleteText();
    }
  }
  function deleteText() {
    if (!project.text) return;
    commit('Removed text overlay', function () { project.text = null; selection = { type: 'none' }; });
    toast('Text removed', { action: 'Undo', onAction: undo });
  }
  function addMediaClip(key) {
    const m = SAMPLE_MEDIA.find(x => x.key === key);
    if (!m) return;
    const wasEmpty = project.clips.length === 0;
    commit('Added ' + m.name, function () {
      const c = makeClip(m, { in: 0, out: m.srcDur });
      project.clips.push(c);
      selection = { type: 'clip', id: c.id };
      inspectorTab = 'trim';
    });
    if (wasEmpty) currentTime = Math.min(2, totalDur());
    refreshPlayback();
    if (wasEmpty) toast('Added ' + m.name + ' — drag its edges on the timeline to trim');
  }
  function applyPreset(name) {
    const sel = getSelectedClip();
    if (!sel) return;
    commit('Look: ' + name, function () {
      const fresh = makeLook(name);
      if (lookScope === 'all') project.clips.forEach(function (c) { c.look = clone(fresh); });
      else sel.look = fresh;
    });
  }
  function setLookScope(scope) {
    lookScope = scope === 'all' ? 'all' : 'clip';
    renderInspector();
  }
  function setRatio(r) {
    if (!RATIOS[r] || project.ratio === r) return;
    commit('Canvas: ' + r, function () {
      project.ratio = r;
      project.ratioChanged = r !== '16:9';
    });
  }
  function splitAtPlayhead() {
    if (!project.clips.length) { toast('Add a clip first'); return; }
    pause();
    const L = layout();
    const t = currentTime;
    const m = L.map.find(x => t > x.start + 0.25 && t < x.end - 0.25);
    if (!m) { toast('Park the playhead inside a shot to split it'); return; }
    commit('Split shot', function () {
      const idx = project.clips.findIndex(c => c.id === m.clip.id);
      const c = project.clips[idx];
      const src = c.in + (t - m.start) * c.speed;
      const second = clone(c);
      second.id = 'c' + (uid++);
      second.in = src;
      second.transition = null;
      c.out = src;
      project.clips.splice(idx + 1, 0, second);
    });
    toast('Shot split — both halves trim independently');
  }
  function setTrimAtPlayhead(which) {
    const c = getSelectedClip();
    if (!c) { toast('Select a shot on the timeline first'); return; }
    const L = layout();
    const m = L.map.find(x => x.clip.id === c.id);
    if (!m) return;
    if (currentTime < m.start - 0.02 || currentTime > m.end + 0.02) {
      toast('Park the playhead over this shot first');
      return;
    }
    const src = clamp(c.in + (currentTime - m.start) * c.speed, 0, c.srcDur);
    if (which === 'in') {
      if (src > c.out - 0.3) { toast('That would leave less than 0.3 s of shot'); return; }
      commit('Trimmed start', function () { c.in = src; });
    } else {
      if (src < c.in + 0.3) { toast('That would leave less than 0.3 s of shot'); return; }
      commit('Trimmed end', function () { c.out = src; });
    }
  }
  function applyTransition(clipId, transId) {
    const c = getClip(clipId);
    if (!c) return;
    commit(transId === 'none' ? 'Removed transition' : 'Transition: ' + (TRANS_LABEL[transId] || transId), function () {
      c.transition = transId === 'none' ? null : transId;
    });
  }
  function addText() {
    if (!project.clips.length) { toast('Add a clip first'); return; }
    const total = totalDur();
    const start = clamp(currentTime, 0, Math.max(0, total - 2));
    const end = Math.min(total, start + 5);
    commit('Added text overlay', function () {
      project.text = { text: 'Your words here', style: 'Clean', size: 46, color: '#F2ECDF', x: 0.5, y: 0.76, start: start, end: Math.max(end, start + 1) };
      selection = { type: 'text' };
    });
    toast('Text added — drag it on the frame to place it');
  }
  function generateCaptions() {
    if (captionBusy) return;
    if (!project.clips.length) { toast('Add a clip first'); return; }
    captionBusy = true;
    renderLibrary();
    setTimeout(function () {
      captionBusy = false;
      if (!project.clips.length) { renderLibrary(); return; }
      const total = totalDur();
      commit('Generated captions', function () {
        project.captions = {
          style: project.captionStyle || 'Clean',
          cues: DEMO_CUES.filter(q => q.start < total - 0.2).map(function (q) {
            return { start: q.start, end: Math.min(q.end, Math.max(q.start + 0.8, total - 0.2)), text: q.text };
          })
        };
        if (!project.captions.cues.length) project.captions = null;
        selection = project.captions ? { type: 'caption' } : { type: 'none' };
      });
      if (project.captions) toast('Captions added — click any line on C1 to restyle');
      else { toast('This cut is too short for captions'); renderLibrary(); }
    }, 1500);
  }
  function setCaptionStyle(style) {
    if (!project.captions) return;
    commit('Caption style: ' + style, function () {
      project.captions.style = style;
      project.captionStyle = style;
    });
  }
  function newEmptyProject() {
    pause();
    closeExport();
    project = blankProject();
    selection = { type: 'none' };
    inspectorTab = 'trim';
    currentTime = 0;
    zoom = 1;
    const zr = $('#zoomRange'); if (zr) zr.value = '1';
    resetHistory('New empty project');
    renderAll();
  }
  function loadSample() {
    pause();
    closeExport();
    const pq = project ? project.previewQuality : 'full';
    project = sampleProject();
    project.previewQuality = pq;
    selection = { type: 'clip', id: project.clips[0].id };
    inspectorTab = 'look';
    lookScope = 'clip';
    currentTime = 4.2;
    zoom = 1;
    const zr = $('#zoomRange'); if (zr) zr.value = '1';
    resetHistory('Opened sample project');
    updateQualitySeg();
    renderAll();
  }

  /* ════════════════════════════════════════════════════════════════
     Shortcuts modal
     ════════════════════════════════════════════════════════════════ */
  function openShortcuts() {
    const rows = [
      [['Space'], 'Play / pause'],
      [['S'], 'Split at playhead'],
      [['I'], 'Trim shot start here'],
      [['O'], 'Trim shot end here'],
      [['[', ']'], 'Jump to previous / next cut'],
      [['←', '→'], 'Step one frame'],
      [['\\'], 'Hold to compare with original'],
      [['Delete'], 'Remove the selected shot'],
      [['Ctrl', 'Z'], 'Undo'],
      [['Shift', 'Ctrl', 'Z'], 'Redo'],
      [['F'], 'Fullscreen viewer'],
      [['?'], 'This card']
    ];
    const grid = rows.map(function (r) {
      return '<div class="key-row"><span>' + esc(r[1]) + '</span><span class="ks">' + r[0].map(k => '<kbd>' + esc(k) + '</kbd>').join('') + '</span></div>';
    }).join('');
    $('#modalRoot').innerHTML = '<div class="modal-scrim" data-close-modal>' +
      '<div class="modal" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts">' +
      '<div class="modal-head"><h2>Keyboard shortcuts</h2><button type="button" class="icon-btn" data-close-modal aria-label="Close">✕</button></div>' +
      '<div class="keys-grid">' + grid + '</div>' +
      '<p class="sec-note" style="margin-top:14px">On a Mac, Ctrl is ⌘. <kbd>Esc</kbd> closes anything that’s open.</p>' +
      '</div></div>';
    modalOpen = true;
    const first = $('#modalRoot [data-close-modal]');
    if (first) setTimeout(function () { try { first.focus({ preventScroll: true }); } catch (e) {} }, 30);
  }
  function closeModal() {
    if (!modalOpen) return;
    modalOpen = false;
    $('#modalRoot').innerHTML = '';
  }

  /* ════════════════════════════════════════════════════════════════
     Render everything
     ════════════════════════════════════════════════════════════════ */
  function updateQualitySeg() {
    $$('#qualitySeg button').forEach(function (b) { b.classList.toggle('on', b.dataset.q === project.previewQuality); });
  }
  function renderAll() {
    validateSelection();
    renderLibrary();
    renderViewer();
    renderInspector();
    renderTimeline();
    updateStatusChrome();
    updateCost();
    if (exportOpen && exportState === 'config') renderExportSheet();
    updateQualitySeg();
    refreshCompareUI();
    updatePlayUI();
  }

  /* ════════════════════════════════════════════════════════════════
     Event wiring
     ════════════════════════════════════════════════════════════════ */
  const ACTIONS = {
    'load-sample': function () { loadSample(); },
    'fake-import': function () { toast('Prototype — in the real app this opens your file picker.'); },
    'add-text': addText,
    'gen-captions': generateCaptions,
    'clear-captions': function () {
      commit('Cleared captions', function () { project.captions = null; selection = { type: 'none' }; });
      toast('Captions cleared', { action: 'Undo', onAction: undo });
    },
    'delete-selection': deleteSelection,
    'delete-text': deleteText,
    'split': splitAtPlayhead,
    'set-in': function () { setTrimAtPlayhead('in'); },
    'set-out': function () { setTrimAtPlayhead('out'); },
    'reset-look': function () { applyPreset('Original'); },
    'speed-preset': function (el) {
      const c = getSelectedClip();
      if (!c) return;
      const v = parseFloat(el.dataset.val);
      commit('Speed: ' + v + '×', function () { c.speed = v; });
    },
    'text-style': function (el) {
      if (!project.text) return;
      commit('Text style: ' + el.dataset.val, function () { project.text.style = el.dataset.val; });
    },
    'text-color': function (el) {
      if (!project.text) return;
      commit('Text color', function () { project.text.color = el.dataset.val; });
    },
    'set-ratio': function (el) { setRatio(el.dataset.val); },
    'select-music': function () { selectMusic(); },
    'pick-preset': function (el) {
      if (project.outputPreset === el.dataset.val) return;
      project.outputPreset = el.dataset.val;
      renderExportSheet();
      updateCost();
    },
    'start-export': function () { startExport(); },
    'cancel-export': function () { cancelExport(); },
    'toggle-log': function (el) {
      const lg = $('#exLog');
      if (!lg) return;
      lg.hidden = !lg.hidden;
      el.textContent = lg.hidden ? 'Show log' : 'Hide log';
      if (!lg.hidden) updateLog(lg);
    },
    'close-export': function () { closeExport(); },
    'fake-open': function () { toast('Prototype — this would open the file in your player.'); },
    'fake-folder': function () { toast('Prototype — this would open the exports folder in Finder / Explorer.'); }
  };

  document.addEventListener('click', function (e) {
    const add = e.target.closest('[data-add]');
    if (add) { addMediaClip(add.dataset.add); return; }
    const gap = e.target.closest('.gap-chip');
    if (gap) { openTransitions(gap, gap.dataset.gap); return; }
    const preset = e.target.closest('[data-preset]');
    if (preset) { applyPreset(preset.dataset.preset); return; }
    const scope = e.target.closest('[data-scope]');
    if (scope) { setLookScope(scope.dataset.scope); return; }
    const cs = e.target.closest('[data-capstyle]');
    if (cs) { setCaptionStyle(cs.dataset.capstyle); return; }
    const ratio = e.target.closest('[data-ratio]');
    if (ratio) { closePopover(); setRatio(ratio.dataset.ratio); return; }
    const trans = e.target.closest('[data-trans]');
    if (trans) { const id = trans.dataset.gapId; const t = trans.dataset.trans; closePopover(); applyTransition(id, t); return; }
    const tab = e.target.closest('[data-tab]');
    if (tab) { inspectorTab = tab.dataset.tab; renderInspector(); return; }
    const act = e.target.closest('[data-action]');
    if (act) { const fn = ACTIONS[act.dataset.action]; if (fn) fn(act, e); return; }
    const closer = e.target.closest('[data-close-modal]');
    if (closer) { closeModal(); return; }
  });

  /* live sliders + text fields */
  document.addEventListener('input', function (e) {
    const el = e.target;
    if (el.dataset && el.dataset.live) {
      const key = el.dataset.live;
      const v = parseFloat(el.value);
      if (key === 'speed') {
        const c = getSelectedClip();
        if (c) { c.speed = clamp(v, 0.25, 4); pause(); currentTime = clamp(currentTime, 0, totalDur()); }
        renderTimeline(); drawViewer(); refreshOverlays(); updateStatusChrome(); updateCost();
      } else if (key.indexOf('look:') === 0) {
        const c = getSelectedClip();
        if (c) {
          const prop = key.slice(5);
          c.look[prop] = v;
          c.look.preset = presetMatches(c.look);
          if (lookScope === 'all') project.clips.forEach(function (x) { x.look = clone(c.look); });
          $$('#inspector .preset[data-preset]').forEach(function (b) {
            const on = b.dataset.preset === c.look.preset;
            b.classList.toggle('on', on);
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
          });
        }
        drawViewer(); renderTimeline(); updateCost();
      } else if (key.indexOf('sound:') === 0) {
        project.sound[key.slice(6)] = v;
        drawViewer();
        if (selection.type !== 'music') renderLibrary();
      } else if (key === 'text:size') {
        if (project.text) { project.text.size = v; refreshOverlays(); }
      }
      const field = el.closest('.field');
      const lab = field && field.querySelector('.field-val');
      if (lab) lab.textContent = liveText(key, v);
      const min = parseFloat(el.min), max = parseFloat(el.max);
      el.style.setProperty('--p', (clamp((v - min) / (max - min), 0, 1) * 100).toFixed(1) + '%');
      return;
    }
    if (el.matches && el.matches('[data-text-content]')) {
      if (project.text) {
        project.text.text = el.value;
        const ttl = $('#inspector .insp-title');
        if (ttl) ttl.textContent = el.value || 'Text';
        refreshOverlays();
        renderTimeline();
      }
      return;
    }
    if (el.matches && el.matches('[data-cue]')) {
      if (project.captions) {
        const i = parseInt(el.dataset.cue, 10);
        if (project.captions.cues[i]) project.captions.cues[i].text = el.value;
        refreshOverlays();
        renderTimeline();
      }
      return;
    }
  });

  document.addEventListener('change', function (e) {
    const el = e.target;
    if (el.dataset && el.dataset.live) {
      const key = el.dataset.live;
      record(key === 'speed' ? 'Changed speed' : key.indexOf('look:') === 0 ? 'Adjusted the look' : key.indexOf('sound:') === 0 ? 'Adjusted the sound' : 'Resized text');
      renderAll();
      return;
    }
    if (el.matches && el.matches('[data-check]')) {
      const k = el.dataset.check;
      if (k === 'pitch') { const c = getSelectedClip(); if (c) c.pitch = el.checked; record('Changed speed options'); }
      else if (k === 'ducking') { project.sound.ducking = el.checked; record(el.checked ? 'Lowered music under voices' : 'Stopped ducking music'); }
      else if (k === 'normalize') { project.sound.normalize = el.checked; record(el.checked ? 'Matched loudness' : 'Stopped matching loudness'); }
      renderAll();
      return;
    }
    if (el.matches && el.matches('[data-text-content]')) { record('Edited text'); renderAll(); return; }
    if (el.matches && el.matches('[data-cue]')) { record('Edited captions'); renderAll(); return; }
  });

  /* timeline pointer interactions */
  const tlContent = $('#tlContent');
  tlContent.addEventListener('pointerdown', function (e) {
    const trimEl = e.target.closest('.trim');
    if (trimEl) {
      const clipEl = trimEl.closest('.clip');
      if (clipEl) startTrim(e, clipEl.dataset.clip, trimEl.dataset.trim);
      return;
    }
    const clipEl = e.target.closest('.clip');
    if (clipEl) { startClipPointer(e, clipEl.dataset.clip); return; }
    if (e.target.closest('.music')) { pause(); selectMusic(); return; }
    if (e.target.closest('.txt-block')) { pause(); selectText(); return; }
    if (e.target.closest('.cap-block')) { pause(); selectCaption(); return; }
    const ruler = e.target.closest('.ruler-lane');
    if (ruler) { startScrub(e, ruler); return; }
  });

  tlContent.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const clipEl = e.target.closest('.clip');
    if (clipEl) { e.preventDefault(); selectClip(clipEl.dataset.clip); return; }
    if (e.target.closest('.music')) { e.preventDefault(); selectMusic(); return; }
    if (e.target.closest('.txt-block')) { e.preventDefault(); selectText(); return; }
    if (e.target.closest('.cap-block')) { e.preventDefault(); selectCaption(); return; }
  });

  /* text overlay drag */
  const ovEl = $('#overlayText');
  ovEl.addEventListener('pointerdown', function (e) {
    if (ovEl.hidden || !project.text) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    pause();
    if (selection.type !== 'text') selectText();
    const frame = $('#frame');
    const rect = frame.getBoundingClientRect();
    beginGesture();
    let moved = false;
    const startX = e.clientX, startY = e.clientY;
    const x0 = project.text.x, y0 = project.text.y;
    function move(ev) {
      const dx = (ev.clientX - startX) / rect.width;
      const dy = (ev.clientY - startY) / rect.height;
      if (Math.abs(dx) > 0.004 || Math.abs(dy) > 0.004) moved = true;
      project.text.x = clamp(x0 + dx, 0.08, 0.92);
      project.text.y = clamp(y0 + dy, 0.08, 0.92);
      refreshOverlays();
    }
    function up() {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      endGesture(moved, 'Moved the text');
      if (moved) renderAll();
    }
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  });

  /* hold-to-compare */
  const cmpBtn = $('#compareBtn');
  function setComparing(v) {
    if (comparing === v) return;
    comparing = v;
    refreshCompareUI();
    drawViewer();
  }
  cmpBtn.addEventListener('pointerdown', function (e) { e.preventDefault(); setComparing(true); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) {
    cmpBtn.addEventListener(ev, function () { setComparing(false); });
  });
  cmpBtn.addEventListener('keydown', function (e) {
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); setComparing(true); }
  });
  cmpBtn.addEventListener('keyup', function (e) {
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); setComparing(false); }
  });

  /* quality + play + transport */
  $('#qualitySeg').addEventListener('click', function (e) {
    const b = e.target.closest('button[data-q]');
    if (!b) return;
    project.previewQuality = b.dataset.q;
    updateQualitySeg();
    drawViewer();
  });
  $('#playBtn').addEventListener('click', togglePlay);
  $('#prevCutBtn').addEventListener('click', function () { jumpCut(-1); });
  $('#nextCutBtn').addEventListener('click', function () { jumpCut(1); });
  $('#fsBtn').addEventListener('click', function () {
    const stage = $('#stage');
    if (!document.fullscreenElement) { if (stage.requestFullscreen) stage.requestFullscreen().catch(function () {}); }
    else if (document.exitFullscreen) document.exitFullscreen().catch(function () {});
  });
  $('#splitBtn').addEventListener('click', splitAtPlayhead);
  $('#zoomRange').addEventListener('input', function (e) {
    zoom = clamp(parseFloat(e.target.value), 1, 3);
    renderTimeline();
    refreshPlayback();
  });
  $('#fitBtn').addEventListener('click', function () {
    zoom = 1;
    const zr = $('#zoomRange');
    if (zr) zr.value = '1';
    renderTimeline();
    refreshPlayback();
  });
  $('#undoBtn').addEventListener('click', undo);
  $('#redoBtn').addEventListener('click', redo);
  $('#historyBtn').addEventListener('click', function () { openHistory(this); });
  $('#projectBtn').addEventListener('click', function () { openProjectMenu(this); });
  $('#exportBtn').addEventListener('click', function () { if (exportOpen) closeExport(); else openExport(); });
  $('#ratioChip').addEventListener('click', function () { openRatioMenu(this); });
  $('#hoodBtn').addEventListener('click', function () { openHood(this); });

  /* library card keyboard access */
  $('#library').addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const card = e.target.closest('[data-action="select-music"]');
    if (card) { e.preventDefault(); selectMusic(); }
  });

  /* keyboard map */
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      if (modalOpen) { closeModal(); return; }
      if (activePopover) { closePopover(); return; }
      if (exportOpen) { closeExport(); return; }
      if (comparing) setComparing(false);
      return;
    }
    if (modalOpen) return;
    const typing = e.target && e.target.closest && e.target.closest('input, textarea, select, [contenteditable]');
    if (typing) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) redo(); else undo();
      return;
    }
    if (mod && e.key.toLowerCase() === 'e') { e.preventDefault(); openExport(); return; }
    if (mod || e.altKey) return;
    switch (e.key) {
      case ' ': e.preventDefault(); togglePlay(); break;
      case 's': case 'S': e.preventDefault(); splitAtPlayhead(); break;
      case 'i': case 'I': e.preventDefault(); setTrimAtPlayhead('in'); break;
      case 'o': case 'O': e.preventDefault(); setTrimAtPlayhead('out'); break;
      case '[': e.preventDefault(); jumpCut(-1); break;
      case ']': e.preventDefault(); jumpCut(1); break;
      case 'ArrowLeft': e.preventDefault(); stepFrame(-1); break;
      case 'ArrowRight': e.preventDefault(); stepFrame(1); break;
      case '\\': e.preventDefault(); setComparing(true); break;
      case 'Delete': case 'Backspace': e.preventDefault(); deleteSelection(); break;
      case '?': e.preventDefault(); openShortcuts(); break;
      case 'f': case 'F':
        e.preventDefault();
        if (!document.fullscreenElement) { if ($('#stage').requestFullscreen) $('#stage').requestFullscreen().catch(function () {}); }
        else if (document.exitFullscreen) document.exitFullscreen().catch(function () {});
        break;
    }
  });
  document.addEventListener('keyup', function (e) {
    if (e.key === '\\') setComparing(false);
  });

  /* resize: keep frame, timeline fit and overlays honest */
  if (window.ResizeObserver) {
    const ro = new ResizeObserver(function () {
      sizeFrame();
      refreshOverlays();
    });
    ro.observe($('#stage'));
  }
  let resizeTimer = 0;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      if (activePopover) closePopover();
      renderTimeline();
      refreshPlayback();
    }, 80);
  });

  /* ════════════════════════════════════════════════════════════════
     Boot
     ════════════════════════════════════════════════════════════════ */
  function boot() {
    project = sampleProject();
    selection = { type: 'clip', id: project.clips[0].id };
    inspectorTab = 'look';
    lookScope = 'clip';
    currentTime = 4.2;
    zoom = 1;
    resetHistory('Opened sample project');
    const frame = $('#frame');
    if (frame) frame.classList.add('no-anim');
    renderAll();
    setTimeout(function () { if (frame) frame.classList.remove('no-anim'); }, 80);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
