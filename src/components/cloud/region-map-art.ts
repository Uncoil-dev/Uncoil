// The region map's pixel art: a dithered night-time world on the homepage grid, a yellow beacon on
// every region, and traces flying in to the region you point at. On the loading screen the logo's
// bars break into pixels that fly across the map to the region you picked. Pure, so it can be tested.

import { clamp01, easeInOut, hash } from "../marketing/home/math.ts";
import { CREAM, INK, PALE, YELLOW, dith, type Px } from "../marketing/home/pixels.ts";
import { MAP_H, MAP_W, isLand, toMapCell } from "./world-mask.ts";

export type Beacon = { id: string; lat: number; lon: number };
export type MapScene = {
  beacons: readonly Beacon[];
  /** The beacon traces fly to, and the one that is lit brighter. */
  active: string | null;
  seconds: number;
  /** Loading screen: 0..1 for the logo bars flying to the active beacon. Leave out on the picker. */
  connect?: number;
};

type Fit = { s: number; ox: number; oy: number };
type Cells = { land: Uint8Array; coast: Uint8Array; spots: number[] };

/** The largest scale that fits the whole map in the buffer, centred. */
export function fitMap(w: number, h: number): Fit {
  const s = Math.min(w / MAP_W, h / MAP_H);
  return { s, ox: (w - MAP_W * s) / 2, oy: (h - MAP_H * s) / 2 };
}

export function beaconCell(b: Beacon, fit: Fit) {
  const c = toMapCell(b.lat, b.lon);
  return { x: Math.round(fit.ox + c.x * fit.s), y: Math.round(fit.oy + c.y * fit.s) };
}

const cache = new Map<string, Cells>();

/** Land and coast for every buffer cell, sampled nearest-neighbour from the mask. */
function cellsFor(w: number, h: number, fit: Fit): Cells {
  const key = `${w}x${h}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const land = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) land[y * w + x] = isLand(Math.floor((x + 0.5 - fit.ox) / fit.s), Math.floor((y + 0.5 - fit.oy) / fit.s)) ? 1 : 0;
  const coast = new Uint8Array(w * h);
  const spots: number[] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!land[i]) continue;
      spots.push(i);
      const edge = x === 0 || y === 0 || x === w - 1 || y === h - 1 || !land[i - 1] || !land[i + 1] || !land[i - w] || !land[i + w];
      coast[i] = edge ? 1 : 0;
    }
  if (cache.size > 8) cache.clear();
  const out = { land, coast, spots };
  cache.set(key, out);
  return out;
}

/** The logo's three bars, right-aligned, with the left end of each one dithered away. */
export function logoBars(x: number, y: number, k: number) {
  const out: { x: number; y: number }[] = [];
  [24, 16, 8].forEach((len, row) => {
    const w = len * k;
    for (let j = 0; j < 3 * k; j++)
      for (let i = 0; i < w; i++) if (i > w * 0.4 || dith(i, j, 0.25 + (i / (w * 0.4)) * 0.75)) out.push({ x: x - w + i, y: y + row * 5 * k + j });
  });
  return out;
}

/** Where the loading screen's logo bars start: mid-Atlantic, sized to the buffer. */
export function launchBars(w: number, h: number) {
  const fit = fitMap(w, h);
  const start = toMapCell(6, -14);
  return logoBars(Math.round(fit.ox + start.x * fit.s), Math.round(fit.oy + start.y * fit.s), Math.max(1, Math.floor(w / 140)));
}

function ring(px: Px, cx: number, cy: number, r: number, tone: number, c: number) {
  const n = Math.ceil(r * 7) + 8;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const x = Math.round(cx + Math.cos(a) * r);
    const y = Math.round(cy + Math.sin(a) * r * 0.8);
    if (dith(x, y, tone)) px.set(x, y, c);
  }
}

/** Point on an arc from a to b that lifts towards the top of the map. */
function arc(a: { x: number; y: number }, b: { x: number; y: number }, t: number) {
  const lift = Math.min(Math.hypot(b.x - a.x, b.y - a.y) * 0.35, 40);
  const cx = (a.x + b.x) / 2;
  const cy = Math.min(a.y, b.y) - lift;
  const u = 1 - t;
  return { x: u * u * a.x + 2 * u * t * cx + t * t * b.x, y: u * u * a.y + 2 * u * t * cy + t * t * b.y };
}

export function drawRegionMap(px: Px, scene: MapScene) {
  const { w, h } = px;
  const fit = fitMap(w, h);
  const { land, coast, spots } = cellsFor(w, h, fit);
  const t = scene.seconds;
  const connect = scene.connect;
  const target = scene.beacons.find((b) => b.id === scene.active) ?? scene.beacons[0];
  const home = target ? beaconCell(target, fit) : null;
  // On the loading screen the land around the region lights up once the bars have landed.
  const glow = connect === undefined ? 0 : clamp01((connect - 0.55) / 0.45);
  const glowR = glow * Math.max(w, h) * 0.22;
  // A slow sweep crosses the map, like a scan looking for the nearest region.
  const sweep = ((t / 8) % 1.3 - 0.15) * w;

  px.clear(INK);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!land[i]) continue;
      let tone = coast[i] ? 1 : 0.2;
      const d = Math.abs(x - sweep);
      if (d < 12) tone += (1 - d / 12) * 0.35;
      if (home && glowR > 0) {
        const r = Math.hypot(x - home.x, (y - home.y) * 1.25);
        if (r < glowR) tone += (1 - r / glowR) * 0.6;
      }
      if (dith(x, y, tone)) px.set(x, y, CREAM);
    }

  // Traces from all over the world fly in to the active region.
  if (home && spots.length && connect === undefined) {
    for (let k = 0; k < 14; k++) {
      const period = 2.6 + hash(k, 3) * 1.6;
      const lap = Math.floor((t + hash(k, 5) * period) / period);
      const p = ((t + hash(k, 5) * period) % period) / period;
      const from = spots[Math.floor(hash(k * 31 + lap, 7) * spots.length)];
      const a = { x: from % w, y: Math.floor(from / w) };
      if (Math.hypot(a.x - home.x, a.y - home.y) < 10 || p > 0.92) continue;
      const e = easeInOut(p / 0.92);
      for (let s = 4; s >= 0; s--) {
        const q = arc(a, home, Math.max(0, e - s * 0.025));
        if (s === 0) px.set(q.x, q.y, YELLOW);
        else if (dith(Math.round(q.x), Math.round(q.y), 1 - s * 0.2)) px.set(q.x, q.y, PALE);
      }
    }
  }

  // The logo's bars break up and fly to the region the visitor picked.
  let landed = 1;
  if (home && connect !== undefined) {
    const bars = launchBars(w, h);
    const minX = Math.min(...bars.map((b) => b.x));
    const span = Math.max(1, Math.max(...bars.map((b) => b.x)) - minX);
    let arrived = 0;
    bars.forEach((b, i) => {
      const seed = hash(i, 11);
      const local = clamp01((connect / 0.6 - ((b.x - minX) / span) * 0.4 - seed * 0.12) / 0.48);
      if (local >= 1) {
        arrived++;
        return;
      }
      const end = { x: home.x + Math.round((seed - 0.5) * 4), y: home.y + Math.round((hash(i, 13) - 0.5) * 4) };
      const q = local === 0 ? b : arc(b, end, easeInOut(local));
      px.set(q.x, q.y, local === 0 ? YELLOW : local < 0.85 ? YELLOW : PALE);
    });
    landed = arrived / bars.length;
  }

  for (const b of scene.beacons) {
    const c = beaconCell(b, fit);
    const on = b.id === target?.id;
    const reach = (on ? 16 : 9) * Math.min(1, w / 200);
    for (let r = 0; r < 2; r++) {
      const phase = ((t / (on ? 1.6 : 2.4) + r / 2) % 1);
      ring(px, c.x, c.y, 2 + phase * reach * (on ? 0.6 + landed * 0.4 : 1), (1 - phase) * (on ? 0.9 : 0.55), on ? YELLOW : PALE);
    }
    if (on) {
      // A beam of light straight up from the region; brighter as the logo's pixels land.
      const beam = connect === undefined ? 0.55 : 0.25 + landed * 0.75;
      for (let y = c.y - 3; y >= 0; y--) {
        const fade = beam * (y / Math.max(1, c.y));
        if (dith(c.x, y, fade)) px.set(c.x, y, PALE);
        if (connect !== undefined && landed > 0.6 && dith(c.x + 1, y, fade * 0.6)) px.set(c.x + 1, y, PALE);
      }
    }
    const size = on && w >= 150 ? 2 : 1;
    px.rect(c.x - size - 1, c.y - size - 1, size * 2 + 3, size * 2 + 3, INK);
    px.rect(c.x - size, c.y - size, size * 2 + 1, size * 2 + 1, on ? YELLOW : PALE);
  }
}
