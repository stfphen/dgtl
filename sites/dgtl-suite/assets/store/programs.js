// What the television shows: one short looping programme per app, drawn on a canvas.
// Each is an illustration of the job the app does, not a recording of its interface.
const W = 800, H = 600, TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), ease = t => 1 - (1 - clamp(t)) ** 3;
const wave = (i, k = 0) => .5 + .5 * Math.sin(i * .9 + k) * Math.sin(i * .37 + k * 1.7) * Math.cos(i * .13 + k);
const font = (g, size, weight = 700) => { g.font = `${weight} ${size}px Manrope, Arial, sans-serif`; };
const round = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };

// Six small pictures that stand in for footage.
function shot(g, k, x, y, w, h, ink) {
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); g.scale(w / 160, h / 100);
  const sky = (a, b) => { const f = g.createLinearGradient(0, 0, 0, 100); f.addColorStop(0, a); f.addColorStop(1, b); g.fillStyle = f; g.fillRect(0, 0, 160, 100); };
  const dot = (cx, cy, r, c) => { g.fillStyle = c; g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.fill(); };
  const poly = (c, ...p) => { g.fillStyle = c; g.beginPath(); p.forEach(([a, b], i) => i ? g.lineTo(a, b) : g.moveTo(a, b)); g.fill(); };
  switch (k % 6) {
    case 0: sky('#3b2f1a', ink); dot(108, 58, 19, '#fff6d8'); poly('#1a1510', [0, 100], [0, 70], [42, 48], [86, 74], [124, 60], [160, 78], [160, 100]); break; // golden hour
    case 1: sky('#101218', '#3a3d46'); [[6, 40], [30, 62], [50, 34], [78, 74], [100, 48], [130, 60]].forEach(([a, b], i) => { g.fillStyle = '#08090c'; g.fillRect(a, 100 - b, 22, b); g.fillStyle = '#d9d2bd'; for (let n = 0; n < 8; n++) if ((n * 7 + i) % 3) g.fillRect(a + 4 + n % 2 * 9, 106 - b + (n >> 1) * 11, 4, 5); }); break; // skyline
    case 2: sky('#d8d6cf', '#8d8b85'); dot(80, 40, 15, '#17171a'); poly('#17171a', [44, 100], [56, 64], [80, 56], [104, 64], [116, 100]); break; // portrait
    case 3: sky('#22242b', '#0a0a0c'); poly('#3b3d45', [58, 44], [102, 44], [160, 100], [0, 100]); for (let i = 0; i < 4; i++) poly('#f3f0e4', [79 - i, 50 + i * 13], [81 + i, 50 + i * 13], [82 + i * 1.6, 58 + i * 13], [78 - i * 1.6, 58 + i * 13]); break; // road
    case 4: sky('#0b0b0d', '#1c1c21'); for (const [a, c] of [[30, '#fff'], [80, ink], [130, '#fff']]) { g.globalAlpha = .3; poly(c, [a - 3, 0], [a + 3, 0], [a + 26, 78], [a - 26, 78]); g.globalAlpha = 1; } g.fillStyle = '#000'; for (let i = 0; i < 16; i++) { g.beginPath(); g.arc(i * 11, 100, 7 + i * 5 % 4, 0, TAU); g.fill(); } break; // stage
    default: sky(ink, '#4c3d14'); dot(40, 28, 11, '#fff6d8'); for (let r = 0; r < 4; r++) { g.fillStyle = `rgba(10,10,12,${.25 + r * .2})`; g.beginPath(); g.moveTo(0, 100); for (let a = 0; a <= 160; a += 8) g.lineTo(a, 56 + r * 11 + Math.sin(a * .06 + r * 2) * 5); g.lineTo(160, 100); g.fill(); } // sea at golden hour
  }
  g.restore();
}

const programs = {
  clipvault(g, t, ink) { // everything in the library, then only what was asked for
    const cw = 172, ch = 112, u = t % 9, typed = 'golden hour'.slice(0, Math.floor(clamp((u - 1.2) / 1.4) * 11)), found = ease((u - 3) / .7) * (1 - ease((u - 8.3) / .6));
    for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) {
      const k = (c * 3 + r * 5 + (r * c) % 4) % 6, hit = k === 0 || k === 5, x = -40 + c * (cw + 8), y = 60 + r * (ch + 8) - (t * 9) % 40;
      g.globalAlpha = hit ? 1 : 1 - found * .84; shot(g, k, x, y, cw, ch, ink); g.globalAlpha = 1;
      if (hit && found > .02) { g.globalAlpha = found; g.strokeStyle = ink; g.lineWidth = 5; g.strokeRect(x, y, cw, ch); g.globalAlpha = 1; }
    }
    round(g, 150, 196, 500, 84, 42); g.fillStyle = 'rgba(8,8,10,.92)'; g.fill(); g.lineWidth = 3; g.strokeStyle = '#ffffff70'; g.stroke();
    g.strokeStyle = ink; g.lineWidth = 6; g.beginPath(); g.arc(200, 234, 14, 0, TAU); g.moveTo(211, 245); g.lineTo(223, 257); g.stroke();
    font(g, 38, 600); g.fillStyle = '#fff'; g.textAlign = 'left'; g.fillText(typed + (t * 2 % 1 < .5 ? '|' : ''), 246, 251);
  },
  dgtlize(g, t, ink) { // hard cuts, on the beat
    const beat = .52, n = Math.floor(t / beat), f = t / beat % 1, z = 1 + (1 - f) * .05;
    g.save(); g.translate(400, 215); g.scale(z, z); shot(g, [0, 3, 2, 4, 1, 5, 2, 3][n % 8], -400, -215, 800, 430, ink); g.restore();
    g.fillStyle = '#0a0a0c'; g.fillRect(0, 430, W, 170);
    const x0 = 400 - t * 150;
    for (let i = Math.floor(-x0 / 10); i < (W - x0) / 10; i++) { const x = x0 + i * 10, near = Math.abs((i * 10 / 150 / beat) % 1 - .02) < .09 ? 1 : .42, h = 14 + 78 * wave(i, 2) * near; g.fillStyle = x < 400 ? ink : '#77777c'; g.fillRect(x, 512 - h / 2, 5, h); }
    for (let i = n - 5; i < n + 7; i++) { const x = x0 + i * beat * 150; g.fillStyle = i === n ? ink : '#ffffff80'; g.fillRect(x - 1.5, 442, 3, 24); }
    g.fillStyle = '#fff'; g.fillRect(398, 436, 4, 140);
  },
  'sample-forge'(g, t, ink) { // a loop with no seam
    const turn = t / 4 % 1 * TAU, cx = 400, cy = 292;
    for (let i = 0; i < 150; i++) {
      const a = i / 150 * TAU - Math.PI / 2, on = ((turn - i / 150 * TAU) % TAU + TAU) % TAU, lit = Math.max(0, 1 - on / 1.6), h = 14 + 68 * wave(i % 75, 1) + lit * 26;
      g.strokeStyle = lit > .02 ? ink : '#8b8b90'; g.globalAlpha = lit > .02 ? .45 + lit * .55 : .5; g.lineWidth = 5;
      g.beginPath(); g.moveTo(cx + Math.cos(a) * 140, cy + Math.sin(a) * 140); g.lineTo(cx + Math.cos(a) * (140 + h), cy + Math.sin(a) * (140 + h)); g.stroke();
    }
    g.globalAlpha = 1; g.fillStyle = '#fff'; g.beginPath(); g.arc(cx + Math.cos(turn - Math.PI / 2) * 122, cy + Math.sin(turn - Math.PI / 2) * 122, 8, 0, TAU); g.fill();
    font(g, 92, 800); g.textAlign = 'center'; g.fillText(1 + Math.floor(t / 1) % 4, cx, cy + 33);
  },
  'dgtl-remix'(g, t, ink) { // two songs come apart and go back together
    const u = t % 8, apart = ease(u / 1.4), join = ease((u - 4) / 1.2);
    [[150, '#e9e7e0', 1], [650, ink, -1]].forEach(([x, c, s]) => {
      g.save(); g.translate(x, 180); g.rotate(t * 2.2 * s); g.fillStyle = '#19191d'; g.beginPath(); g.arc(0, 0, 112, 0, TAU); g.fill();
      g.strokeStyle = '#ffffff24'; g.lineWidth = 2; for (let r = 52; r < 110; r += 9) { g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke(); }
      g.fillStyle = '#ffffff16'; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 110, .2, .7); g.fill(); g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 110, 3.34, 3.84); g.fill();
      g.fillStyle = c; g.beginPath(); g.arc(0, 0, 38, 0, TAU); g.fill(); g.fillStyle = '#0a0a0c'; g.beginPath(); g.arc(0, 0, 6, 0, TAU); g.fill(); g.restore();
    });
    ['Vocals', 'Beat', 'Bass', 'Melody'].forEach((name, i) => {
      const left = i % 2 === 0, c = left ? '#e9e7e0' : ink, y = 340 + i * 46 * apart + join * (430 - 340 - i * 46);
      g.fillStyle = c; g.globalAlpha = apart;
      for (let k = 0; k < 62; k++) { const h = 6 + 28 * wave(k + Math.floor(t * 9), i * 2) * (1 + join * 1.2); g.fillRect(170 + k * 9, y - h / 2, 5, h); }
      g.globalAlpha = apart * (1 - join); font(g, 24, 700); g.textAlign = 'right'; g.fillText(name, 150, y + 8); g.globalAlpha = 1;
    });
  },
  slate(g, t, ink) { // an idea becomes a plan you can shoot
    const u = t % 9, at = [[60, 236, 'Idea'], [236, 116, 'Strategy'], [236, 356, 'Script'], [416, 236, 'Bible']];
    g.fillStyle = '#ffffff14'; for (let x = 20; x < W; x += 40) for (let y = 70; y < H; y += 40) g.fillRect(x, y, 3, 3);
    const line = (a, b, k) => { if (k <= 0) return; g.strokeStyle = ink; g.lineWidth = 4; g.beginPath(); g.moveTo(a[0], a[1]); const m = (a[0] + b[0]) / 2; for (let i = 0; i <= 20 * k; i++) { const s = i / 20, q = 1 - s; g.lineTo(q ** 3 * a[0] + 3 * q * q * s * m + 3 * q * s * s * m + s ** 3 * b[0], q ** 3 * a[1] + 3 * q * q * s * a[1] + 3 * q * s * s * b[1] + s ** 3 * b[1]); } g.stroke(); };
    line([190, 280], [236, 160], ease((u - .8) / .5)); line([190, 280], [236, 400], ease((u - 1.2) / .5)); line([366, 160], [416, 270], ease((u - 2.1) / .5)); line([366, 400], [416, 290], ease((u - 2.3) / .5));
    at.forEach(([x, y, name], i) => { const k = ease((u - [.2, 1.2, 1.6, 2.7][i]) / .4); if (!k) return; g.globalAlpha = k; round(g, x, y + (1 - k) * 18, 130, 88, 12); g.fillStyle = i ? '#1b1b20' : ink; g.fill(); font(g, 25, 700); g.textAlign = 'center'; g.fillStyle = i ? '#fff' : '#0a0a0c'; g.fillText(name, x + 65, y + 53 + (1 - k) * 18); g.globalAlpha = 1; });
    for (let i = 0; i < 6; i++) { const k = ease((u - 3.4 - i * .28) / .4), x = 588 + i % 2 * 100, y = 128 + Math.floor(i / 2) * 116; line([546, 280], [588, y + 46], i % 2 ? 0 : k); if (!k) continue; g.globalAlpha = k; shot(g, [0, 2, 3, 1, 4, 5][i], x, y, 92, 70, ink); g.fillStyle = '#ffffff70'; g.fillRect(x, y + 78, 92, 4); g.fillRect(x, y + 88, 54, 4); g.globalAlpha = 1; }
  },
  'culture-engine'(g, t, ink) { // stories in, a person approves, graphics and articles out
    for (let i = 0; i < 6; i++) {
      const y = 116 + i * 72; g.strokeStyle = '#ffffff2e'; g.lineWidth = 3; g.beginPath(); g.moveTo(96, y); g.bezierCurveTo(230, y, 210, 296, 330, 296); g.stroke();
      g.fillStyle = '#24242a'; round(g, 34, y - 22, 62, 44, 8); g.fill(); g.fillStyle = '#ffffffa0'; g.fillRect(44, y - 9, 42, 5); g.fillRect(44, y + 3, 28, 5);
      const s = (t * .42 + i * .37) % 1, q = 1 - s, x = q ** 3 * 96 + 3 * q * q * s * 230 + 3 * q * s * s * 210 + s ** 3 * 330, yy = q ** 3 * y + 3 * q * q * s * y + 3 * q * s * s * 296 + s ** 3 * 296;
      g.fillStyle = ink; g.beginPath(); g.arc(x, yy, 7, 0, TAU); g.fill();
    }
    const u = t % 2.6, n = Math.floor(t / 2.6), k = ease(u / .5), ok = ease((u - 1.2) / .3), out = ease((u - 1.95) / .6);
    for (let i = 2; i > 0; i--) { g.fillStyle = `rgba(255,255,255,${.05 + (2 - i) * .05})`; round(g, 356 + i * 16, 126 + i * 16, 250, 330, 14); g.fill(); }
    g.save(); g.translate(out * 460, (1 - k) * 50); g.globalAlpha = k; round(g, 356, 126, 250, 330, 14); g.fillStyle = '#f4f1e8'; g.fill(); shot(g, n * 5 + 2, 370, 140, 222, 178, ink);
    g.fillStyle = '#111'; g.fillRect(372, 338, 210, 17); g.fillRect(372, 364, 150, 17); g.fillStyle = '#11111150'; g.fillRect(372, 400, 190, 7); g.fillRect(372, 415, 120, 7);
    if (ok) { g.globalAlpha = ok; g.translate(560, 428); g.scale(1.6 - ok * .6, 1.6 - ok * .6); g.fillStyle = ink; g.beginPath(); g.arc(0, 0, 38, 0, TAU); g.fill(); g.strokeStyle = '#0a0a0c'; g.lineWidth = 8; g.beginPath(); g.moveTo(-16, 1); g.lineTo(-4, 13); g.lineTo(17, -12); g.stroke(); }
    g.restore();
  },
  'dgtl-os'(g, t, ink) { // ask, and it writes back
    const u = t % 10, ask = 'plan the week for the studio', text = ask.slice(0, Math.floor(clamp((u - .6) / 2) * ask.length));
    g.font = '600 32px ui-monospace, Menlo, monospace'; g.textAlign = 'left'; g.fillStyle = ink; g.fillText('dgtl >', 60, 130); g.fillStyle = '#fff'; g.fillText(text, 196, 130);
    const lines = [.82, .64, .9, .5, .74, .86, .4];
    lines.forEach((l, i) => { const k = clamp((u - 3.2 - i * .55) / .55); if (!k) return; g.fillStyle = ink; g.fillRect(60, 188 + i * 48, 10, 22); g.fillStyle = i % 3 ? '#a9a9ae' : '#f0f0f0'; g.fillRect(90, 191 + i * 48, 610 * l * k, 16); });
    const row = u < 3.2 ? 0 : 1 + Math.min(6, Math.floor((u - 3.2) / .55));
    if (t * 2 % 1 < .55) { g.fillStyle = ink; row ? g.fillRect(96 + 610 * lines[row - 1] * clamp((u - 3.2 - (row - 1) * .55) / .55), 184 + (row - 1) * 48, 17, 30) : g.fillRect(200 + text.length * 19.27, 104, 17, 34); }
  },
  'oction-studio'(g, t, ink) { // a page moves from preview to live
    const steps = ['Preview', 'Review', 'Brief', 'Approve', 'Live'], u = t % 10, n = Math.min(4, Math.floor(u / 1.8));
    round(g, 90, 80, 620, 340, 14); g.fillStyle = '#eef3f2'; g.fill(); shot(g, 1, 104, 128, 592, 150, ink); g.fillStyle = '#10201e'; g.fillRect(112, 98, 90, 13); for (let i = 0; i < 3; i++) g.fillRect(540 + i * 50, 100, 34, 8);
    for (let i = 0; i < 3; i++) { g.fillStyle = '#10201e'; g.fillRect(112 + i * 200, 300, 130, 13); g.fillStyle = '#10201e50'; g.fillRect(112 + i * 200, 328, 172, 8); g.fillRect(112 + i * 200, 346, 140, 8); g.fillRect(112 + i * 200, 364, 156, 8); }
    [[270, 176], [560, 232], [352, 312]].forEach(([x, y], i) => { const k = ease((u - 1.9 - i * .4) / .3) * (1 - ease((u - 5.4 - i * .25) / .3)); if (k <= 0) return; g.save(); g.translate(x, y); g.scale(k, k); g.fillStyle = ink; g.beginPath(); g.arc(0, 0, 24, 0, TAU); g.fill(); font(g, 27, 800); g.textAlign = 'center'; g.fillStyle = '#06110f'; g.fillText(i + 1, 0, 10); g.restore(); });
    g.fillStyle = '#ffffff30'; g.fillRect(110, 468, 580, 4); g.fillStyle = ink; g.fillRect(110, 468, 145 * Math.min(4, u / 1.8), 4);
    steps.forEach((s, i) => { g.fillStyle = i <= n ? ink : '#3b4442'; g.beginPath(); g.arc(110 + i * 145, 470, i === n ? 15 : 10, 0, TAU); g.fill(); font(g, 23, 700); g.textAlign = 'center'; g.fillStyle = i === n ? '#fff' : '#a3aaa8'; g.fillText(s, 110 + i * 145, 522); });
  }
};

export class Broadcast {
  constructor(gold) {
    this.canvas = document.createElement('canvas'); this.canvas.width = W; this.canvas.height = H;
    this.g = this.canvas.getContext('2d', {alpha: false}); this.gold = gold;
    this.snow = document.createElement('canvas'); this.snow.width = 200; this.snow.height = 150;
    this.lines = document.createElement('canvas'); this.lines.width = 1; this.lines.height = 4;
    const l = this.lines.getContext('2d'); l.fillStyle = 'rgba(0,0,0,.3)'; l.fillRect(0, 0, 1, 1.6);
    const v = this.g.createRadialGradient(W / 2, H / 2, H * .42, W / 2, H / 2, W * .64); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.62)'); this.vignette = v;
  }
  noise(alpha) {
    const s = this.snow.getContext('2d'), d = s.createImageData(200, 150);
    for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 235; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
    s.putImageData(d, 0, 0); this.g.globalAlpha = alpha; this.g.drawImage(this.snow, 0, 0, W, H); this.g.globalAlpha = 1;
  }
  // t: seconds into the programme. Below zero the tape is still loading, so the set shows snow.
  draw(app, t, still) {
    const g = this.g, ink = app.accent || this.gold;
    g.save(); g.fillStyle = '#0c0c0f'; g.fillRect(0, 0, W, H);
    if (t < 0) this.noise(.85);
    else {
      programs[app.slug](g, t, ink); g.globalAlpha = 1; g.textAlign = 'left';
      g.fillStyle = '#fff'; g.shadowColor = '#000'; g.shadowBlur = 8; g.font = '700 27px ui-monospace, Menlo, monospace';
      const p = n => String(Math.floor(n)).padStart(2, '0');
      g.fillText('PLAY ►', 44, 58); g.textAlign = 'right'; g.fillText(`SP 0:${p(t / 60)}:${p(t % 60)}`, W - 44, 58); g.textAlign = 'left'; g.fillText(`VOL. ${app.vol}  ${app.name.toUpperCase()}`, 44, H - 32); g.shadowBlur = 0;
      if (t < .5 && !still) this.noise(1 - t * 2);
      if (!still) { const y = (t * 70) % (H + 160) - 160, f = g.createLinearGradient(0, y, 0, y + 160); f.addColorStop(0, 'rgba(255,255,255,0)'); f.addColorStop(1, 'rgba(255,255,255,.05)'); g.fillStyle = f; g.fillRect(0, y, W, 160); }
    }
    g.fillStyle = this.scan ||= g.createPattern(this.lines, 'repeat'); g.fillRect(0, 0, W, H);
    g.fillStyle = this.vignette; g.fillRect(0, 0, W, H); g.restore();
  }
}
