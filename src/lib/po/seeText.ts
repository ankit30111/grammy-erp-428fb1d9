/**
 * Finds and reads the text in a photo of a paper: PP-OCRv6 (Apache 2.0) with our own steps around it. A phone photo lies turned and
 * slanted, in a shadow, with a keyboard above it. So every line is cut out along its own slope from the picture in its full size,
 * the paper is turned upright by trying both ways, and the places of the words are given as if the paper lay straight.
 * Only figures and arrays here, no canvas and no browser: scan.worker.ts uses it, and scripts/check-photos.mjs in Node.
 */
import type { Word } from "./readPo";

export interface Pic { data: Uint8ClampedArray | Uint8Array; width: number; height: number }
export interface Tensor { data: Float32Array; dims: readonly number[] }
export type Run = (data: Float32Array, dims: number[]) => Promise<Tensor>;
/** find: where text is. read: what a line says. signs: the letters it knows, the first one means "nothing". */
export interface Eyes { find: Run; read: Run; signs: string[] }
export type Turn = 0 | 90 | 180 | 270;
export interface How {
  /** How large the picture is looked at when text is searched. */ side: number;
  /** Takes shadows and weak light out first. */ even?: boolean;
  /** The person turned the paper: it stands like this, do not try. */ turn?: Turn;
  /** Only this part of the picture, 0 to 1. */ frame?: { x: number; y: number; w: number; h: number };
  step?: (done: number, of: number) => void;
}
/** A line of text in the photo: middle, width along the writing, height, slope; what it says and how certain that is. */
export interface Line extends Strip { t: string; c: number }
export interface Seen { lines: Line[]; /** The slope of the paper. */ main: number; /** Clockwise, to make the picture upright. */ turn: Turn }
interface Strip { cx: number; cy: number; w: number; h: number; a: number }
interface Said { t: string; c: number }

/** Half the size, again and again: a small copy taken from a large picture must not skip points. */
function halves(p: Pic): Pic[] {
  const out = [p];
  while (Math.min(out[out.length - 1].width, out[out.length - 1].height) > 64 && out.length < 6) {
    const s = out[out.length - 1], W = s.width >> 1, H = s.height >> 1, d = new Uint8ClampedArray(W * H * 4), w4 = s.width * 4;
    for (let y = 0, o = 0; y < H; y++) for (let x = 0, i = y * 2 * w4; x < W; x++, i += 8, o += 4) for (let k = 0; k < 3; k++) d[o + k] = (s.data[i + k] + s.data[i + 4 + k] + s.data[i + w4 + k] + s.data[i + w4 + 4 + k] + 2) >> 2;
    out.push({ data: d, width: W, height: H });
  }
  return out;
}
/** Cuts a W × H piece out of the picture: (x0, y0) is its corner, (ux, uy) one step to the right, (vx, vy) one step down. Blue, green, red. */
function cut(pics: Pic[], W: number, H: number, x0: number, y0: number, ux: number, uy: number, vx: number, vy: number, into: Float32Array, wide = W): void {
  const scale = Math.hypot(vx, vy), level = Math.max(0, Math.min(pics.length - 1, Math.floor(Math.log2(Math.max(1, scale)) + 0.3))), p = pics[level], f = 1 / (1 << level), w = p.width, h = p.height, d = p.data, area = wide * H;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const px = Math.max(0, Math.min(w - 1.001, (x0 + ux * (x + 0.5) + vx * (y + 0.5)) * f - 0.5)), py = Math.max(0, Math.min(h - 1.001, (y0 + uy * (x + 0.5) + vy * (y + 0.5)) * f - 0.5));
    const ix = px | 0, iy = py | 0, fx = px - ix, fy = py - iy, i = (iy * w + ix) * 4, j = i + w * 4, a = (1 - fx) * (1 - fy), b = fx * (1 - fy), c = (1 - fx) * fy, e = fx * fy, o = y * wide + x;
    for (let k = 0; k < 3; k++) into[k * area + o] = d[i + 2 - k] * a + d[i + 6 - k] * b + d[j + 2 - k] * c + d[j + 6 - k] * e;
  }
}

/** White paper everywhere: each point is compared with the lightest points around it. */
function evenLight(p: Pic): Pic {
  const G = Math.max(8, Math.round(Math.max(p.width, p.height) / 60)), gw = Math.ceil(p.width / G), gh = Math.ceil(p.height / G), grid = new Float32Array(gw * gh), lum = (i: number) => (p.data[i] * 3 + p.data[i + 1] * 6 + p.data[i + 2]) / 10;
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { const n = new Uint16Array(32); let all = 0; for (let yy = y * G; yy < Math.min(p.height, (y + 1) * G); yy += 2) for (let xx = x * G; xx < Math.min(p.width, (x + 1) * G); xx += 2) { n[(lum((yy * p.width + xx) * 4) | 0) >> 3]++; all++; } let k = 31, s = 0; while (k > 0 && (s += n[k]) < all * 0.15) k--; grid[y * gw + x] = k * 8 + 8; }
  const smooth = new Float32Array(grid.length); for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { let s = 0, n = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const yy = y + j, xx = x + i; if (yy >= 0 && xx >= 0 && yy < gh && xx < gw) { s += grid[yy * gw + xx]; n++; } } smooth[y * gw + x] = s / n; }
  const out = new Uint8ClampedArray(p.data.length);
  for (let y = 0, i = 0; y < p.height; y++) { const gy = Math.max(0, Math.min(gh - 1.001, y / G - 0.5)), y0 = gy | 0, fy = gy - y0, r1 = Math.min(gh - 1, y0 + 1) * gw; for (let x = 0; x < p.width; x++, i += 4) { const gx = Math.max(0, Math.min(gw - 1.001, x / G - 0.5)), x0 = gx | 0, fx = gx - x0, x1 = Math.min(gw - 1, x0 + 1), b = (smooth[y0 * gw + x0] * (1 - fx) + smooth[y0 * gw + x1] * fx) * (1 - fy) + (smooth[r1 + x0] * (1 - fx) + smooth[r1 + x1] * fx) * fy, f = 235 / Math.max(48, b); out[i] = p.data[i] * f; out[i + 1] = p.data[i + 1] * f; out[i + 2] = p.data[i + 2] * f; out[i + 3] = 255; } }
  return { data: out, width: p.width, height: p.height };
}

/** The smallest slanted box around a patch of text. */
function around(pts: [number, number][]): Strip | null {
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), half = (l: [number, number][]) => { const h: [number, number][] = []; for (const p of l) { while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
  const hull = [...half(pts), ...half([...pts].reverse())]; if (hull.length < 3) return null;
  let best: Strip | null = null;
  for (let i = 0; i < hull.length; i++) {
    const [x, y] = hull[i], [x2, y2] = hull[(i + 1) % hull.length], a = Math.atan2(y2 - y, x2 - x), c = Math.cos(a), s = Math.sin(a); let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (const [px, py] of hull) { const u = px * c + py * s, v = py * c - px * s; if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v; }
    const w = u1 - u0, h = v1 - v0; if (!best || w * h < best.w * best.h) { const u = (u0 + u1) / 2, v = (v0 + v1) / 2; best = { cx: u * c - v * s, cy: u * s + v * c, w, h, a }; }
  }
  return best;
}
/** The patches on the map of the finder, as slanted boxes in the points of the picture. */
function strips(map: Float32Array, W: number, H: number, kx: number, ky: number, ox: number, oy: number): Strip[] {
  const seen = new Uint8Array(W * H), stack: number[] = [], out: Strip[] = [];
  for (let s = 0; s < W * H; s++) {
    if (seen[s] || map[s] <= 0.2) continue;
    let sum = 0, n = 0; const ends = new Map<number, [number, number]>(); stack.push(s); seen[s] = 1;
    while (stack.length) { const i = stack.pop()!, x = i % W, y = (i / W) | 0, e = ends.get(y); sum += map[i]; n++; if (!e) ends.set(y, [x, x]); else { if (x < e[0]) e[0] = x; if (x > e[1]) e[1] = x; } for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const j = yy * W + xx; if (!seen[j] && map[j] > 0.2) { seen[j] = 1; stack.push(j); } } }
    if (n < 12 || sum / n < 0.45) continue;
    const b = around([...ends].flatMap(([y, [a, c]]): [number, number][] => [[a, y], [c + 1, y], [a, y + 1], [c + 1, y + 1]])); if (!b || Math.min(b.w, b.h) < 3) continue;
    const grow = (b.w * b.h * 1.4) / (b.w + b.h); // the finder marks the heart of a line, not its edge
    out.push({ cx: b.cx * kx + ox, cy: b.cy * ky + oy, w: (b.w + grow) * kx, h: (b.h + grow) * ky, a: b.a });
  }
  return out;
}
const PI = Math.PI, near = (a: number, to: number, step: number) => a - Math.round((a - to) / step) * step;

export async function see(photo: Pic, eyes: Eyes, how: How): Promise<Seen> {
  const base = how.even ? evenLight(photo) : photo, pics = halves(base), f = how.frame ?? { x: 0, y: 0, w: 1, h: 1 };
  const X = f.x * photo.width, Y = f.y * photo.height, PW = f.w * photo.width, PH = f.h * photo.height, k = Math.min(2, how.side / Math.max(PW, PH)), W = Math.max(64, Math.round((PW * k) / 32) * 32), H = Math.max(64, Math.round((PH * k) / 32) * 32);
  const x = new Float32Array(3 * W * H); cut(pics, W, H, X, Y, PW / W, 0, 0, PH / H, x);
  const mean = [0.485, 0.456, 0.406], sd = [0.229, 0.224, 0.225]; for (let c = 0, i = 0; c < 3; c++) for (let j = 0; j < W * H; j++, i++) x[i] = (x[i] / 255 - mean[c]) / sd[c];
  let boxes = strips((await eyes.find(x, [1, 3, H, W])).data, W, H, PW / W, PH / H, X, Y); if (!boxes.length) return { lines: [], main: 0, turn: how.turn ?? 0 };

  // the slope most lines agree on, as an axis without a direction
  for (const b of boxes) if (b.w < b.h) { [b.w, b.h] = [b.h, b.w]; b.a += PI / 2; }
  const long = boxes.filter((b) => b.w > 2.5 * b.h), vote = long.length > 2 ? long : boxes, turns = new Float32Array(180);
  for (const b of vote) { const d = Math.round((near(b.a, 0, PI) * 180) / PI); for (let j = -4; j <= 4; j++) turns[(d + j + 360) % 180] += Math.min(b.w, 12 * b.h) * (5 - Math.abs(j)); }
  const peak = turns.indexOf(Math.max(...turns)), slope = (b: Strip) => near(b.a, (peak * PI) / 180, PI), sorted = vote.filter((b) => Math.abs(slope(b) - (peak * PI) / 180) < 0.14).map((b) => ({ a: slope(b), w: b.w })).sort((a, b) => a.a - b.a), half = sorted.reduce((s, b) => s + b.w, 0) / 2; let run = 0, main = (peak * PI) / 180; for (const b of sorted) { run += b.w; if (run >= half) { main = b.a; break; } }

  const said = (b: Strip, a: number) => readStrip(pics, b, a, eyes);
  // which way up? The longest lines are read both ways. Text upside down gives letters too, but unsure ones.
  if (how.turn !== undefined) { const want = (-how.turn * PI) / 180, a = near(main, want, PI); main = Math.abs(a - want) < 0.7 ? a : want; }
  else { const some = boxes.filter((b) => Math.abs(slope(b) - near(main, slope(b), PI)) < 0.2 && b.w > 3 * b.h).sort((a, b) => Math.min(b.w / b.h, 14) * Math.sqrt(b.h) - Math.min(a.w / a.h, 14) * Math.sqrt(a.h)).slice(0, 6), first = near(main, 0, PI) === near(main, 0, 2 * PI) ? main : main + PI; let up = 0, down = 0;
    for (const b of some) { const a = await said(b, first), z = await said(b, first + PI); up += (a.c - 0.5) * Math.min(12, a.t.length); down += (z.c - 0.5) * Math.min(12, z.t.length); } main = down > up ? first + PI : first; }
  main = near(main, 0, 2 * PI); const turn = how.turn ?? ((((Math.round((-main * 2) / PI) % 4) + 4) % 4) * 90) as Turn;

  // each box in the direction of the paper: a single figure is higher than it is wide
  for (const b of boxes) { const a = near(b.a, main, PI / 2); if (Math.round(Math.abs(a - b.a) / (PI / 2)) % 2) [b.w, b.h] = [b.h, b.w]; b.a = Math.abs(a - main) < 0.2 && b.w > 1.5 * b.h ? a : main; }
  boxes = boxes.filter((b) => b.h < 0.2 * Math.max(PW, PH));
  const got: Line[] = []; let n = 0; for (const b of boxes) { const s = await said(b, b.a); if (s.t.trim() && s.c > 0.3) got.push({ ...b, t: s.t.trim(), c: Math.round(s.c * 100) / 100 }); how.step?.(++n, boxes.length); }
  return { lines: paperOnly(got, pics), main, turn };
}
async function readStrip(pics: Pic[], b: Strip, a: number, eyes: Eyes): Promise<Said> {
  const H = 48, k = b.h / H, W = Math.max(16, Math.min(2400, Math.round(b.w / k))), wide = Math.max(64, Math.ceil(W / 32) * 32), c = Math.cos(a), s = Math.sin(a), kx = b.w / W, x = new Float32Array(3 * H * wide);
  cut(pics, W, H, b.cx - (c * b.w) / 2 + (s * b.h) / 2, b.cy - (s * b.w) / 2 - (c * b.h) / 2, c * kx, s * kx, -s * k, c * k, x, wide);
  // from the darkest to the lightest of this line, so that a shadow or a pale print does not matter
  const n = new Uint32Array(256); for (let y = 0; y < H; y++) for (let i = 0; i < W; i++) n[x[H * wide + y * wide + i] | 0]++; let lo = 0, hi = 255, s0 = 0, s1 = 0; while (lo < 255 && (s0 += n[lo]) < W * H * 0.01) lo++; while (hi > 0 && (s1 += n[hi]) < W * H * 0.05) hi--;
  const span = Math.max(40, hi - lo), lift = 2 / span; for (let i = 0; i < x.length; i++) x[i] = i % wide < W ? Math.max(-1, Math.min(1, (x[i] - lo) * lift - 1)) : 1;
  const { data, dims } = await eyes.read(x, [1, 3, H, wide]), T = dims[1], C = dims[2]; let t = "", sum = 0, least = 1, count = 0, last = 0;
  for (let i = 0; i < T; i++) { let m = 0, v = -1; for (let j = 0, o = i * C; j < C; j++, o++) if (data[o] > v) { v = data[o]; m = j; } if (m && m !== last) { t += eyes.signs[m] ?? ""; sum += v; count++; if (v < least) least = v; } last = m; }
  // one wrong figure makes a number wrong, one wrong letter hardly matters in a name
  const c1 = count ? sum / count : 0; return { t, c: /[a-z]{3}/i.test(t) ? c1 : Math.min(c1, (c1 + least) / 2) };
}
/** The keys of a keyboard, the name on a phone beside the paper: light on dark. They go when most of the text is dark on light. */
function paperOnly(got: Line[], pics: Pic[]) {
  const p = pics[Math.min(1, pics.length - 1)], f = p.width / pics[0].width;
  const ground = got.map((b) => { const v: number[] = [], c = Math.cos(b.a), s = Math.sin(b.a); for (let i = 0; i < 24; i++) for (const e of [-0.5, 0, 0.5]) { const u = ((i + 0.5) / 24 - 0.5) * b.w, q = e * b.h, x = Math.round((b.cx + u * c - q * s) * f), y = Math.round((b.cy + u * s + q * c) * f); if (x < 0 || y < 0 || x >= p.width || y >= p.height) continue; const o = (y * p.width + x) * 4; v.push(p.data[o] * 0.3 + p.data[o + 1] * 0.6 + p.data[o + 2] * 0.1); } return v.sort((a, b) => a - b)[Math.floor(v.length * 0.6)] ?? 255; });
  const long = got.map((g, i) => ({ v: ground[i], n: g.t.length })).filter((g) => g.n > 5).sort((a, b) => a.v - b.v); if (long.length < 5) return got;
  const low = long[Math.floor(long.length * 0.1)].v, keep = got.filter((g, i) => g.t.length > 4 || ground[i] > low * 0.6); return keep.length > got.length / 2 ? keep : got;
}
/** Two readings of one photo: of each line the more certain one. Where two numbers differ, neither is certain. */
export function better(a: Seen, b: Seen): Seen {
  if (!a.lines.length || Math.abs(near(a.main - b.main, 0, 2 * PI)) > 0.5) return b; if (!b.lines.length) return a;
  const size = (l: Line) => l.w * l.h, shared = (p: Line, q: Line) => { const c = Math.cos(p.a), s = Math.sin(p.a), dx = q.cx - p.cx, dy = q.cy - p.cy, x = Math.abs(dx * c + dy * s), y = Math.abs(dy * c - dx * s); return Math.max(0, Math.min(p.w, q.w, (p.w + q.w) / 2 - x)) * Math.max(0, Math.min(p.h, q.h, (p.h + q.h) / 2 - y)); };
  const kept: Line[] = [], digits = (t: string) => t.replace(/[^0-9]/g, "");
  for (const l of [...a.lines, ...b.lines].sort((p, q) => q.c + Math.min(q.t.length, 12) / 60 - p.c - Math.min(p.t.length, 12) / 60)) {
    const over = kept.find((k) => shared(k, l) > 0.4 * Math.min(size(k), size(l))); if (!over) { kept.push({ ...l }); continue; }
    if (l.c > 0.6 && shared(over, l) > 0.7 * Math.max(size(over), size(l)) && !/[a-z]{3}/i.test(over.t + l.t) && digits(over.t) !== digits(l.t)) over.c = Math.min(over.c, 0.6);
  }
  return { ...b, lines: kept };
}
/** The words where they would be if the paper lay flat and straight: the slopes of the lines say how it is turned and bent. */
export function flatWords({ lines, main }: Seen): Word[] {
  if (!lines.length) return []; const c = Math.cos(main), s = Math.sin(main), put = lines.map((b) => ({ x: b.cx * c + b.cy * s, y: b.cy * c - b.cx * s, w: b.w, h: b.h, k: Math.tan(Math.max(-0.2, Math.min(0.2, near(b.a, main, PI) - main))), t: b.t, c: b.c }));
  const mx = put.reduce((n, p) => n + p.x, 0) / put.length, my = put.reduce((n, p) => n + p.y, 0) / put.length, size = Math.max(...put.map((p) => Math.abs(p.x - mx)), ...put.map((p) => Math.abs(p.y - my)), 1);
  let use = put.filter((p) => p.w > 5 * p.h), fit = [0, 0, 0];
  for (let round = 0; round < 3 && use.length > 7; round++) { fit = plane(use.map((p) => [(p.x - mx) / size, (p.y - my) / size, p.k, p.w])); const off = (p: (typeof put)[0]) => Math.abs(p.k - fit[0] - (fit[1] * (p.x - mx)) / size - (fit[2] * (p.y - my)) / size), d = use.map(off).sort((a, b) => a - b)[use.length >> 1]; use = use.filter((p) => off(p) <= Math.max(0.004, 2.5 * d)); }
  const flat = put.map((p) => { const X = (p.x - mx) / size, Y = (p.y - my) / size; return { ...p, y: p.y - (fit[0] * X + (fit[1] * X * X) / 2 + fit[2] * X * Y) * size, x: p.x + fit[0] * Y * size }; }), left = Math.min(...flat.map((p) => p.x - p.w / 2)), top = Math.min(...flat.map((p) => p.y - p.h / 2));
  return flat.map((p) => ({ t: p.t, x: p.x - p.w / 2 - left + 10, y: p.y - p.h / 2 - top + 10, w: p.w, h: p.h, c: p.c })).sort((a, b) => a.y - b.y);
}
/** The first look is enough for a clean print. A pen, a shadow or a small photo leaves many lines uncertain. */
export const thin = (s: Seen) => s.lines.length < 12 || s.lines.filter((l) => l.c < 0.88).length > 0.1 * s.lines.length;
/** k = a + b·x + c·y, by least squares with weights. */
function plane(rows: number[][]): number[] {
  const m = [[1e-9, 0, 0, 0], [0, 0.02, 0, 0], [0, 0, 0.02, 0]]; let all = 0; for (const r of rows) all += r[3];
  for (const [x, y, k, w] of rows) { const v = [1, x, y, k], q = w / all; for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) m[i][j] += v[i] * v[j] * q; }
  for (let i = 0; i < 3; i++) { for (let r = 0; r < 3; r++) if (r !== i) { const f = m[r][i] / m[i][i]; for (let j = i; j < 4; j++) m[r][j] -= f * m[i][j]; } } return [m[0][3] / m[0][0], m[1][3] / m[1][1], m[2][3] / m[2][2]];
}
