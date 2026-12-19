/* ════════════════════════════════════════════════════════════════
   scenes.js — synthetic sample footage
   Three hand-drawn canvas scenes stand in for real video files so
   the prototype can play, scrub and grade without shipping media.
   Every frame is a pure function of (scene, t): deterministic.
   ════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /* ── 1 · Coastline at golden hour ───────────────────────────── */
  function drawCoast(ctx, W, H, t) {
    const horizon = H * 0.60;
    let g = ctx.createLinearGradient(0, 0, 0, horizon);
    g.addColorStop(0, '#27264a');
    g.addColorStop(0.36, '#693c5c');
    g.addColorStop(0.66, '#c55d4d');
    g.addColorStop(0.87, '#f08f55');
    g.addColorStop(1, '#ffd18c');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, horizon + 1);

    const sx = W * 0.64, sy = H * 0.552 + Math.sin(t * 0.3) * H * 0.003;

    // sun halo
    let rg = ctx.createRadialGradient(sx, sy, 0, sx, sy, H * 0.46);
    rg.addColorStop(0, 'rgba(255,228,164,.95)');
    rg.addColorStop(0.16, 'rgba(255,196,120,.55)');
    rg.addColorStop(0.5, 'rgba(240,122,74,.17)');
    rg.addColorStop(1, 'rgba(240,122,74,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, W, horizon + H * 0.08);

    // sun disc
    ctx.beginPath();
    ctx.arc(sx, sy, H * 0.054, 0, Math.PI * 2);
    ctx.fillStyle = '#FFEBBE';
    ctx.fill();

    // clouds
    for (let i = 0; i < 8; i++) {
      const r = rng(140 + i * 17);
      const drift = (r() * 1.5 + t * 0.0035 * (i % 3 + 1)) % 1.5;
      const cx = (drift - 0.18) * W;
      const cy = H * (0.10 + r() * 0.34);
      const cw = W * (0.10 + r() * 0.2);
      const ch = H * (0.014 + r() * 0.02);
      const cr = 215 + Math.floor(r() * 30);
      const cg = 128 + Math.floor(r() * 46);
      const cb = 128 + Math.floor(r() * 44);
      ctx.fillStyle = 'rgba(' + cr + ',' + cg + ',' + cb + ',' + (0.14 + r() * 0.16).toFixed(3) + ')';
      ctx.beginPath(); ctx.ellipse(cx, cy, cw, ch, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(cx + cw * 0.42, cy + ch * 0.45, cw * 0.62, ch * 0.72, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(cx - cw * 0.5, cy + ch * 0.3, cw * 0.45, ch * 0.55, 0, 0, Math.PI * 2); ctx.fill();
    }

    // sea
    g = ctx.createLinearGradient(0, horizon, 0, H);
    g.addColorStop(0, '#3b2e50');
    g.addColorStop(0.34, '#2b2d4c');
    g.addColorStop(1, '#12182b');
    ctx.fillStyle = g;
    ctx.fillRect(0, horizon, W, H - horizon);

    // shimmer path under the sun
    for (let i = 0; i < 28; i++) {
      const r = rng(700 + i * 5);
      const yy = horizon + (i + 0.4) * H * 0.0135;
      const ww = W * (0.03 + r() * 0.085) * Math.max(0.25, 1 - i * 0.028);
      const sway = Math.sin(t * (0.6 + r() * 0.8) + i * 1.7) * W * 0.016 * (0.4 + i * 0.05) * (0.4 + r());
      ctx.fillStyle = 'rgba(255,' + (198 + Math.floor(r() * 36)) + ',' + (128 + Math.floor(r() * 36)) + ',' + (0.32 * Math.max(0.15, 1 - i * 0.032)).toFixed(3) + ')';
      ctx.fillRect(sx - ww / 2 + sway, yy, ww, Math.max(1, H * 0.0042));
    }
    ctx.fillStyle = 'rgba(255,214,150,.28)';
    ctx.fillRect(0, horizon - H * 0.0012, W, H * 0.0032);

    // headland silhouette + lighthouse
    ctx.fillStyle = '#1c1a2b';
    ctx.beginPath();
    ctx.moveTo(0, horizon + 1);
    ctx.lineTo(0, H * 0.46);
    ctx.bezierCurveTo(W * 0.06, H * 0.435, W * 0.12, H * 0.45, W * 0.2, H * 0.5);
    ctx.lineTo(W * 0.31, horizon + 1);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#14121e';
    ctx.fillRect(W * 0.112, H * 0.405, W * 0.009, H * 0.06);
    ctx.fillStyle = '#FFD98A';
    ctx.beginPath(); ctx.arc(W * 0.1165, H * 0.405, W * 0.0042, 0, Math.PI * 2); ctx.fill();

    // foreground beach
    ctx.fillStyle = '#120f19';
    ctx.beginPath();
    ctx.moveTo(0, H);
    ctx.lineTo(0, H * 0.9);
    ctx.quadraticCurveTo(W * 0.3, H * 0.935, W * 0.62, H * 0.875);
    ctx.quadraticCurveTo(W * 0.85, H * 0.84, W, H * 0.885);
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();

    // foam lines
    ctx.lineWidth = Math.max(1.5, H * 0.003);
    for (let i = 0; i < 3; i++) {
      ctx.strokeStyle = 'rgba(255,220,180,' + (0.2 - i * 0.05).toFixed(2) + ')';
      ctx.beginPath();
      for (let x = 0; x <= W; x += W / 26) {
        const y = H * (0.865 + i * 0.042) + Math.sin(x * 0.006 + t * (0.9 + i * 0.3)) * H * 0.007;
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // birds
    ctx.strokeStyle = 'rgba(28,22,36,.85)';
    ctx.lineWidth = Math.max(1.6, H * 0.0022);
    ctx.lineCap = 'round';
    for (let i = 0; i < 5; i++) {
      const r = rng(330 + i * 11);
      const bx = ((r() * W + t * (9 + r() * 14)) % (W * 1.2)) - W * 0.1;
      const by = H * (0.15 + r() * 0.24) + Math.sin(t * 0.7 + i * 1.3) * H * 0.009;
      const s = W * (0.009 + r() * 0.007);
      const flap = 0.45 + 0.4 * Math.sin(t * 5 + i * 2.1);
      ctx.beginPath();
      ctx.moveTo(bx - s, by - s * flap);
      ctx.quadraticCurveTo(bx - s * 0.4, by - s * 0.5, bx, by);
      ctx.quadraticCurveTo(bx + s * 0.4, by - s * 0.5, bx + s, by - s * flap);
      ctx.stroke();
    }
  }

  /* ── 2 · Boardwalk at dusk ──────────────────────────────────── */
  function drawBoardwalk(ctx, W, H, t) {
    const vy = H * 0.565, vx = W * 0.55;

    let g = ctx.createLinearGradient(0, 0, 0, vy);
    g.addColorStop(0, '#121a3a');
    g.addColorStop(0.44, '#393168');
    g.addColorStop(0.78, '#8c4b73');
    g.addColorStop(1, '#f2975f');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, vy + 1);

    // early stars
    for (let i = 0; i < 26; i++) {
      const r = rng(900 + i * 3);
      const x = r() * W, y = r() * vy * 0.55;
      const tw = 0.35 + 0.3 * Math.sin(t * (0.8 + r() * 1.6) + i);
      ctx.fillStyle = 'rgba(255,244,220,' + Math.max(0, tw).toFixed(2) + ')';
      ctx.fillRect(x, y, 1.6, 1.6);
    }

    // afterglow at vanishing point
    let rg = ctx.createRadialGradient(vx, vy, 0, vx, vy, W * 0.46);
    rg.addColorStop(0, 'rgba(255,190,122,.62)');
    rg.addColorStop(0.36, 'rgba(240,122,94,.22)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, W, vy);

    // sea
    g = ctx.createLinearGradient(0, vy, 0, H);
    g.addColorStop(0, '#251f3e');
    g.addColorStop(0.5, '#191b33');
    g.addColorStop(1, '#101223');
    ctx.fillStyle = g;
    ctx.fillRect(0, vy, W, H - vy);

    // reflections on water
    for (let i = 0; i < 20; i++) {
      const r = rng(60 + i * 7);
      const f = i / 20;
      const y = vy + (H - vy) * f * 0.92;
      const w = W * (0.012 + r() * 0.055) * (1 + f);
      ctx.fillStyle = 'rgba(255,186,126,' + (0.22 * (1 - f)).toFixed(3) + ')';
      ctx.fillRect(vx - w / 2 + Math.sin(t * 0.8 + i) * W * 0.006, y, w, Math.max(1, H * 0.004));
    }

    // boardwalk deck
    const topL = vx - W * 0.052, topR = vx + W * 0.052;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(topL, vy); ctx.lineTo(topR, vy);
    ctx.lineTo(W * 1.06, H); ctx.lineTo(-W * 0.06, H);
    ctx.closePath();
    ctx.clip();

    g = ctx.createLinearGradient(0, vy, 0, H);
    g.addColorStop(0, '#2c2436');
    g.addColorStop(0.5, '#3c2e35');
    g.addColorStop(1, '#1b1419');
    ctx.fillStyle = g;
    ctx.fillRect(0, vy, W, H - vy);

    // plank seams
    const N = 19;
    for (let i = 0; i <= N; i++) {
      const f = Math.pow(i / N, 2.1);
      const y = vy + (H - vy) * f;
      ctx.strokeStyle = 'rgba(9,7,10,' + (0.22 + f * 0.45).toFixed(2) + ')';
      ctx.lineWidth = Math.max(1, H * 0.0018 * (0.4 + f));
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }

    // warm lamp streaks on the planks
    for (let i = 0; i < 9; i++) {
      const r = rng(110 + i * 9);
      const f = Math.pow((i + 0.5) / 9, 2.1);
      const y = vy + (H - vy) * f;
      const w = W * (0.03 + r() * 0.03) * (0.4 + f);
      ctx.fillStyle = 'rgba(255,178,112,' + (0.08 + f * 0.23).toFixed(3) + ')';
      ctx.fillRect(vx - w / 2 + Math.sin(t * 1.1 + i) * W * 0.004, y + H * 0.004, w, Math.max(1, H * 0.005 * f + 0.6));
    }

    // railing silhouettes + lamps on both sides
    for (let side = -1; side <= 1; side += 2) {
      const posts = [];
      for (let i = 0; i < 9; i++) {
        const f = Math.pow((i + 1) / 9, 2.0);
        const y = vy + (H - vy) * f;
        const x = vx + side * (W * 0.054 + W * 0.52 * f);
        const ph = H * (0.028 + 0.30 * f);
        posts.push({ x: x, y: y, top: y - ph, f: f });
      }
      // handrail
      ctx.strokeStyle = 'rgba(10,8,12,.9)';
      ctx.lineWidth = Math.max(1.5, H * 0.007);
      ctx.beginPath();
      posts.forEach(function (p, i) { if (i === 0) ctx.moveTo(p.x, p.top + H * 0.012); else ctx.lineTo(p.x, p.top + H * 0.012); });
      ctx.stroke();
      posts.forEach(function (p, i) {
        ctx.strokeStyle = 'rgba(10,8,12,.94)';
        ctx.lineWidth = Math.max(1.5, H * 0.012 * p.f);
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x, p.top); ctx.stroke();
        if (i % 2 === 0) {
          const sway = Math.sin(t * 1.2 + i + side) * W * 0.002;
          const lx = p.x + sway, ly = p.top;
          const rad = H * (0.010 + 0.024 * p.f);
          const lg = ctx.createRadialGradient(lx, ly, 0, lx, ly, rad * 4.2);
          lg.addColorStop(0, 'rgba(255,222,150,.95)');
          lg.addColorStop(0.22, 'rgba(255,188,104,.5)');
          lg.addColorStop(1, 'rgba(255,166,84,0)');
          ctx.fillStyle = lg;
          ctx.beginPath(); ctx.arc(lx, ly, rad * 4.2, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#FFE6AE';
          ctx.beginPath(); ctx.arc(lx, ly, rad * 0.55, 0, Math.PI * 2); ctx.fill();
        }
      });
    }
    ctx.restore();

    // overhead string lights
    ctx.strokeStyle = 'rgba(12,9,14,.86)';
    ctx.lineWidth = H * 0.003;
    ctx.beginPath();
    for (let i = 0; i <= 48; i++) {
      const f = i / 48;
      const x = W * (0.015 + 0.97 * f);
      const y = H * 0.07 + Math.sin(f * Math.PI) * H * 0.115 + Math.sin(t * 0.9 + f * 6) * H * 0.004;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    for (let i = 2; i < 48; i += 3) {
      const r = rng(500 + i);
      const f = i / 48;
      const x = W * (0.015 + 0.97 * f);
      const y = H * 0.07 + Math.sin(f * Math.PI) * H * 0.115 + Math.sin(t * 0.9 + f * 6) * H * 0.004;
      const rad = H * (0.014 + r() * 0.012) * (0.85 + 0.15 * Math.sin(t * 1.6 + i));
      const lg = ctx.createRadialGradient(x, y + rad * 0.6, 0, x, y + rad * 0.6, rad * 3.4);
      lg.addColorStop(0, 'rgba(255,224,158,.95)');
      lg.addColorStop(0.2, 'rgba(255,184,100,.5)');
      lg.addColorStop(1, 'rgba(255,160,80,0)');
      ctx.fillStyle = lg;
      ctx.beginPath(); ctx.arc(x, y + rad * 0.6, rad * 3.4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#FFEFC8';
      ctx.beginPath(); ctx.arc(x, y + rad * 0.6, rad * 0.6, 0, Math.PI * 2); ctx.fill();
    }

    // distant pier posts on the horizon
    ctx.fillStyle = 'rgba(10,8,16,.85)';
    for (let i = 0; i < 10; i++) {
      const r = rng(780 + i);
      const x = vx + (r() - 0.5) * W * 0.5;
      const h = H * (0.008 + r() * 0.022) * (1 - Math.abs(x - vx) / (W * 0.5));
      ctx.fillRect(x, vy - h, Math.max(1.5, W * 0.0024), h);
    }
  }

  /* ── 3 · Rooftop at night ───────────────────────────────────── */
  function drawRooftop(ctx, W, H, t) {
    const horizon = H * 0.66;

    let g = ctx.createLinearGradient(0, 0, 0, horizon);
    g.addColorStop(0, '#070a1e');
    g.addColorStop(0.5, '#141a3e');
    g.addColorStop(0.86, '#33285a');
    g.addColorStop(1, '#5c3a62');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, horizon + 1);

    // stars
    for (let i = 0; i < 110; i++) {
      const r = rng(1300 + i * 5);
      const x = r() * W, y = r() * horizon * 0.82;
      const tw = 0.35 + 0.45 * Math.sin(t * (0.6 + r() * 1.8) + i * 1.9);
      const sz = r() > 0.9 ? 2.4 : 1.5;
      ctx.fillStyle = 'rgba(255,244,224,' + Math.max(0.05, tw).toFixed(2) + ')';
      ctx.fillRect(x, y, sz, sz);
    }

    // moon
    const mx = W * 0.79, my = H * 0.17;
    let mg = ctx.createRadialGradient(mx, my, 0, mx, my, H * 0.3);
    mg.addColorStop(0, 'rgba(255,244,214,.55)');
    mg.addColorStop(0.28, 'rgba(210,210,240,.14)');
    mg.addColorStop(1, 'rgba(160,170,230,0)');
    ctx.fillStyle = mg;
    ctx.beginPath(); ctx.arc(mx, my, H * 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#F6EEDB';
    ctx.beginPath(); ctx.arc(mx, my, H * 0.048, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(40,40,70,.12)';
    ctx.beginPath(); ctx.arc(mx - H * 0.014, my - H * 0.006, H * 0.012, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(mx + H * 0.014, my + H * 0.012, H * 0.016, 0, Math.PI * 2); ctx.fill();

    // far skyline
    for (let layer = 0; layer < 2; layer++) {
      const baseY = horizon + layer * H * 0.03;
      const count = layer === 0 ? 26 : 20;
      for (let i = 0; i < count; i++) {
        const r = rng(2000 + layer * 100 + i * 7);
        const bw = W * (0.018 + r() * 0.042);
        const bx = (i / count) * W * 1.04 - W * 0.02 + (r() - 0.5) * W * 0.02;
        const bh = H * (layer === 0 ? 0.06 + r() * 0.17 : 0.045 + r() * 0.115);
        ctx.fillStyle = layer === 0 ? '#15162f' : '#0b0d20';
        ctx.fillRect(bx, baseY - bh, bw, bh + H * 0.05);
        // windows
        if (layer === 1) {
          const cols = Math.max(2, Math.floor(bw / (W * 0.011)));
          const rows = Math.max(2, Math.floor(bh / (H * 0.024)));
          for (let cx = 0; cx < cols; cx++) {
            for (let cy = 0; cy < rows; cy++) {
              const wr = rng(3000 + i * 31 + cx * 7 + cy * 3 + layer * 500);
              if (wr() > 0.62) {
                const flick = wr() > 0.9 ? 0.55 + 0.35 * Math.sin(t * 2.2 + i + cx) : 0.9;
                ctx.fillStyle = 'rgba(255,' + (190 + Math.floor(wr() * 40)) + ',' + (110 + Math.floor(wr() * 50)) + ',' + (flick * 0.85).toFixed(2) + ')';
                ctx.fillRect(bx + (cx + 0.5) * (bw / cols) - W * 0.0022, baseY - bh + (cy + 0.5) * (bh / rows) - H * 0.004, W * 0.0046, H * 0.008);
              }
            }
          }
        }
      }
    }

    // horizon haze
    g = ctx.createLinearGradient(0, horizon - H * 0.12, 0, horizon + H * 0.04);
    g.addColorStop(0, 'rgba(255,160,110,0)');
    g.addColorStop(0.7, 'rgba(255,150,110,.14)');
    g.addColorStop(1, 'rgba(255,150,110,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, horizon - H * 0.12, W, H * 0.16);

    // rooftop floor
    ctx.fillStyle = '#080914';
    ctx.fillRect(0, horizon, W, H - horizon);
    ctx.fillStyle = 'rgba(255,170,120,.06)';
    ctx.fillRect(0, horizon, W, 2);

    // ledge + railing
    const railY = H * 0.78;
    ctx.fillStyle = '#0a0b17';
    ctx.fillRect(0, railY, W, H * 0.035);
    ctx.fillRect(0, railY - H * 0.11, W, H * 0.012);
    ctx.fillStyle = '#0c0d1b';
    for (let i = 0; i <= 14; i++) {
      const x = W * (i / 14) * 1.04 - W * 0.02;
      ctx.fillRect(x, railY - H * 0.11, W * 0.008, H * 0.12);
    }

    // water tank silhouette (left)
    ctx.fillStyle = '#070812';
    ctx.fillRect(W * 0.055, H * 0.37, W * 0.105, H * 0.125);
    roundRect(ctx, W * 0.045, H * 0.345, W * 0.125, H * 0.038, H * 0.014);
    ctx.fill();
    ctx.fillRect(W * 0.062, H * 0.495, W * 0.012, H * 0.115);
    ctx.fillRect(W * 0.14, H * 0.495, W * 0.012, H * 0.115);
    ctx.strokeStyle = '#070812';
    ctx.lineWidth = Math.max(2, H * 0.004);
    ctx.beginPath(); ctx.moveTo(W * 0.068, H * 0.5); ctx.lineTo(W * 0.145, H * 0.6); ctx.moveTo(W * 0.146, H * 0.5); ctx.lineTo(W * 0.07, H * 0.6); ctx.stroke();

    // two mugs on the ledge — tiny, human
    ctx.fillStyle = '#11121f';
    roundRect(ctx, W * 0.70, railY - H * 0.042, W * 0.022, H * 0.042, 4); ctx.fill();
    roundRect(ctx, W * 0.735, railY - H * 0.036, W * 0.020, H * 0.036, 4); ctx.fill();
    ctx.strokeStyle = '#11121f'; ctx.lineWidth = H * 0.005;
    ctx.beginPath(); ctx.arc(W * 0.7, railY - H * 0.024, H * 0.012, Math.PI * 0.5, Math.PI * 1.5); ctx.stroke();

    // steam
    ctx.strokeStyle = 'rgba(220,225,245,.10)';
    ctx.lineWidth = Math.max(1.5, H * 0.003);
    for (let i = 0; i < 2; i++) {
      const sx = W * (0.711 + i * 0.035);
      ctx.beginPath();
      for (let y = 0; y <= H * 0.075; y += H * 0.008) {
        const x = sx + Math.sin(y * 0.09 + t * 1.4 + i * 2) * W * 0.006;
        if (y === 0) ctx.moveTo(x, railY - H * 0.048 - y); else ctx.lineTo(x, railY - H * 0.048 - y);
      }
      ctx.stroke();
    }

    // foreground string lights (top)
    for (let row = 0; row < 2; row++) {
      ctx.strokeStyle = 'rgba(8,7,14,.9)';
      ctx.lineWidth = H * 0.0035;
      ctx.beginPath();
      for (let i = 0; i <= 44; i++) {
        const f = i / 44;
        const x = W * (0.02 + 0.96 * f);
        const y = (row === 0 ? H * 0.05 : -H * 0.015) + Math.sin(f * Math.PI) * H * (0.075 + row * 0.03) + Math.sin(t * 0.8 + f * 7 + row) * H * 0.003;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      for (let i = 2; i < 44; i += row === 0 ? 4 : 5) {
        const r = rng(4100 + row * 400 + i);
        const f = i / 44;
        const x = W * (0.02 + 0.96 * f);
        const y = (row === 0 ? H * 0.05 : -H * 0.015) + Math.sin(f * Math.PI) * H * (0.075 + row * 0.03) + Math.sin(t * 0.8 + f * 7 + row) * H * 0.003;
        const rad = H * (0.012 + r() * 0.012) * (0.85 + 0.15 * Math.sin(t * 1.5 + i + row));
        const lg = ctx.createRadialGradient(x, y + rad * 0.5, 0, x, y + rad * 0.5, rad * 3.2);
        lg.addColorStop(0, 'rgba(255,220,150,.95)');
        lg.addColorStop(0.22, 'rgba(255,180,98,.45)');
        lg.addColorStop(1, 'rgba(255,160,80,0)');
        ctx.fillStyle = lg;
        ctx.beginPath(); ctx.arc(x, y + rad * 0.5, rad * 3.2, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#FFEDC6';
        ctx.beginPath(); ctx.arc(x, y + rad * 0.5, rad * 0.55, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  window.SCENES = {
    coast: drawCoast,
    boardwalk: drawBoardwalk,
    rooftop: drawRooftop
  };
  window.rng = rng;
})();
