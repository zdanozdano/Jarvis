// Kula Jarvisa: rdzeń ze światła + obracająca się chmura punktów (sfera Fibonacciego).
// Stany: 'idle' (spokój), 'think' (przyspiesza i faluje), 'pulse' (fala po odpowiedzi).
(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const N = 560;
  const GOLDEN = Math.PI * (3 - Math.sqrt(5));
  const easeOutExpo = (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));

  // Punkty na sferze jednostkowej + losowy punkt startowy do „składania się”
  const base = Array.from({ length: N }, (_, i) => {
    const y = 1 - (i / (N - 1)) * 2;
    const r = Math.sqrt(1 - y * y);
    const th = GOLDEN * i;
    const lat = Math.asin(y);
    return {
      x: Math.cos(th) * r, y, z: Math.sin(th) * r, lat,
      sx: (Math.random() - 0.5) * 5, sy: (Math.random() - 0.5) * 5, sz: (Math.random() - 0.5) * 5,
      delay: Math.random() * 0.35,
    };
  });

  class Orb {
    constructor(canvas) {
      this.c = canvas;
      this.ctx = canvas.getContext('2d');
      this.rot = 0;
      this.speed = 0.0018;
      this.energy = 0; // 0 = spokój, 1 = myślenie
      this.targetEnergy = 0;
      this.ripples = [];
      this.born = performance.now();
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
      this.dpr = dpr;
    }
    set state(s) {
      this.targetEnergy = s === 'think' ? 1 : 0;
      if (s === 'pulse') this.ripples.push({ t0: performance.now() });
    }
    frame(now) {
      if (!this.visible || !this.size) return;
      const { ctx, size, dpr } = this;
      const cx = size / 2, cy = size / 2;
      const R = size * 0.36;
      const t = (now - this.born) / 1000;

      this.energy += (this.targetEnergy - this.energy) * 0.05;
      const e = this.energy;
      this.rot += reduce ? 0.0006 : this.speed + e * 0.014;
      const assemble = reduce ? 1 : easeOutExpo(Math.min(1, t / 1.8));

      ctx.clearRect(0, 0, size, size);

      // Poświata
      const halo = ctx.createRadialGradient(cx, cy, R * 0.3, cx, cy, R * 1.45);
      halo.addColorStop(0, `oklch(80% 0.1 252 / ${0.32 + e * 0.18})`);
      halo.addColorStop(1, 'oklch(95% 0.03 250 / 0)');
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, size, size);

      // Rzut punktów
      const tilt = 0.42 + Math.sin(t * 0.25) * 0.06;
      const cosR = Math.cos(this.rot), sinR = Math.sin(this.rot);
      const cosT = Math.cos(tilt), sinT = Math.sin(tilt);
      const breathe = 1 + Math.sin(t * 1.3) * 0.012 + e * 0.05;
      const pts = [];
      for (const p of base) {
        const wave = 1 + e * 0.07 * Math.sin(p.lat * 7 + t * 5) + 0.015 * Math.sin(p.lat * 3 - t * 1.2);
        const k = easeOutExpo(Math.max(0, Math.min(1, (assemble - p.delay) / (1 - p.delay))));
        let x = (p.x * wave) * k + p.sx * (1 - k);
        let y = (p.y * wave) * k + p.sy * (1 - k);
        let z = (p.z * wave) * k + p.sz * (1 - k);
        // obrót wokół osi Y, potem pochylenie wokół X
        const x1 = x * cosR + z * sinR;
        const z1 = -x * sinR + z * cosR;
        const y1 = y * cosT - z1 * sinT;
        const z2 = y * sinT + z1 * cosT;
        const persp = 3.2 / (3.2 - z2);
        pts.push({ x: cx + x1 * R * 1.22 * breathe * persp, y: cy + y1 * R * 1.22 * breathe * persp, z: z2, k });
      }
      pts.sort((a, b) => a.z - b.z);

      const drawPoints = (front) => {
        for (const p of pts) {
          if ((p.z >= 0) !== front) continue;
          const depth = Math.min(1, Math.max(0, (p.z + 1) / 2)); // 0 tył … 1 przód
          const a = (0.12 + depth * 0.75) * (0.35 + 0.65 * p.k);
          const r = (0.55 + depth * 1.25) * dpr * (1 + e * 0.25);
          ctx.fillStyle = `oklch(${52 + (1 - depth) * 25}% ${0.16 - (1 - depth) * 0.06} 256 / ${a})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
          ctx.fill();
        }
      };

      drawPoints(false);

      // Rdzeń
      const coreR = R * (0.62 + e * 0.04 + Math.sin(t * 1.3) * 0.008) * assemble;
      if (coreR > 1) {
        const g = ctx.createRadialGradient(cx - coreR * 0.35, cy - coreR * 0.4, coreR * 0.05, cx, cy, coreR);
        g.addColorStop(0, 'oklch(99.5% 0.005 250)');
        g.addColorStop(0.35, 'oklch(88% 0.07 250)');
        g.addColorStop(0.8, 'oklch(68% 0.15 255)');
        g.addColorStop(1, 'oklch(60% 0.17 257)');
        ctx.save();
        ctx.shadowColor = 'oklch(65% 0.16 255 / 0.45)';
        ctx.shadowBlur = coreR * 0.5;
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Ruch wewnątrz rdzenia
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
        ctx.clip();
        for (let i = 0; i < 3; i++) {
          const ang = t * (0.35 + i * 0.17 + e * 0.9) + i * 2.1;
          const bx = cx + Math.cos(ang) * coreR * 0.45;
          const by = cy + Math.sin(ang * 1.3) * coreR * 0.4;
          const br = coreR * (0.55 + 0.1 * Math.sin(t + i));
          const bg = ctx.createRadialGradient(bx, by, 0, bx, by, br);
          bg.addColorStop(0, `oklch(97% 0.03 ${240 + i * 12} / ${0.38 + e * 0.15})`);
          bg.addColorStop(1, 'oklch(97% 0.03 250 / 0)');
          ctx.fillStyle = bg;
          ctx.fillRect(cx - coreR, cy - coreR, coreR * 2, coreR * 2);
        }
        // odblask
        const hl = ctx.createRadialGradient(cx - coreR * 0.38, cy - coreR * 0.45, 0, cx - coreR * 0.38, cy - coreR * 0.45, coreR * 0.45);
        hl.addColorStop(0, 'oklch(99.5% 0.004 250 / 0.85)');
        hl.addColorStop(1, 'oklch(99.5% 0.004 250 / 0)');
        ctx.fillStyle = hl;
        ctx.fillRect(cx - coreR, cy - coreR, coreR * 2, coreR * 2);
        ctx.restore();
      }

      drawPoints(true);

      // Fale po odpowiedzi
      this.ripples = this.ripples.filter((rp) => {
        const p = (now - rp.t0) / 1400;
        if (p >= 1) return false;
        const rr = R * (0.65 + easeOutExpo(p) * 0.85);
        ctx.strokeStyle = `oklch(62% 0.16 256 / ${(1 - p) * 0.45})`;
        ctx.lineWidth = (1 - p) * 2.5 * dpr;
        ctx.beginPath();
        ctx.arc(cx, cy, rr, 0, Math.PI * 2);
        ctx.stroke();
        return true;
      });
    }
  }

  const orbs = [];
  window.JarvisOrb = {
    mount(canvas) {
      const o = new Orb(canvas);
      orbs.push(o);
      return o;
    },
    setState(s) {
      orbs.forEach((o) => (o.state = s));
    },
  };
  const loop = (now) => {
    orbs.forEach((o) => o.frame(now));
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
})();
