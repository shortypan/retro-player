/* Retro Player: a skinnable music player with a visualizer. No build step, no libraries. */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const store = { get: (k, d) => { try { return localStorage.getItem(k) ?? d; } catch (e) { return d; } },
                  set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} } };

  /* ---------------- Color schemes ---------------- */
  const COLORS = [
    ['miami', 'Miami Sunset', 'linear-gradient(90deg,#ff4fa3,#ff9a3c,#2de2e6)'],
    ['arcade', 'Arcade', 'linear-gradient(90deg,#24135e,#ffd23a,#ff4f4f)'],
    ['vapor', 'Vaporwave', 'linear-gradient(90deg,#ff71ce,#b967ff,#01cdfe)'],
    ['tv', '70s TV', 'linear-gradient(90deg,#e86a33 0 25%,#f2b134 25% 50%,#3a8a7a 50% 75%,#2a4a7a 75%)'],
    ['chrome', 'Chrome', 'linear-gradient(90deg,#1c3f8c,#cfd4dd,#9aa1af)'],
    ['neon', 'Neon Night', 'linear-gradient(90deg,#ff3fd8,#1c1438,#39ffd2)'],
    ['wood', 'Woodgrain', 'repeating-linear-gradient(95deg,#6b3f1f 0 6px,#7a4a26 6px 11px,#5e361a 11px 19px)'],
    ['bubblegum', 'Bubblegum', 'linear-gradient(90deg,#ff8fc8,#ffe3f3,#b58cff)'],
    ['terminal', 'Terminal', 'repeating-linear-gradient(180deg,#000 0 3px,#0d5a1f 3px 4px)'],
    ['ocean', 'Deep Ocean', 'linear-gradient(90deg,#0a2c48,#00b4c8,#5ef2ff)'],
    ['lava', 'Lava', 'linear-gradient(90deg,#120402,#ff3b00,#ffb300)'],
    ['arctic', 'Arctic', 'linear-gradient(90deg,#ffffff,#9fd3ff,#dbe9f5)'],
    ['beige', 'Office Beige', 'linear-gradient(90deg,#000080,#e6dcc4,#cfc3a6)'],
  ];
  let vis = { hue: 140, spread: 160, sat: 100, bg: '0,0,0', lcd: '#6dff9b' };
  function applyColors(id) {
    if (!COLORS.some((s) => s[0] === id)) id = 'miami';
    document.body.dataset.colors = id;
    store.set('skin', id); // kept as "skin" so earlier choices still load
    const cs = getComputedStyle(document.body);
    const num = (v, d) => { const n = parseFloat(cs.getPropertyValue(v)); return isNaN(n) ? d : n; };
    vis = { hue: num('--vis-hue', 140), spread: num('--vis-spread', 120), sat: num('--vis-sat', 100),
            bg: cs.getPropertyValue('--vis-bg').trim() || '0,0,0', lcd: cs.getPropertyValue('--lcd-fg').trim() || '#6dff9b' };
    document.querySelectorAll('#colorList .card').forEach((c) => c.classList.toggle('on', c.dataset.id === id));
    if (typeof resize === 'function' && canvas) resize();
  }
  COLORS.forEach(([id, name, sw]) => {
    const b = document.createElement('button');
    b.className = 'card';
    b.dataset.id = id;
    const s = document.createElement('span'); s.className = 'sw'; s.style.background = sw;
    const n = document.createElement('span'); n.className = 'nm'; n.textContent = name;
    b.append(s, n);
    b.addEventListener('click', () => applyColors(id));
    $('colorList').appendChild(b);
  });
  $('colorBtn').addEventListener('click', () => {
    const w = $('w-look');
    w.hidden = !w.hidden;
    if (!w.hidden) w.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
  $('lookClose').addEventListener('click', () => { $('w-look').hidden = true; });

  /* ---------------- Audio graph ---------------- */
  // Two players: "graphAudio" feeds the visualizer. "plainAudio" is a fallback for songs hosted
  // on another site that doesn't allow the visualizer to read them; those still play, without the visuals.
  let ctx = null, master, analyser;
  const graphAudio = new Audio();
  graphAudio.crossOrigin = 'anonymous';
  graphAudio.preload = 'metadata';
  const plainAudio = new Audio();
  plainAudio.preload = 'metadata';
  let audio = graphAudio;

  function ensureAudio() {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain();
      master.gain.value = volume();
      analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.8;
      master.connect(analyser);
      analyser.connect(ctx.destination);
      ctx.createMediaElementSource(graphAudio).connect(master);

    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  ['pointerdown', 'keydown', 'touchend'].forEach((ev) => window.addEventListener(ev, () => ensureAudio(), { passive: true }));
  const volume = () => parseFloat($('volume').value);

  /* ---------------- Visualizer ---------------- */
  const canvas = $('screen');
  const g = canvas.getContext('2d');
  const mini = $('mini');
  const mg = mini.getContext('2d');
  let W = 0, H = 0, dpr = 1;
  const MODES = ['synthwave', 'tunnel', 'orb', 'aurora', 'lava', 'mandala', 'stars', 'bars', 'wave'];
  let mode = 'synthwave', auto = false, autoTimer = 0, autoIndex = 0;
  const timeData = new Uint8Array(2048);
  const freqData = new Uint8Array(1024);
  const smooth = new Float32Array(96);
  const peaks = new Float32Array(96);
  let t = 0, drift = 0;
  // Music levels: overall energy, bass, and a "pulse" that jumps on each beat and fades.
  let energy = 0, bass = 0, bassAvg = 0.2, pulse = 0, lastBeat = 0, gainAuto = 1;

  // Color from the active skin. k moves across the skin's color range.
  const col = (k, light = 60, a = 1) => {
    const h = (vis.hue + (k * 0.6 + Math.sin(drift) * 0.15) * vis.spread + 720) % 360;
    return `hsla(${h},${vis.sat}%,${light}%,${a})`;
  };

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const r = canvas.getBoundingClientRect();
    W = canvas.width = Math.max(1, Math.round(r.width * dpr));
    H = canvas.height = Math.max(1, Math.round(r.height * dpr));
    g.fillStyle = `rgb(${vis.bg})`;
    g.fillRect(0, 0, W, H);
    const m = mini.getBoundingClientRect();
    mini.width = Math.max(1, Math.round(m.width * dpr));
    mini.height = Math.max(1, Math.round(m.height * dpr));
  }
  window.addEventListener('resize', resize);

  const LABELS = { synthwave: 'SYNTHWAVE', tunnel: 'TUNNEL', orb: 'PULSE ORB', aurora: 'AURORA', lava: 'LAVA LAMP', mandala: 'MANDALA', stars: 'STARFIELD', bars: 'BARS', wave: 'WAVE' };
  function setMode(m) {
    auto = m === 'auto';
    if (!auto && !MODES.includes(m)) m = 'synthwave';
    if (auto) { autoTimer = 0; m = MODES[autoIndex % MODES.length]; }
    mode = m;
    store.set('vizMode', auto ? 'auto' : m);
    $('modeLabel').textContent = (auto ? 'AUTO · ' : '') + LABELS[m];
    document.querySelectorAll('#modes button').forEach((b) => b.classList.toggle('on', b.dataset.mode === (auto ? 'auto' : m)));
    g.fillStyle = `rgb(${vis.bg})`; g.fillRect(0, 0, W, H);
  }
  $('modes').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setMode(b.dataset.mode); });

  // Full screen: real full screen where the browser allows it, otherwise fill the window.
  const vizWin = $('w-viz');
  function setFull(on) {
    vizWin.classList.toggle('full', on);
    document.body.style.overflow = on ? 'hidden' : '';
    setTimeout(resize, 80);
  }
  function toggleFull() {
    const on = !vizWin.classList.contains('full');
    if (on && vizWin.requestFullscreen) vizWin.requestFullscreen().catch(() => {});
    if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    setFull(on);
  }
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && vizWin.classList.contains('full')) setFull(false); });
  $('fsBtn').addEventListener('click', toggleFull);
  canvas.addEventListener('click', toggleFull);

  function readData(dt) {
    let e = 0, b = 0, live = false;
    if (analyser) {
      analyser.getByteTimeDomainData(timeData);
      analyser.getByteFrequencyData(freqData);
      for (let i = 0; i < 512; i += 4) e += freqData[i];
      e /= 128 * 255;
      for (let i = 1; i < 12; i++) b += freqData[i];
      b /= 11 * 255;
      live = e > 0.01;
    }
    if (!live) {
      // Idle: gentle fake music so the screen never looks dead.
      for (let i = 0; i < timeData.length; i++) timeData[i] = 128 + 30 * Math.sin(i / 40 + t * 2) * Math.sin(t * 0.7);
      for (let i = 0; i < freqData.length; i++) freqData[i] = Math.max(0, 90 * (0.6 + 0.4 * Math.sin(i / 25 + t * 1.5)) * Math.exp(-i / 260));
      e = 0.12; b = 0.3 + 0.15 * Math.sin(t * 3.1);
    }
    energy += (e - energy) * Math.min(1, dt * 10);
    bass = b;
    bassAvg += (b - bassAvg) * Math.min(1, dt * 1.5);
    if (live && b > bassAvg * 1.18 && b > 0.3 && t - lastBeat > 0.2) { pulse = 1; lastBeat = t; }
    pulse *= Math.exp(-dt * 5);
    // Auto-gain so quiet songs still fill the screen.
    let peak = 0;
    for (let i = 0; i < timeData.length; i += 8) peak = Math.max(peak, Math.abs(timeData[i] - 128));
    const want = Math.min(4, 100 / Math.max(peak, 12));
    gainAuto += (want - gainAuto) * Math.min(1, dt * 2);
    // Smoothed spectrum in 96 log-spaced bands.
    for (let i = 0; i < 96; i++) {
      const a = Math.floor(Math.pow(i / 96, 1.9) * 520) + 1, z = Math.max(a + 1, Math.floor(Math.pow((i + 1) / 96, 1.9) * 520) + 1);
      let v = 0;
      for (let j = a; j < z; j++) v = Math.max(v, freqData[j]);
      v /= 255;
      smooth[i] += (v - smooth[i]) * (v > smooth[i] ? 0.6 : 0.15);
    }
  }

  /* --- Synthwave: sunset sun, mountains that move with the music, neon grid racing toward you --- */
  const stars = Array.from({ length: 70 }, () => [Math.random(), Math.random() * 0.5, Math.random() * 6]);
  let gridScroll = 0;
  function drawSynthwave(dt) {
    const hz = H * 0.56;
    // Synthwave keeps its classic sunset palette; one-color schemes (like Terminal) stay one color.
    const mono = vis.spread === 0;
    const sc = (h, l, a = 1) => mono ? col(0, l, a) : `hsla(${h},100%,${l}%,${a})`;
    const sky = g.createLinearGradient(0, 0, 0, hz);
    sky.addColorStop(0, sc(255, 7));
    sky.addColorStop(0.6, sc(285, 20));
    sky.addColorStop(1, sc(325, 38));
    g.fillStyle = sky;
    g.fillRect(0, 0, W, hz);
    g.fillStyle = '#fff';
    for (const [x, y, p] of stars) { g.globalAlpha = 0.3 + 0.5 * Math.abs(Math.sin(t * 1.3 + p)); g.fillRect(x * W, y * hz, 1.5 * dpr, 1.5 * dpr); }
    g.globalAlpha = 1;
    // Sun
    const R = Math.min(W * 0.26, H * 0.36) * (1 + pulse * 0.1 + bass * 0.06);
    const sx = W / 2, sy = hz - R * 0.5;
    g.save();
    g.beginPath(); g.rect(0, 0, W, hz); g.clip();
    const sun = g.createLinearGradient(0, sy - R, 0, sy + R);
    sun.addColorStop(0, sc(50, 62)); sun.addColorStop(0.5, sc(20, 60)); sun.addColorStop(1, sc(330, 58));
    g.fillStyle = sun;
    g.beginPath(); g.arc(sx, sy, R, 0, Math.PI * 2); g.fill();
    g.fillStyle = sc(300, 26);
    const step = R * 0.1;
    for (let i = 0; i < 7; i++) {
      const y = sy - R * 0.3 + i * step * 1.4 + ((t * 14 * dpr) % (step * 1.4));
      g.fillRect(sx - R, y, R * 2, step * (0.15 + i * 0.12));
    }
    g.restore();
    // Mountains: their ridge is the spectrum, mirrored from the middle
    g.beginPath();
    g.moveTo(0, hz);
    const n = 48;
    for (let i = 0; i <= n; i++) {
      const k = Math.abs(i - n / 2) / (n / 2);
      const v = smooth[Math.floor((1 - k) * 40)] || 0;
      const base = (0.08 + 0.92 * k * k) * H * 0.14;
      g.lineTo((i / n) * W, hz - base - v * H * 0.22 * (0.3 + k));
    }
    g.lineTo(W, hz);
    g.closePath();
    g.fillStyle = sc(265, 10);
    g.fill();
    g.strokeStyle = sc(185, 60);
    g.lineWidth = 2 * dpr;
    g.stroke();
    // Floor and grid
    const floor = g.createLinearGradient(0, hz, 0, H);
    floor.addColorStop(0, sc(275, 14)); floor.addColorStop(1, sc(260, 4));
    g.fillStyle = floor;
    g.fillRect(0, hz, W, H - hz);
    gridScroll = (gridScroll + dt * (0.5 + energy * 3 + pulse * 2.5)) % 1;
    g.globalCompositeOperation = 'lighter';
    const lineCol = sc(315 + Math.sin(drift) * 15, 58 + pulse * 22);
    for (let pass = 0; pass < 2; pass++) {
      g.strokeStyle = lineCol;
      g.globalAlpha = pass ? 1 : 0.35;
      g.beginPath();
      const rows = 14;
      for (let i = 0; i < rows; i++) {
        const p = (i + gridScroll) / rows;
        const y = hz + (H - hz) * p * p;
        g.moveTo(0, y); g.lineTo(W, y);
      }
      const cols = 22;
      for (let i = -cols; i <= cols; i++) {
        g.moveTo(W / 2 + i * W * 0.012, hz);
        g.lineTo(W / 2 + i * W * 0.16, H);
      }
      g.lineWidth = (pass ? 1.6 : 6) * dpr;
      g.stroke();
    }
    g.globalAlpha = 1;
    // Horizon glow
    const glow = g.createLinearGradient(0, hz - 30 * dpr, 0, hz + 30 * dpr);
    glow.addColorStop(0, 'rgba(0,0,0,0)'); glow.addColorStop(0.5, sc(320, 55, 0.5 + pulse * 0.4)); glow.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = glow;
    g.fillRect(0, hz - 30 * dpr, W, 60 * dpr);
    g.globalCompositeOperation = 'source-over';
  }

  /* --- Tunnel: rings rushing toward you, bending and pulsing with the beat --- */
  const RINGS = 34, GAP = 0.45;
  const rings = Array.from({ length: RINGS }, (_, i) => ({ z: 0.3 + i * GAP, id: i }));
  let travel = 0;
  const pathX = (d) => Math.sin(d * 0.21) * 0.9 + Math.sin(d * 0.07) * 1.4;
  const pathY = (d) => Math.cos(d * 0.17) * 0.6;
  function drawTunnel(dt) {
    const speed = 2.2 + energy * 9 + pulse * 7;
    travel += speed * dt;
    for (const r of rings) {
      r.z -= speed * dt;
      if (r.z < 0.3) { r.z += RINGS * GAP; r.id += RINGS; }
    }
    rings.sort((a, b) => a.z - b.z); // nearest first; nearer rings are bigger and get painted first
    const fov = Math.min(W, H) * 0.55;
    const camX = pathX(travel), camY = pathY(travel);
    g.fillStyle = `rgb(${vis.bg})`;
    g.fillRect(0, 0, W, H);
    const pts = 40;
    for (let ri = 0; ri < rings.length; ri++) {
      const r = rings[ri];
      const d = travel + r.z;
      const cx = W / 2 + ((pathX(d) - camX) / r.z) * fov * 0.5;
      const cy = H / 2 + ((pathY(d) - camY) / r.z) * fov * 0.5;
      const rad = fov / r.z;
      const twist = r.id * 0.18 + t * 0.4;
      g.beginPath();
      for (let i = 0; i <= pts; i++) {
        const a = (i / pts) * Math.PI * 2;
        const band = Math.floor(Math.abs(Math.sin(a / 2 + twist)) * 60);
        const v = smooth[band] || 0;
        const rr = rad * (1 + v * 0.35 + pulse * 0.05);
        const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
        i ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      const fadeK = Math.max(0, 1 - r.z / (RINGS * GAP));
      const light = 8 + 52 * fadeK * fadeK + pulse * 18 * fadeK;
      g.fillStyle = col((r.id % 2 ? 0 : 0.5) + (r.id % 7) * 0.02, r.id % 2 ? light : light * 0.55);
      g.fill();
      g.strokeStyle = col(0.25, Math.min(85, light + 25));
      g.lineWidth = Math.max(1, 3 * fadeK) * dpr;
      g.stroke();
    }
    // The far end of the tunnel
    const far = rings[rings.length - 1];
    g.fillStyle = `rgb(${vis.bg})`;
    g.beginPath();
    g.arc(W / 2 + ((pathX(travel + far.z) - camX) / far.z) * fov * 0.5, H / 2 + ((pathY(travel + far.z) - camY) / far.z) * fov * 0.5, fov / far.z * 0.9, 0, Math.PI * 2);
    g.fill();
  }

  /* --- Bars: solid mirrored bars across the whole screen --- */
  function drawBars() {
    const bgG = g.createLinearGradient(0, 0, 0, H);
    bgG.addColorStop(0, col(0.7, 6)); bgG.addColorStop(0.5, col(0.8, 14 + pulse * 10)); bgG.addColorStop(1, col(0.7, 6));
    g.fillStyle = bgG;
    g.fillRect(0, 0, W, H);
    const n = W < 700 * dpr ? 40 : 64;
    const gap = 2 * dpr, bw = (W - gap * (n - 1)) / n, mid = H / 2;
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < n; i++) {
      const v = Math.min(1, (smooth[Math.floor((i / n) * 90)] || 0) * (1.1 + pulse * 0.3));
      const h = Math.max(2 * dpr, v * mid * 0.96);
      peaks[i] = Math.max(h, peaks[i] - 120 * dpr * 0.016);
      const x = i * (bw + gap);
      const grad = g.createLinearGradient(0, mid - h, 0, mid + h);
      grad.addColorStop(0, col(i / n + 0.4, 70));
      grad.addColorStop(0.5, col(i / n, 50));
      grad.addColorStop(1, col(i / n + 0.4, 70));
      g.fillStyle = grad;
      g.fillRect(x, mid - h, bw, h * 2);
      g.fillStyle = col(i / n + 0.6, 85);
      g.fillRect(x, mid - peaks[i] - 3 * dpr, bw, 2 * dpr);
      g.fillRect(x, mid + peaks[i] + 1 * dpr, bw, 2 * dpr);
    }
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = 'rgba(255,255,255,0.5)';
    g.fillRect(0, mid - dpr, W, 2 * dpr);
  }

  /* --- Wave: thick, filled, layered waves --- */
  function drawWave() {
    g.fillStyle = `rgba(${vis.bg},0.35)`;
    g.fillRect(0, 0, W, H);
    const mid = H / 2, step = 6 * dpr;
    g.globalCompositeOperation = 'lighter';
    for (let layer = 0; layer < 3; layer++) {
      const amp = H * 0.46 * gainAuto * (1 - layer * 0.22) * (1 + pulse * 0.15);
      const off = layer * 90;
      g.beginPath();
      g.moveTo(0, mid);
      for (let x = 0; x <= W; x += step) {
        const i = Math.floor((x / W) * 1800) + off;
        const v = Math.abs((timeData[i % 2048] - 128) / 128);
        g.lineTo(x, mid - Math.min(mid * 0.98, v * amp + 2 * dpr));
      }
      for (let x = W; x >= 0; x -= step) {
        const i = Math.floor((x / W) * 1800) + off;
        const v = Math.abs((timeData[i % 2048] - 128) / 128);
        g.lineTo(x, mid + Math.min(mid * 0.98, v * amp + 2 * dpr));
      }
      g.closePath();
      const grad = g.createLinearGradient(0, 0, W, 0);
      grad.addColorStop(0, col(layer * 0.33, 50, 0.55));
      grad.addColorStop(1, col(layer * 0.33 + 0.5, 55, 0.55));
      g.fillStyle = grad;
      g.fill();
    }
    g.globalCompositeOperation = 'source-over';
  }

  /* --- Pulse Orb: one glowing orb that breathes with the bass, with soft rings on each beat --- */
  const ripples = [];
  let lastRipple = 0;
  function drawOrb(dt) {
    const cx = W / 2, cy = H / 2, M = Math.min(W, H);
    const bgG = g.createRadialGradient(cx, cy, 0, cx, cy, Math.hypot(W, H) / 2);
    bgG.addColorStop(0, col(0, 13 + pulse * 6)); bgG.addColorStop(1, `rgb(${vis.bg})`);
    g.fillStyle = bgG; g.fillRect(0, 0, W, H);
    if (lastBeat !== lastRipple) { lastRipple = lastBeat; ripples.push({ r: M * 0.2, a: 0.8 }); }
    if (!analyser || energy < 0.13) { if (!ripples.length || ripples[ripples.length - 1].r > M * 0.4) ripples.push({ r: M * 0.2, a: 0.5 }); }
    for (let i = ripples.length - 1; i >= 0; i--) {
      const rp = ripples[i];
      rp.r += dt * M * 0.35; rp.a -= dt * 0.45;
      if (rp.a <= 0) { ripples.splice(i, 1); continue; }
      g.beginPath(); g.arc(cx, cy, rp.r, 0, Math.PI * 2);
      g.strokeStyle = col(0.35, 65, rp.a); g.lineWidth = 3 * dpr; g.stroke();
    }
    const R = M * 0.2 * (1 + bass * 0.35 + pulse * 0.1);
    const glow = g.createRadialGradient(cx, cy, R * 0.6, cx, cy, R * 2.2);
    glow.addColorStop(0, col(0.15, 60, 0.45)); glow.addColorStop(1, col(0.15, 60, 0));
    g.fillStyle = glow; g.beginPath(); g.arc(cx, cy, R * 2.2, 0, Math.PI * 2); g.fill();
    // The orb's edge bends gently with the music
    const n = 72;
    g.beginPath();
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      const k = Math.abs(Math.sin(a * 1.5 + t * 0.3));
      const rr = R * (1 + (smooth[Math.floor(k * 30)] || 0) * 0.12 + Math.sin(a * 3 + t) * 0.02);
      const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    const body = g.createRadialGradient(cx - R * 0.3, cy - R * 0.35, R * 0.1, cx, cy, R * 1.1);
    body.addColorStop(0, col(0.1, 82)); body.addColorStop(0.5, col(0.2, 58)); body.addColorStop(1, col(0.5, 38));
    g.fillStyle = body; g.fill();
  }

  /* --- Aurora: slow ribbons of light that swell with the music --- */
  function drawAurora() {
    const bgG = g.createLinearGradient(0, 0, 0, H);
    bgG.addColorStop(0, `rgb(${vis.bg})`); bgG.addColorStop(1, col(0.3, 11));
    g.fillStyle = bgG; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 4; k++) {
      const base = H * (0.3 + k * 0.13);
      const lvl = smooth[k * 14 + 2] || 0;
      const thick = H * (0.06 + lvl * 0.16 + pulse * 0.02);
      const pts = [];
      for (let x = 0; x <= W + 12; x += 12 * dpr) {
        const y = base + Math.sin(x / W * 4 + t * 0.4 + k * 1.7) * H * 0.09 + Math.sin(x / W * 9 - t * 0.25 * (k + 1)) * H * 0.035 * (1 + lvl);
        pts.push([x, y]);
      }
      const grad = g.createLinearGradient(0, base - H * 0.3, 0, base + H * 0.3);
      grad.addColorStop(0, col(k * 0.25, 55, 0)); grad.addColorStop(0.5, col(k * 0.25, 58, 0.55)); grad.addColorStop(1, col(k * 0.25 + 0.2, 55, 0));
      g.fillStyle = grad;
      g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(x, y - thick) : g.moveTo(x, y - thick)));
      for (let i = pts.length - 1; i >= 0; i--) g.lineTo(pts[i][0], pts[i][1] + thick);
      g.closePath(); g.fill();
    }
    g.globalCompositeOperation = 'source-over';
  }

  /* --- Lava Lamp: soft blobs drifting up and down, growing with the music --- */
  const blobs = Array.from({ length: 7 }, (_, i) => ({ x: 0.2 + Math.random() * 0.6, y: Math.random(), vy: (Math.random() < 0.5 ? -1 : 1) * (0.03 + Math.random() * 0.04), r: 0.1 + Math.random() * 0.08, ph: Math.random() * 6, i }));
  function drawLava(dt) {
    const bgG = g.createLinearGradient(0, 0, 0, H);
    bgG.addColorStop(0, `rgb(${vis.bg})`); bgG.addColorStop(1, col(0, 15));
    g.fillStyle = bgG; g.fillRect(0, 0, W, H);
    const M = Math.min(W, H), speed = 1 + energy * 2.5;
    g.globalCompositeOperation = 'lighter';
    for (const b of blobs) {
      b.y += b.vy * dt * speed;
      if (b.y < 0.08 || b.y > 0.92) { b.vy *= -1; b.y = Math.max(0.08, Math.min(0.92, b.y)); }
      const x = (b.x + Math.sin(t * 0.2 + b.ph) * 0.08) * W, y = b.y * H;
      const r = M * b.r * (1 + (smooth[b.i * 9 + 3] || 0) * 0.6 + pulse * 0.08);
      const gr = g.createRadialGradient(x, y, 0, x, y, r * 1.6);
      gr.addColorStop(0, col(b.i / 7, 66, 1)); gr.addColorStop(0.55, col(b.i / 7, 56, 0.95)); gr.addColorStop(0.68, col(b.i / 7, 50, 0.5)); gr.addColorStop(1, col(b.i / 7, 45, 0));
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r * 1.6, 0, Math.PI * 2); g.fill();
    }
    g.globalCompositeOperation = 'source-over';
  }

  /* --- Mandala: rings of petals turning slowly, each ring following one part of the music --- */
  function drawMandala() {
    const cx = W / 2, cy = H / 2, M = Math.min(W, H);
    const bgG = g.createRadialGradient(cx, cy, 0, cx, cy, Math.hypot(W, H) / 2);
    bgG.addColorStop(0, col(0, 11)); bgG.addColorStop(1, `rgb(${vis.bg})`);
    g.fillStyle = bgG; g.fillRect(0, 0, W, H);
    for (let L = 5; L >= 1; L--) {
      const lvl = smooth[(L - 1) * 12 + 2] || 0;
      const n = 6 + L * 2, rr = M * (0.07 + L * 0.075) * (1 + lvl * 0.15);
      const len = M * (0.05 + L * 0.012) * (1 + lvl * 0.8 + pulse * 0.15);
      const rot = t * 0.12 * (L % 2 ? 1 : -1) + L;
      g.fillStyle = col(L / 5, 45 + L * 5, 0.9);
      for (let i = 0; i < n; i++) {
        const a = rot + (i / n) * Math.PI * 2;
        g.beginPath();
        g.ellipse(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, len, len * 0.42, a, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.beginPath(); g.arc(cx, cy, M * (0.06 + bass * 0.05 + pulse * 0.02), 0, Math.PI * 2);
    g.fillStyle = col(0.1, 75); g.fill();
  }

  /* --- Starfield: a calm cruise through the stars that speeds up with the beat --- */
  const starsF = Array.from({ length: 380 }, () => ({ x: (Math.random() - 0.5) * 2, y: (Math.random() - 0.5) * 2, z: Math.random() * 3 + 0.1, k: Math.random() }));
  function drawStars(dt) {
    g.fillStyle = `rgba(${vis.bg},0.55)`; g.fillRect(0, 0, W, H);
    const speed = 0.45 + energy * 1.8 + pulse * 1.4, f = Math.min(W, H) * 0.6;
    g.lineCap = 'round';
    for (const s of starsF) {
      const pz = s.z;
      s.z -= speed * dt;
      if (s.z < 0.05) { s.x = (Math.random() - 0.5) * 2; s.y = (Math.random() - 0.5) * 2; s.z = 3; continue; }
      const x = W / 2 + (s.x / s.z) * f, y = H / 2 + (s.y / s.z) * f;
      const px = W / 2 + (s.x / pz) * f, py = H / 2 + (s.y / pz) * f;
      if (x < 0 || x > W || y < 0 || y > H) { s.z = 0; continue; }
      const near = 1 - s.z / 3;
      const c2 = col(s.k, 62 + near * 30, 0.45 + near * 0.55);
      const size = (0.8 + near * near * 3.2) * dpr;
      g.strokeStyle = c2; g.lineWidth = size;
      g.beginPath(); g.moveTo(px - (x - px) * 2, py - (y - py) * 2); g.lineTo(x, y); g.stroke();
      g.fillStyle = c2; g.beginPath(); g.arc(x, y, size * 0.75, 0, Math.PI * 2); g.fill();
    }
  }

  function drawMini() {
    const w = mini.width, h = mini.height, n = 19, bw = w / n;
    mg.clearRect(0, 0, w, h);
    mg.fillStyle = vis.lcd;
    for (let i = 0; i < n; i++) {
      const segs = Math.round((smooth[Math.floor((i / n) * 80)] || 0) * 7);
      for (let s = 0; s < segs; s++) mg.fillRect(i * bw + 1, h - (s + 1) * (h / 7) + 1, bw - 2, h / 7 - 2);
    }
  }

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    t += dt;
    readData(dt);
    drift += dt * (0.1 + energy * 0.6 + pulse * 0.5);
    if (auto) {
      autoTimer += dt;
      if (autoTimer > 25) {
        autoTimer = 0; autoIndex = (autoIndex + 1) % MODES.length; mode = MODES[autoIndex];
        $('modeLabel').textContent = 'AUTO · ' + LABELS[mode];
      }
    }
    if (mode === 'synthwave') drawSynthwave(dt);
    else if (mode === 'tunnel') drawTunnel(dt);
    else if (mode === 'bars') drawBars();
    else if (mode === 'wave') drawWave();
    else if (mode === 'orb') drawOrb(dt);
    else if (mode === 'aurora') drawAurora();
    else if (mode === 'lava') drawLava(dt);
    else if (mode === 'mandala') drawMandala();
    else drawStars(dt);
    drawMini();
    requestAnimationFrame(frame);
  }

  /* ---------------- Player ---------------- */
  let tracks = [], cur = -1, shuffle = false, repeat = false;
  const prettify = (name) => {
    let s = decodeURIComponent(name).replace(/\.[^.]+$/, '');
    if (!/\s/.test(s)) s = s.replace(/[._]+/g, ' '); // GitHub turns spaces into dots in uploaded file names
    return s.replace(/_+/g, ' ').replace(/^\d{1,3}\s*[-.)]?\s+/, '').trim() || name;
  };

  async function loadSongs() {
    try {
      const r = await fetch('songs/songs.json', { cache: 'no-cache' });
      if (!r.ok) return { songs: [] };
      const data = await r.json();
      const list = Array.isArray(data) ? data : (data.songs || []);
      const songs = list.map((s) => {
        if (typeof s === 'string') s = { file: s };
        const src = s.url || ('songs/' + encodeURIComponent(s.file));
        return { title: s.title || prettify(s.file || s.url.split('/').pop()), src, external: !!s.url };
      });
      return { songs, label: data.label || '' };
    } catch (e) {
      return { songs: [] };
    }
  }

  function renderList() {
    const ol = $('playlist');
    ol.innerHTML = '';
    tracks.forEach((tr, i) => {
      const li = document.createElement('li');
      if (i === cur) li.className = 'cur';
      const n = document.createElement('span'); n.className = 'n'; n.textContent = (i + 1) + '.';
      const s = document.createElement('span'); s.className = 't'; s.textContent = tr.title;
      li.append(n, s);
      li.addEventListener('click', () => playIndex(i));
      ol.appendChild(li);
    });
    $('emptyHint').hidden = tracks.length > 0;
    $('listCount').textContent = `${tracks.length} TRACK${tracks.length === 1 ? '' : 'S'}`;
    $('trackNum').textContent = tracks.length ? `${String(cur + 1 || '-').padStart(2, '0')}/${String(tracks.length).padStart(2, '0')}` : '--/--';
  }

  function setMarquee(text) {
    const m = $('marquee');
    m.textContent = `${text}  ***  ${text}  ***`;
    m.style.animation = 'none'; void m.offsetWidth; m.style.animation = '';
  }

  function useElement(el) {
    if (audio !== el) { audio.pause(); audio = el; }
  }
  function playIndex(i, forcePlain) {
    if (!tracks.length) return;
    cur = (i + tracks.length) % tracks.length;
    ensureAudio();
    const tr = tracks[cur];
    useElement(forcePlain || tr.noViz ? plainAudio : graphAudio);
    audio.volume = audio === plainAudio ? volume() : 1;
    audio.src = tr.src;
    audio.play().catch(() => {});
    setMarquee(`${cur + 1}. ${tr.title}`);
    $('vizBadge').classList.toggle('off', audio === plainAudio);
    renderList();
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: tr.title, artist: 'Retro Player' });
  }
  function next() {
    if (!tracks.length) return;
    if (shuffle && tracks.length > 1) {
      let j; do { j = Math.floor(Math.random() * tracks.length); } while (j === cur);
      playIndex(j);
    } else playIndex(cur + 1);
  }
  function prev() {
    if (audio.currentTime > 3) audio.currentTime = 0; else playIndex(cur - 1);
  }
  function play() {
    ensureAudio();
    if (cur < 0 || !audio.src) return playIndex(cur < 0 ? 0 : cur);
    audio.play().catch(() => {});
  }
  function stop() { audio.pause(); audio.currentTime = 0; }
  const togglePlay = () => (audio.paused ? play() : audio.pause());

  const fmt = (s) => (isFinite(s) ? `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '00:00');
  let seeking = false;
  [graphAudio, plainAudio].forEach((el) => {
    el.addEventListener('timeupdate', () => {
      if (el !== audio) return;
      $('time').textContent = fmt(el.currentTime);
      if (!seeking && el.duration) $('seek').value = (el.currentTime / el.duration) * 1000;
    });
    el.addEventListener('play', () => { if (el === audio) $('stateIcon').textContent = '▶'; });
    el.addEventListener('pause', () => { if (el === audio) $('stateIcon').textContent = el.currentTime ? '❚❚' : '■'; });
    el.addEventListener('ended', () => {
      if (el !== audio) return;
      if (repeat) { el.currentTime = 0; el.play(); }
      else if (shuffle || cur < tracks.length - 1) next();
      else $('stateIcon').textContent = '■';
    });
    el.addEventListener('error', () => {
      if (el !== audio || cur < 0) return;
      const tr = tracks[cur];
      if (el === graphAudio && tr.external && !tr.noViz) {
        tr.noViz = true; // The host doesn't allow the visualizer to read it: play it plain instead.
        playIndex(cur, true);
      } else setMarquee(`Couldn't play ${tr.title}`);
    });
  });
  $('seek').addEventListener('input', () => { seeking = true; });
  $('seek').addEventListener('change', () => {
    if (audio.duration) audio.currentTime = ($('seek').value / 1000) * audio.duration;
    seeking = false;
  });
  $('play').addEventListener('click', play);
  $('pause').addEventListener('click', () => audio.pause());
  $('stop').addEventListener('click', stop);
  $('next').addEventListener('click', next);
  $('prev').addEventListener('click', prev);
  $('shuffle').addEventListener('click', (e) => { shuffle = !shuffle; e.currentTarget.classList.toggle('on', shuffle); });
  $('repeat').addEventListener('click', (e) => { repeat = !repeat; e.currentTarget.classList.toggle('on', repeat); });
  $('volume').addEventListener('input', () => {
    if (master) master.gain.value = volume();
    plainAudio.volume = volume();
    store.set('volume', volume());
  });
  $('fileInput').addEventListener('change', (e) => {
    const files = [...e.target.files];
    if (!files.length) return;
    const start = tracks.length;
    files.forEach((f) => tracks.push({ title: prettify(f.name) + ' (this device)', src: URL.createObjectURL(f) }));
    playIndex(start);
    e.target.value = '';
  });
  if ('mediaSession' in navigator) {
    const set = (a, fn) => { try { navigator.mediaSession.setActionHandler(a, fn); } catch (e) {} };
    set('play', play); set('pause', () => audio.pause()); set('nexttrack', next); set('previoustrack', prev);
  }

  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target.tagName === 'INPUT') return;
    if (e.key === ' ') { e.preventDefault(); togglePlay(); }
    else if (e.key === 'ArrowRight') next();
    else if (e.key === 'ArrowLeft') prev();
  });

  /* ---------------- Start ---------------- */
  $('volume').value = store.get('volume', '0.8');
  plainAudio.volume = volume();
  applyColors(store.get('skin', 'miami'));
  resize();
  setMode(store.get('vizMode', 'synthwave'));
  requestAnimationFrame(frame);
  loadSongs().then(({ songs, label }) => {
    tracks = songs;
    $('listWeek').textContent = label ? label.toUpperCase() : '';
    renderList();
    if (songs.length) setMarquee(`${songs.length} songs loaded. Press play`);
  });
})();
