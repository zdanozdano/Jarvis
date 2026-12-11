// Rdzeń Jarvisa w stylu HUD: czerwony rdzeń, pierścienie z podziałką, turkusowe łuki, skaner.
// Stany: 'idle' (spokój), 'think' (przyspiesza, pulsuje), 'pulse' (fala po odpowiedzi).
// API bez zmian: JarvisOrb.mount(canvas), JarvisOrb.setState(state).
(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const RED = [255, 46, 46];
  const TEAL = [64, 230, 190];
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${Math.max(0, Math.min(1, a))})`;
  const easeOut = (t) => (t >= 1 ? 1 : 1 - Math.pow(1 - t, 3));
  const TAU = Math.PI * 2;

  class Reactor {
    constructor(canvas, { label = 'J.A.R.V.I.S' } = {}) {
      this.c = canvas;
      this.ctx = canvas.getContext('2d');
      this.label = label;
      this.energy = 0;
      this.target = 0;
      this.ripples = [];
      this.born = performance.now();
      this.spin = 0;
      this.visible = true;
      new ResizeObserver(() => this.resize()).observe(canvas);
      new IntersectionObserver(([e]) => (this.visible = e.isIntersecting)).observe(canvas);
      this.resize();
    }
    resize() {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      const w = this.c.clientWidth || 300;
      this.c.width = this.c.height = Math.round(w * dpr);
      this.size = this.c.width;
    }
    set state(s) {
      this.target = s === 'think' ? 1 : 0;
      if (s === 'pulse') this.ripples.push(performance.now());
    }

    ring(r, width, color, from = 0, to = TAU) {
      const { ctx } = this;
      ctx.beginPath();
      ctx.arc(this.cx, this.cy, r, from, to);
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.stroke();
    }
    ticks(r, count, len, width, color, rot = 0, every = 0, longLen = len) {
      const { ctx, cx, cy } = this;
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const a = rot + (i / count) * TAU;
        const l = every && i % every === 0 ? longLen : len;
        ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
        ctx.lineTo(cx + Math.cos(a) * (r - l), cy + Math.sin(a) * (r - l));
      }
      ctx.stroke();
    }

    frame(now) {
      if (!this.visible || !this.size) return;
      const { ctx, size } = this;
      const cx = (this.cx = size / 2);
      const cy = (this.cy = size / 2);
      const R = size * 0.47;
      const t = (now - this.born) / 1000;
      const boot = reduce ? 1 : easeOut(Math.min(1, t / 1.6));
      this.energy += (this.target - this.energy) * 0.06;
      const e = this.energy;
      this.spin += reduce ? 0.0008 : 0.004 + e * 0.025;
      const s = this.spin;
      const u = size / 400; // jednostka grubości linii

      ctx.clearRect(0, 0, size, size);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(0.6 + 0.4 * boot, 0.6 + 0.4 * boot);
      ctx.translate(-cx, -cy);
      ctx.globalAlpha = boot;

      // Poświata rdzenia
      const glowR = R * (0.62 + e * 0.08 + Math.sin(t * 2) * 0.01);
      const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, glowR);
      glow.addColorStop(0, rgba(RED, 0.55 + e * 0.25));
      glow.addColorStop(0.45, rgba(RED, 0.18 + e * 0.12));
      glow.addColorStop(1, rgba(RED, 0));
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, size, size);

      // Zewnętrzny pierścień + duża podziałka
      this.ring(R, 1.2 * u, rgba(RED, 0.55));
      this.ticks(R - 3 * u, 72, 6 * u, 1.2 * u, rgba(RED, 0.45), -s * 0.4, 6, 16 * u);

      // Turkusowe łuki (obracają się w przeciwne strony)
      ctx.shadowColor = rgba(TEAL, 0.9);
      ctx.shadowBlur = 10 * u;
      this.ring(R * 0.9, 2.4 * u, rgba(TEAL, 0.85), s * 0.7 + 3.6, s * 0.7 + 5.4);
      this.ring(R * 0.9, 2.4 * u, rgba(TEAL, 0.85), s * 0.7 + 0.5, s * 0.7 + 1.5);
      this.ring(R * 0.8, 2 * u, rgba(TEAL, 0.7 + e * 0.3), -s * 1.1 + 2.2, -s * 1.1 + 3.4);
      this.ring(R * 0.8, 2 * u, rgba(TEAL, 0.5), -s * 1.1 + 5.2, -s * 1.1 + 5.8);
      ctx.shadowBlur = 0;

      // Środkowe pierścienie czerwone
      this.ring(R * 0.72, 1 * u, rgba(RED, 0.35));
      this.ring(R * 0.72, 3 * u, rgba(RED, 0.8), -s * 0.5, -s * 0.5 + 1.1);
      this.ring(R * 0.72, 3 * u, rgba(RED, 0.8), -s * 0.5 + Math.PI, -s * 0.5 + Math.PI + 1.1);
      this.ticks(R * 0.64, 120, 4 * u, 1 * u, rgba(RED, 0.5 + e * 0.3), s * 0.8);

      // Skaner (wiązka)
      const beamA = s * 2.2;
      const beam = ctx.createConicGradient ? ctx.createConicGradient(beamA, cx, cy) : null;
      if (beam) {
        beam.addColorStop(0, rgba(RED, 0.14 + e * 0.16));
        beam.addColorStop(0.05, rgba(RED, 0.05));
        beam.addColorStop(0.12, rgba(RED, 0));
        beam.addColorStop(1, rgba(RED, 0));
        ctx.fillStyle = beam;
        ctx.beginPath();
        ctx.arc(cx, cy, R * 0.86, 0, TAU);
        ctx.fill();
      }

      // Rdzeń
      const coreR = R * (0.36 + e * 0.025 + Math.sin(t * (2 + e * 6)) * 0.008);
      const core = ctx.createRadialGradient(cx - coreR * 0.2, cy - coreR * 0.25, coreR * 0.05, cx, cy, coreR);
      core.addColorStop(0, 'rgba(255,170,150,1)');
      core.addColorStop(0.35, rgba(RED, 1));
      core.addColorStop(0.8, 'rgba(150,10,14,1)');
      core.addColorStop(1, 'rgba(60,0,4,1)');
      ctx.shadowColor = rgba(RED, 0.9);
      ctx.shadowBlur = 40 * u * (1 + e);
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR, 0, TAU);
      ctx.fill();
      ctx.shadowBlur = 0;
      this.ring(coreR + 6 * u, 1.2 * u, rgba(RED, 0.9));
      this.ticks(coreR + 18 * u, 60, 5 * u, 1.4 * u, rgba(RED, 0.75), -s * 1.6, 5, 9 * u);

      // Fale po odpowiedzi
      this.ripples = this.ripples.filter((t0) => now - t0 < 1400);
      for (const t0 of this.ripples) {
        const k = (now - t0) / 1400;
        this.ring(coreR + (R - coreR) * easeOut(k), 2 * u, rgba(TEAL, 0.8 * (1 - k)));
      }

      // Napis
      if (this.label) {
        ctx.font = `600 ${Math.round(R * 0.11)}px "JetBrains Mono", ui-monospace, monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(255,240,236,0.96)';
        ctx.shadowColor = 'rgba(255,255,255,0.6)';
        ctx.shadowBlur = 8 * u;
        ctx.fillText(this.label, cx, cy + 1 * u);
        ctx.shadowBlur = 0;
      }
      ctx.restore();
    }
  }

  const all = [];
  let started = false;
  function loop(now) {
    for (const r of all) r.frame(now);
    requestAnimationFrame(loop);
  }

  window.JarvisOrb = {
    mount(canvas, opts) {
      const r = new Reactor(canvas, opts);
      all.push(r);
      if (!started) {
        started = true;
        requestAnimationFrame(loop);
      }
      return r;
    },
    setState(s) {
      for (const r of all) r.state = s;
    },
  };
})();
