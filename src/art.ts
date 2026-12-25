const WIDTH = 360;
const HEIGHT = 144;
const SCALE = 2.5;
const TAU = Math.PI * 2;
const { abs, cos, sin } = Math;
const palettes = [
  ['#400d18', '#e32816', '#ff713a', '#ffd99f'],
  ['#10276c', '#155cf1', '#449fff', '#c2f7ff'],
  ['#02393b', '#00ac91', '#30f4ca', '#c2fff4'],
  ['#3a146e', '#8224e9', '#c36aff', '#ffdefa'],
] as const;

type Palette = (typeof palettes)[number];
type Context = CanvasRenderingContext2D;
type Rib = {
  x: number; y: number; z: number;
  rx: number; ry: number; angle: number; phase: number;
};

const cache = new Map<number, HTMLCanvasElement>();

function gradient(
  ctx: Context, colors: Palette, x0: number, y0: number, x1: number, y1: number,
  stops: [offset: number, color: 0 | 1 | 2 | 3][],
): CanvasGradient {
  const paint = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const [offset, color] of stops) paint.addColorStop(offset, colors[color]);
  return paint;
}

function stroke(ctx: Context, paint: CanvasGradient, width: number, alpha: number): void {
  ctx.strokeStyle = paint;
  ctx.lineWidth = width;
  ctx.globalAlpha = alpha;
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function drawHalo(ctx: Context, colors: Palette, q: number): void {
  const halo = ctx.createRadialGradient(0, 0, 2, 0, 0, 154);
  halo.addColorStop(0, colors[1] + '50');
  halo.addColorStop(0.5, colors[1] + '28');
  halo.addColorStop(1, colors[0] + '00');
  ctx.fillStyle = halo;
  ctx.fillRect(-WIDTH / 2, -HEIGHT / 2, WIDTH, HEIGHT);

  // Keep each quadrant's particle field identical across reloads.
  let seed = 92845 + q;
  const random = () => {
    seed = seed * 16807 % 2147483647;
    return seed / 2147483647;
  };
  ctx.fillStyle = colors[2];
  for (let i = 0; i < 90; i++) {
    ctx.globalAlpha = 0.12 + random() * 0.6;
    ctx.beginPath();
    ctx.arc(random() * 327 - 163, random() * 140 - 70, 0.23 + random() * 0.65, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// Render far ribs first so the near faces occlude the correct part of each crossing.
function drawRibs(ctx: Context, colors: Palette, ribs: Rib[]): void {
  ribs.sort((a, b) => a.z - b.z);
  ctx.fillStyle = colors[0] + 'ed';
  ribs.forEach(({ x, y, rx, ry, angle, phase }, index) => {
    const c = cos(angle), s = sin(angle);
    ctx.beginPath();
    for (let j = 0; j <= 64; j++) {
      const t = j / 64 * TAU;
      const a = cos(t) * rx, b = sin(t) * ry;
      ctx.lineTo(x + a * c - b * s, y + b * c + a * s);
    }
    ctx.closePath();
    ctx.fill();

    const phi = phase + 0.6 * sin(index / ribs.length * TAU);
    const radius = Math.max(rx, ry);
    const dx = cos(phi) * radius, dy = sin(phi) * radius;
    const edge = gradient(ctx, colors, x - dx, y - dy, x + dx, y + dy, [
      [0, 3], [0.11, 2], [0.3, 1], [0.49, 0], [0.68, 1], [0.88, 2], [1, 3],
    ]);
    stroke(ctx, edge, 1.3, 0.96);
  });
}

function drawTorus(ctx: Context, colors: Palette): void {
  const ribs: Rib[] = [];
  for (let i = 0; i < 174; i++) {
    const t = TAU * i / 174;
    const radius = 34 + 9 * sin(2 * t - 0.7);
    const x = 88 * cos(t);
    ribs.push({
      x: x + 5, y: 36 * sin(t) - 0.29 * x, z: sin(t),
      rx: radius * (0.24 + 0.52 * abs(cos(t))), ry: radius,
      angle: Math.atan2(36 * cos(t) + 25 * sin(t), -88 * sin(t)), phase: t + 0.5,
    });
  }
  drawRibs(ctx, colors, ribs);
}

function drawPlates(ctx: Context, colors: Palette): void {
  const corner = (v: number) => Math.sign(v) * Math.pow(abs(v), 0.3) * 50;
  for (let j = 0; j < 44; j++) {
    const u = j / 43;
    const x = 89 - 180 * u, y = -29 + 60 * u - 9 * sin(TAU * u);
    const rotation = 1.65 * u - 0.57;
    const c = cos(rotation), s = sin(rotation);
    ctx.beginPath();
    for (let i = 0; i <= 96; i++) {
      const t = TAU * i / 96;
      const px = corner(cos(t)), py = corner(sin(t));
      const a = px * c - py * s, b = px * s + py * c;
      ctx.lineTo(x + 0.69 * a + 0.12 * b, y + b * 0.83 + 0.18 * a);
    }
    ctx.closePath();
    ctx.fillStyle = '#0b1d48cd';
    ctx.fill();
    const edge = gradient(ctx, colors, x - 33, y - 40, x + 34, y + 38, [
      [0, 3], [0.12, 2], [0.21, 1], [0.45, 0], [0.56, 1], [0.78, 2], [0.88, 3], [1, 1],
    ]);
    stroke(ctx, edge, 1.5, 0.99);
    if (j === 43) {
      ctx.fillStyle = gradient(ctx, colors, x - 22, y - 23, x + 27, y + 42, [
        [0, 0], [0.44, 1], [0.69, 2], [1, 0],
      ]);
      ctx.globalAlpha = 0.55;
      ctx.fill();
      stroke(ctx, edge, 1.75, 1);
    }
  }
}

function drawWaves(ctx: Context, colors: Palette): void {
  const light = gradient(ctx, colors, -155, 0, 158, 0, [
    [0, 0], [0.18, 1], [0.34, 2], [0.45, 1], [0.59, 3], [0.77, 1], [0.89, 2], [1, 0],
  ]);
  ctx.globalCompositeOperation = 'lighter';
  for (let j = 0; j < 58; j++) {
    const u = j / 57, t = u * 2 - 1;
    ctx.beginPath();
    for (let i = 0; i <= 200; i++) {
      const a = i / 200, x = (a - 0.5) * 350;
      const y = 34 * sin(a * TAU * 1.13 + 0.1 + t * 1.75)
        + 12 * sin(a * TAU * 1.72 + t * 0.77) - 0.11 * x + 12 * t;
      ctx.lineTo(x, y);
    }
    stroke(ctx, light, j % 9 === 0 ? 1.1 : 0.78, 0.48 + 0.24 * cos(u * TAU));
  }
  ctx.globalCompositeOperation = 'source-over';
}

function knot(t: number): [number, number, number] {
  return [(sin(t) + 2 * sin(2 * t)) * 39, (cos(t) - 2 * cos(2 * t)) * 23, 26 * sin(3 * t)];
}

function drawTrefoil(ctx: Context, colors: Palette): void {
  const ribs: Rib[] = [];
  for (let i = 0; i < 255; i++) {
    const t = TAU * i / 255;
    const [x, y, z] = knot(t);
    const [nextX, nextY, nextZ] = knot(t + 0.002);
    const dx = nextX - x, dy = nextY - y, dz = nextZ - z;
    const radius = 21 + 3 * cos(3 * t);
    ribs.push({
      x, y: y - 5, z,
      rx: radius * (0.18 + 0.72 * abs(dz) / Math.hypot(dx, dy, dz)), ry: radius,
      angle: Math.atan2(dy, dx), phase: t + 0.9,
    });
  }
  ctx.rotate(-0.24);
  drawRibs(ctx, colors, ribs);
}

const renderers = [drawTorus, drawPlates, drawWaves, drawTrefoil];

function makeArt(q: number): HTMLCanvasElement | undefined {
  const colors = palettes[q];
  const render = renderers[q];
  if (!colors || !render) return;

  const layer = document.createElement('canvas');
  layer.width = WIDTH * SCALE;
  layer.height = HEIGHT * SCALE;
  const ctx = layer.getContext('2d');
  if (!ctx) return;
  ctx.scale(SCALE, SCALE);
  ctx.translate(WIDTH / 2, HEIGHT / 2);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  drawHalo(ctx, colors, q);
  render(ctx, colors);

  // Older WebViews can still display the complete sculpture without the bloom pass.
  if ('filter' in ctx) {
    ctx.filter = 'blur(11px)';
    if (ctx.filter === 'blur(11px)') {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = 0.47;
      ctx.drawImage(layer, 0, 0);
    }
  }
  return layer;
}

/** Draw one of the four PULSE headers at 2.5× resolution, including after a board repaint. */
export function drawArt(canvas: HTMLCanvasElement, q: number): void {
  let layer = cache.get(q);
  if (!layer) {
    layer = makeArt(q);
    if (!layer) return;
    cache.set(q, layer);
  }
  if (canvas.width !== layer.width) canvas.width = layer.width;
  if (canvas.height !== layer.height) canvas.height = layer.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(layer, 0, 0);
}
