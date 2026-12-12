// Real Velocity-Verlet 3-body gravitational choreography (Chenciner–Montgomery figure-8 orbit)
// rendered as a 3-node connected FateDB fact graph on HTML5 Canvas.

type Vec2 = { x: number; y: number };

type Body = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  ax: number;
  ay: number;
  color: string;
  label: string;
  trail: Vec2[];
};

const NODE_COLORS = ["#FFFFFF", "#C4B0FF", "#7AE2BE"] as const;
const NODE_LABELS = ["entity", "field", "value"] as const;

function createFigureEightBodies(): [Body, Body, Body] {
  const vx1 = 0.466203685;
  const vy1 = 0.43236573;
  const bodies: [Body, Body, Body] = [
    { x: -0.97000436, y: 0.24308753, vx: vx1, vy: vy1, ax: 0, ay: 0, color: NODE_COLORS[0], label: NODE_LABELS[0], trail: [] },
    { x: 0.97000436, y: -0.24308753, vx: vx1, vy: vy1, ax: 0, ay: 0, color: NODE_COLORS[1], label: NODE_LABELS[1], trail: [] },
    { x: 0, y: 0, vx: -2 * vx1, vy: -2 * vy1, ax: 0, ay: 0, color: NODE_COLORS[2], label: NODE_LABELS[2], trail: [] },
  ];
  computeAccelerations(bodies);
  return bodies;
}

function computeAccelerations(bodies: readonly Body[]): void {
  const softening = 0.002;
  for (const b of bodies) {
    b.ax = 0;
    b.ay = 0;
  }
  for (let i = 0; i < bodies.length; i += 1) {
    const a = bodies[i];
    if (!a) continue;
    for (let j = i + 1; j < bodies.length; j += 1) {
      const b = bodies[j];
      if (!b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const r2 = dx * dx + dy * dy + softening;
      const invR3 = 1 / (r2 * Math.sqrt(r2));
      const fx = dx * invR3;
      const fy = dy * invR3;
      a.ax += fx;
      a.ay += fy;
      b.ax -= fx;
      b.ay -= fy;
    }
  }
}

function stepVerlet(bodies: readonly Body[], dt: number): void {
  const half = 0.5 * dt;
  for (const b of bodies) {
    b.vx += b.ax * half;
    b.vy += b.ay * half;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
  }
  computeAccelerations(bodies);
  for (const b of bodies) {
    b.vx += b.ax * half;
    b.vy += b.ay * half;
  }
}

function projectPoint(x: number, y: number, angle: number, cx: number, cy: number, scale: number): Vec2 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return {
    x: cx + (x * c - y * s) * scale,
    y: cy + (x * s + y * c) * scale,
  };
}

function drawHeroFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  bodies: readonly Body[],
  angle: number,
): void {
  ctx.clearRect(0, 0, w, h);
  const cx = w * 0.52;
  const cy = h * 0.49;
  const scale = Math.min(w, h) * 0.34;

  // Faint orbital reference ring
  ctx.save();
  ctx.strokeStyle = "rgba(196, 176, 255, 0.14)";
  ctx.lineWidth = 1.2;
  ctx.setLineDash([4, 7]);
  ctx.beginPath();
  ctx.arc(cx, cy, scale * 1.12, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Draw fading orbital trails
  for (const b of bodies) {
    if (b.trail.length < 2) continue;
    for (let i = 1; i < b.trail.length; i += 1) {
      const p0 = b.trail[i - 1];
      const p1 = b.trail[i];
      if (!p0 || !p1) continue;
      const alpha = (i / b.trail.length) * 0.56;
      ctx.strokeStyle = b.color === "#7AE2BE"
        ? `rgba(122, 226, 190, ${alpha.toFixed(3)})`
        : b.color === "#C4B0FF"
          ? `rgba(196, 176, 255, ${alpha.toFixed(3)})`
          : `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }
  }

  const pts = bodies.map((b) => projectPoint(b.x, b.y, angle, cx, cy, scale));

  // Connecting graph edges between all 3 bodies
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    if (!a || !b) continue;
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const alpha = Math.max(0.24, Math.min(0.82, 1.05 - dist / (scale * 2.4)));
    ctx.strokeStyle = `rgba(235, 228, 255, ${alpha.toFixed(3)})`;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  // Draw 3 nodes + crisp pill tags
  ctx.font = '600 18px "JetBrains Mono", ui-monospace, Menlo, monospace';
  for (let i = 0; i < bodies.length; i += 1) {
    const body = bodies[i];
    const pt = pts[i];
    if (!body || !pt) continue;

    // Soft outer halo
    ctx.fillStyle = body.color === "#7AE2BE"
      ? "rgba(122, 226, 190, 0.22)"
      : "rgba(196, 176, 255, 0.22)";
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 24, 0, Math.PI * 2);
    ctx.fill();

    // Node core
    ctx.fillStyle = body.color;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 10.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Crisp pill label
    const label = body.label;
    const padX = 11;
    const textW = ctx.measureText(label).width;
    const boxW = textW + padX * 2;
    const boxH = 30;
    const bx = pt.x + 18;
    const by = pt.y - boxH / 2;
    ctx.fillStyle = "rgba(14, 9, 36, 0.72)";
    ctx.strokeStyle = "rgba(196, 176, 255, 0.34)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(bx, by, boxW, boxH, 7);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = body.color;
    ctx.fillText(label, bx + padX, by + 20.5);
  }
  ctx.restore();
}

function drawIconFrame(
  ctx: CanvasRenderingContext2D,
  size: number,
  bodies: readonly Body[],
  angle: number,
): void {
  ctx.clearRect(0, 0, size, size);
  const cx = size / 2;
  const cy = size / 2;
  const scale = size * 0.35;

  // Faint circular orbit guide
  ctx.strokeStyle = "rgba(196, 176, 255, 0.3)";
  ctx.lineWidth = Math.max(1.2, size * 0.028);
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.44, 0, Math.PI * 2);
  ctx.stroke();

  const pts = bodies.map((b) => projectPoint(b.x, b.y, angle, cx, cy, scale));

  // Crisp connecting edges
  ctx.strokeStyle = "rgba(255, 255, 255, 0.84)";
  ctx.lineWidth = Math.max(2.2, size * 0.048);
  ctx.lineCap = "round";
  ctx.beginPath();
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    if (!a || !b) continue;
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
  }
  ctx.stroke();

  // 3 orbiting bodies
  const r = Math.max(4, size * 0.11);
  for (let i = 0; i < bodies.length; i += 1) {
    const body = bodies[i];
    const pt = pts[i];
    if (!body || !pt) continue;
    ctx.fillStyle = body.color;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function mountThreeBodyLooms(reducedMotion: boolean): void {
  const canvases = [...document.querySelectorAll<HTMLCanvasElement>("canvas[data-loom]")];
  if (canvases.length === 0) return;

  const bodies = createFigureEightBodies();
  // Pre-seed graceful trails for the hero canvas so frame 0 already looks rich and complete.
  const heroCanvas = canvases.find((c) => c.dataset["loom"] === "hero");
  const heroW = heroCanvas ? heroCanvas.width : 960;
  const heroH = heroCanvas ? heroCanvas.height : 720;
  const heroCx = heroW * 0.52;
  const heroCy = heroH * 0.49;
  const heroScale = Math.min(heroW, heroH) * 0.34;
  const maxTrail = 72;

  let angle = -0.42;
  for (let i = 0; i < maxTrail; i += 1) {
    for (let s = 0; s < 4; s += 1) stepVerlet(bodies, 0.0045);
    angle += 0.0022;
    for (const b of bodies) {
      b.trail.push(projectPoint(b.x, b.y, angle, heroCx, heroCy, heroScale));
    }
  }

  let speedBoost = 1;
  for (const c of canvases) {
    const target = c.closest("a") ?? c;
    target.addEventListener("mouseenter", () => {
      speedBoost = 2.1;
    });
    target.addEventListener("mouseleave", () => {
      speedBoost = 1;
    });
  }

  const renderAll = () => {
    for (const c of canvases) {
      const ctx = c.getContext("2d");
      if (!ctx) continue;
      if (c.dataset["loom"] === "hero") {
        drawHeroFrame(ctx, c.width, c.height, bodies, angle);
      } else {
        drawIconFrame(ctx, c.width, bodies, angle);
      }
    }
  };

  renderAll();
  if (reducedMotion) return;

  let rafId = 0;
  let lastTs = performance.now();

  const tick = (now: number) => {
    const dtMs = Math.min(40, Math.max(4, now - lastTs));
    lastTs = now;
    const simDt = (dtMs / 1000) * 0.42 * speedBoost;
    const substeps = 6;
    const sub = simDt / substeps;
    for (let s = 0; s < substeps; s += 1) {
      stepVerlet(bodies, sub);
    }
    angle += simDt * 0.14;

    for (const b of bodies) {
      b.trail.push(projectPoint(b.x, b.y, angle, heroCx, heroCy, heroScale));
      if (b.trail.length > maxTrail) b.trail.shift();
    }

    renderAll();
    rafId = requestAnimationFrame(tick);
  };

  rafId = requestAnimationFrame(tick);

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      cancelAnimationFrame(rafId);
    } else {
      lastTs = performance.now();
      rafId = requestAnimationFrame(tick);
    }
  });
}
