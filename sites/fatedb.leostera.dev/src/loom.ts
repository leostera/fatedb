// Real Velocity-Verlet 3-body gravitational choreography (Chenciner–Montgomery figure-8 orbit)
// rendered as a 3-node connected FateDB fact graph on HTML5 Canvas.
// Both the nav/footer icon marks and the hero showcase render the exact same live 3-body graph
// with fading figure-8 orbital trails, distance-weighted edges, and glowing nodes.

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
  // Physics-space history (rotated with current orbital angle at draw time)
  history: Vec2[];
};

const NODE_COLORS = ["#FFFFFF", "#C4B0FF", "#7AE2BE"] as const;
const NODE_LABELS = ["entity", "field", "value"] as const;

function createFigureEightBodies(): [Body, Body, Body] {
  const vx1 = 0.466203685;
  const vy1 = 0.43236573;
  const bodies: [Body, Body, Body] = [
    { x: -0.97000436, y: 0.24308753, vx: vx1, vy: vy1, ax: 0, ay: 0, color: NODE_COLORS[0], label: NODE_LABELS[0], history: [] },
    { x: 0.97000436, y: -0.24308753, vx: vx1, vy: vy1, ax: 0, ay: 0, color: NODE_COLORS[1], label: NODE_LABELS[1], history: [] },
    { x: 0, y: 0, vx: -2 * vx1, vy: -2 * vy1, ax: 0, ay: 0, color: NODE_COLORS[2], label: NODE_LABELS[2], history: [] },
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

function trailStroke(color: string, alpha: number): string {
  if (color === "#7AE2BE") return `rgba(122, 226, 190, ${alpha.toFixed(3)})`;
  if (color === "#C4B0FF") return `rgba(196, 176, 255, ${alpha.toFixed(3)})`;
  return `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
}

function drawThreeBodyGraph(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  bodies: readonly Body[],
  angle: number,
  options: {
    cx: number;
    cy: number;
    scale: number;
    trailWidth: number;
    trailAlpha: number;
    edgeWidth: number;
    haloRadius: number;
    nodeRadius: number;
    nodeStroke: number;
    showRing: boolean;
    showLabels: boolean;
  },
): void {
  ctx.clearRect(0, 0, w, h);
  const { cx, cy, scale } = options;

  ctx.save();
  if (options.showRing) {
    ctx.strokeStyle = "rgba(196, 176, 255, 0.14)";
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 7]);
    ctx.beginPath();
    ctx.arc(cx, cy, scale * 1.12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Draw fading figure-8 orbital trails (identical physics trajectory across icon & hero)
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const b of bodies) {
    const len = b.history.length;
    if (len < 2) continue;
    for (let i = 1; i < len; i += 1) {
      const h0 = b.history[i - 1];
      const h1 = b.history[i];
      if (!h0 || !h1) continue;
      const p0 = projectPoint(h0.x, h0.y, angle, cx, cy, scale);
      const p1 = projectPoint(h1.x, h1.y, angle, cx, cy, scale);
      const alpha = (i / len) * options.trailAlpha;
      ctx.strokeStyle = trailStroke(b.color, alpha);
      ctx.lineWidth = options.trailWidth;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }
  }

  const pts = bodies.map((b) => projectPoint(b.x, b.y, angle, cx, cy, scale));

  // Distance-weighted connecting edges between all 3 nodes
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    if (!a || !b) continue;
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const alpha = Math.max(0.28, Math.min(0.88, 1.08 - dist / (scale * 2.4)));
    ctx.strokeStyle = `rgba(235, 228, 255, ${alpha.toFixed(3)})`;
    ctx.lineWidth = options.edgeWidth;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  // Luminous 3 nodes (+ floating pills on hero)
  if (options.showLabels) {
    ctx.font = '600 18px "JetBrains Mono", ui-monospace, Menlo, monospace';
  }
  for (let i = 0; i < bodies.length; i += 1) {
    const body = bodies[i];
    const pt = pts[i];
    if (!body || !pt) continue;

    ctx.fillStyle = body.color === "#7AE2BE"
      ? "rgba(122, 226, 190, 0.25)"
      : "rgba(196, 176, 255, 0.25)";
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, options.haloRadius, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = body.color;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, options.nodeRadius, 0, Math.PI * 2);
    ctx.fill();
    if (options.nodeStroke > 0) {
      ctx.strokeStyle = "rgba(255, 255, 255, 0.92)";
      ctx.lineWidth = options.nodeStroke;
      ctx.stroke();
    }

    if (options.showLabels) {
      const label = body.label;
      const padX = 11;
      const textW = ctx.measureText(label).width;
      const boxW = textW + padX * 2;
      const boxH = 30;
      const bx = pt.x + 18;
      const by = pt.y - boxH / 2;
      ctx.fillStyle = "rgba(10, 6, 28, 0.78)";
      ctx.strokeStyle = "rgba(196, 176, 255, 0.36)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(bx, by, boxW, boxH, 7);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = body.color;
      ctx.fillText(label, bx + padX, by + 20.5);
    }
  }
  ctx.restore();
}

export function mountThreeBodyLooms(reducedMotion: boolean): void {
  const canvases = [...document.querySelectorAll<HTMLCanvasElement>("canvas[data-loom]")];
  if (canvases.length === 0) return;

  const bodies = createFigureEightBodies();
  const maxTrail = 68;
  let angle = -0.42;

  // Pre-seed smooth figure-8 orbital history so frame 0 already shows rich woven trails.
  for (let i = 0; i < maxTrail; i += 1) {
    for (let s = 0; s < 4; s += 1) stepVerlet(bodies, 0.0045);
    angle += 0.0022;
    for (const b of bodies) {
      b.history.push({ x: b.x, y: b.y });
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
        drawThreeBodyGraph(ctx, c.width, c.height, bodies, angle, {
          cx: c.width * 0.52,
          cy: c.height * 0.49,
          scale: Math.min(c.width, c.height) * 0.34,
          trailWidth: 2.8,
          trailAlpha: 0.58,
          edgeWidth: 1.9,
          haloRadius: 24,
          nodeRadius: 10.5,
          nodeStroke: 2.5,
          showRing: true,
          showLabels: true,
        });
      } else {
        const size = c.width;
        drawThreeBodyGraph(ctx, size, size, bodies, angle, {
          cx: size / 2,
          cy: size / 2,
          scale: size * 0.35,
          trailWidth: Math.max(2.6, size * 0.036),
          trailAlpha: 0.68,
          edgeWidth: Math.max(2.4, size * 0.032),
          haloRadius: size * 0.14,
          nodeRadius: size * 0.088,
          nodeStroke: Math.max(1.5, size * 0.022),
          showRing: false,
          showLabels: false,
        });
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
    const simDt = (dtMs / 1000) * 0.44 * speedBoost;
    const substeps = 6;
    const sub = simDt / substeps;
    for (let s = 0; s < substeps; s += 1) {
      stepVerlet(bodies, sub);
    }
    angle += simDt * 0.14;

    for (const b of bodies) {
      b.history.push({ x: b.x, y: b.y });
      if (b.history.length > maxTrail) b.history.shift();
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
