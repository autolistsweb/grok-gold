import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getInitial, inLondon, LAW, markToBar, rehearse, step, type Bar, type Position } from "./engine.ts";
import { DETECTORS, readSpiders } from "./spiders.ts";

type OHLC = [number, number, number, number];
type Drill = { id: string; dir: -1 | 0 | 1; kind: "entry" | "veto"; bars: Bar[] };

function quietAt(i: number, px = 100): OHLC {
  const o = px;
  const c = px + (i % 2 === 0 ? 0.04 : -0.03);
  return [o, Math.max(o, c) + 0.06, Math.min(o, c) - 0.06, c];
}

function pack(n: number, tail: OHLC[]): Bar[] {
  if (n % 5 === 0) throw new Error(`length ${n} also closes M5`);
  const bars: Bar[] = [];
  const headN = n - tail.length;
  for (let i = 0; i < headN; i++) {
    const [o, h, l, c] = quietAt(i);
    bars.push({ t: i, o, h, l, c });
  }
  tail.forEach(([o, h, l, c], k) => bars.push({ t: headN + k, o, h, l, c }));
  return bars;
}

function paint(n: number, at: (i: number) => OHLC): Bar[] {
  if (n % 5 === 0) throw new Error(`length ${n} also closes M5`);
  return Array.from({ length: n }, (_, i) => {
    const [o, h, l, c] = at(i);
    return { t: i, o, h, l, c };
  });
}

function path(closes: number[], poke: { i: number; h?: number; l?: number }[] = []): Bar[] {
  if (closes.length % 5 === 0) throw new Error(`length ${closes.length} also closes M5`);
  const bars: Bar[] = closes.map((c, i) => {
    const o = i === 0 ? c : closes[i - 1];
    return { t: i, o, h: Math.max(o, c) + 0.12, l: Math.min(o, c) - 0.12, c };
  });
  for (const p of poke) {
    if (p.h !== undefined) bars[p.i].h = Math.max(bars[p.i].h, p.h);
    if (p.l !== undefined) bars[p.i].l = Math.min(bars[p.i].l, p.l);
  }
  return bars;
}

function ramp(n: number, start: number, step: number, last: OHLC): Bar[] {
  const bars: Bar[] = [];
  let px = start;
  for (let i = 0; i < n - 1; i++) {
    const o = px;
    const c = px + step;
    bars.push({ t: i, o, h: Math.max(o, c) + 0.04, l: Math.min(o, c) - 0.04, c });
    px = c;
  }
  bars.push({ t: n - 1, o: last[0], h: last[1], l: last[2], c: last[3] });
  return bars;
}

function spoil(bars: Bar[], dir: -1 | 0 | 1): Bar[] {
  const next = bars.map((b) => ({ ...b }));
  const prev = next[next.length - 2];
  const top = Math.max(prev.o, prev.c);
  const bot = Math.min(prev.o, prev.c);
  const span = Math.max(0.25, top - bot);
  const t = prev.t + 1;
  if (dir === 0) {
    next[next.length - 1] = { t, o: bot, h: top + span * 0.04, l: bot - span * 0.02, c: top };
  } else if (dir > 0) {
    const o = top - span * 0.1;
    const c = bot + span * 0.25;
    next[next.length - 1] = { t, o, h: Math.max(o, c) + span * 0.04, l: Math.min(o, c) - span * 0.04, c };
  } else {
    const o = bot + span * 0.1;
    const c = top - span * 0.25;
    next[next.length - 1] = { t, o, h: Math.max(o, c) + span * 0.04, l: Math.min(o, c) - span * 0.04, c };
  }
  return next;
}

function lin(n: number, a: number, b: number): number[] {
  return Array.from({ length: n }, (_, i) => a + ((b - a) * i) / Math.max(1, n - 1));
}

function chochBull(): Bar[] {
  const c = Array.from({ length: 36 }, () => 100);
  for (let i = 6; i <= 9; i++) c[i] = 100 - (i - 5) * 0.4;
  for (let i = 10; i <= 14; i++) c[i] = c[9] + (i - 9) * 0.5;
  for (let i = 15; i <= 22; i++) c[i] = c[14] - (i - 14) * 0.55;
  for (let i = 23; i <= 35; i++) c[i] = c[22] + (i - 22) * 0.42;
  return path(c);
}

function chochBear(): Bar[] {
  const c = Array.from({ length: 36 }, () => 100);
  for (let i = 6; i <= 9; i++) c[i] = 100 + (i - 5) * 0.4;
  for (let i = 10; i <= 14; i++) c[i] = c[9] - (i - 9) * 0.5;
  for (let i = 15; i <= 22; i++) c[i] = c[14] + (i - 14) * 0.55;
  for (let i = 23; i <= 35; i++) c[i] = c[22] - (i - 22) * 0.42;
  return path(c);
}

function trendBull(): Bar[] {
  const c = Array.from({ length: 36 }, () => 100);
  for (let i = 4; i <= 8; i++) c[i] = 100 - (i - 3) * 0.35;
  for (let i = 9; i <= 12; i++) c[i] = c[8] + (i - 8) * 0.8;
  for (let i = 13; i <= 18; i++) c[i] = c[12] - (i - 12) * 0.28;
  for (let i = 19; i <= 24; i++) c[i] = c[18] + (i - 18) * 0.7;
  for (let i = 25; i <= 35; i++) c[i] = c[24] + (i - 24) * 0.12;
  return path(c);
}

function trendBear(): Bar[] {
  const c = Array.from({ length: 36 }, () => 100);
  for (let i = 4; i <= 8; i++) c[i] = 100 + (i - 3) * 0.35;
  for (let i = 9; i <= 12; i++) c[i] = c[8] - (i - 8) * 0.8;
  for (let i = 13; i <= 18; i++) c[i] = c[12] + (i - 12) * 0.28;
  for (let i = 19; i <= 24; i++) c[i] = c[18] - (i - 18) * 0.7;
  for (let i = 25; i <= 35; i++) c[i] = c[24] - (i - 24) * 0.12;
  return path(c);
}

function doubleBottom(): Bar[] {
  const c = Array.from({ length: 36 }, () => 100);
  for (let i = 6; i <= 10; i++) c[i] = 100 - (i - 5) * 0.55;
  for (let i = 11; i <= 16; i++) c[i] = c[10] + (i - 10) * 0.55;
  for (let i = 17; i <= 24; i++) c[i] = c[16] - (i - 16) * 0.42;
  for (let i = 25; i <= 35; i++) c[i] = c[24] + (i - 24) * 0.48;
  return path(c);
}

function doubleTop(): Bar[] {
  const c = Array.from({ length: 36 }, () => 100);
  for (let i = 6; i <= 10; i++) c[i] = 100 + (i - 5) * 0.55;
  for (let i = 11; i <= 16; i++) c[i] = c[10] - (i - 10) * 0.55;
  for (let i = 17; i <= 24; i++) c[i] = c[16] + (i - 16) * 0.42;
  for (let i = 25; i <= 35; i++) c[i] = c[24] - (i - 24) * 0.48;
  return path(c);
}

function equalLows(): Bar[] {
  const bars = doubleBottom();
  const last = bars.length - 1;
  const swing = Math.min(...bars.slice(8, 26).map((b) => b.l));
  bars[last] = { t: last, o: swing + 0.35, h: swing + 0.55, l: swing - 0.7, c: swing + 0.45 };
  return bars;
}

function equalHighs(): Bar[] {
  const bars = doubleTop();
  const last = bars.length - 1;
  const swing = Math.max(...bars.slice(8, 26).map((b) => b.h));
  bars[last] = { t: last, o: swing - 0.35, h: swing + 0.7, l: swing - 0.55, c: swing - 0.45 };
  return bars;
}

function rsiDivBull(): Bar[] {
  const c = Array.from({ length: 36 }, () => 100);
  for (let i = 11; i <= 16; i++) c[i] = 100 - (i - 10) * 1.7;
  for (let i = 17; i <= 22; i++) c[i] = c[16] + (i - 16) * 1.3;
  for (let i = 23; i <= 28; i++) c[i] = c[22] - (i - 22) * 0.45;
  for (let i = 29; i <= 35; i++) c[i] = c[28] + (i - 28) * 0.35;
  return path(c, [{ i: 28, l: c[28] - 6 }]);
}

function rsiDivBear(): Bar[] {
  const c = Array.from({ length: 36 }, () => 100);
  for (let i = 11; i <= 16; i++) c[i] = 100 + (i - 10) * 1.7;
  for (let i = 17; i <= 22; i++) c[i] = c[16] - (i - 16) * 1.3;
  for (let i = 23; i <= 28; i++) c[i] = c[22] + (i - 22) * 0.45;
  for (let i = 29; i <= 35; i++) c[i] = c[28] - (i - 28) * 0.35;
  return path(c, [{ i: 28, h: c[28] + 6 }]);
}

function pullUp(): Bar[] {
  const bars = ramp(32, 100, 0.22, [100, 100, 100, 100]);
  const prevC = bars[30].c;
  bars[30] = { t: 30, o: prevC + 0.2, h: prevC + 0.28, l: prevC - 2.8, c: prevC - 2.5 };
  bars[31] = { t: 31, o: prevC - 2.45, h: prevC - 0.2, l: prevC - 2.6, c: prevC - 0.35 };
  return bars;
}

function pullDown(): Bar[] {
  const bars = ramp(32, 120, -0.22, [100, 100, 100, 100]);
  const prevC = bars[30].c;
  bars[30] = { t: 30, o: prevC - 0.2, h: prevC + 2.8, l: prevC - 0.28, c: prevC + 2.5 };
  bars[31] = { t: 31, o: prevC + 2.45, h: prevC + 2.6, l: prevC + 0.2, c: prevC + 0.35 };
  return bars;
}

function smaReclaim(): Bar[] {
  const bars = ramp(28, 100, 0.08, [100, 100, 100, 100]);
  const prev = bars[26].c;
  bars[26] = { t: 26, o: prev, h: prev + 0.05, l: prev - 1.6, c: prev - 1.45 };
  bars[27] = { t: 27, o: prev - 1.4, h: prev + 0.15, l: prev - 1.5, c: prev - 0.05 };
  return bars;
}

const drills: Drill[] = [
  { id: "hammer", dir: 1, kind: "entry", bars: pack(24, [[99.85, 100.05, 98.4, 99.98]]) },
  { id: "inv_hammer", dir: 1, kind: "entry", bars: pack(24, [[100.25, 100.32, 99.9, 99.95], [99.7, 101.7, 99.62, 99.88]]) },
  { id: "shooting_star", dir: -1, kind: "entry", bars: pack(24, [[100.2, 102.3, 100.05, 100.08]]) },
  { id: "hanging_man", dir: -1, kind: "entry", bars: pack(24, [[99.9, 100.4, 99.85, 100.32], [100.45, 100.58, 98.55, 100.28]]) },
  { id: "bull_engulf", dir: 1, kind: "entry", bars: pack(24, [[100.55, 100.6, 99.98, 100.05], [100.0, 100.8, 99.94, 100.72]]) },
  { id: "bear_engulf", dir: -1, kind: "entry", bars: pack(24, [[99.6, 100.15, 99.55, 100.1], [100.15, 100.2, 99.35, 99.42]]) },
  { id: "morning_star", dir: 1, kind: "entry", bars: pack(24, [[101.2, 101.28, 99.48, 99.6], [99.55, 99.85, 99.4, 99.7], [99.75, 100.75, 99.65, 100.65]]) },
  { id: "evening_star", dir: -1, kind: "entry", bars: pack(24, [[99.4, 101.15, 99.35, 101.05], [101.0, 101.2, 100.75, 100.9], [100.85, 100.95, 99.85, 99.95]]) },
  { id: "three_soldiers", dir: 1, kind: "entry", bars: pack(24, [[99.5, 100.48, 99.46, 100.4], [100.0, 101.02, 99.95, 100.95], [100.55, 101.52, 100.5, 101.45]]) },
  { id: "three_crows", dir: -1, kind: "entry", bars: pack(24, [[101.2, 101.24, 100.22, 100.3], [100.7, 100.75, 99.68, 99.75], [100.15, 100.2, 99.15, 99.22]]) },
  { id: "piercing", dir: 1, kind: "entry", bars: pack(24, [[101.2, 101.28, 99.7, 99.8], [99.5, 100.8, 99.45, 100.7]]) },
  { id: "dark_cloud", dir: -1, kind: "entry", bars: pack(24, [[99.5, 101.05, 99.45, 100.95], [101.15, 101.2, 99.9, 100.05]]) },
  { id: "bull_maru", dir: 1, kind: "entry", bars: pack(24, [[100.0, 101.42, 99.98, 101.4]]) },
  { id: "bear_maru", dir: -1, kind: "entry", bars: pack(24, [[101.2, 101.22, 99.78, 99.8]]) },
  { id: "tweezer_bottom", dir: 1, kind: "entry", bars: pack(24, [[100.45, 100.5, 99.7, 100.05], [99.85, 100.4, 99.7, 100.35]]) },
  { id: "tweezer_top", dir: -1, kind: "entry", bars: pack(24, [[99.7, 100.6, 99.65, 100.4], [100.35, 100.6, 99.85, 99.95]]) },
  { id: "dragonfly", dir: 1, kind: "entry", bars: pack(24, [[100.06, 100.1, 98.2, 100.08]]) },
  { id: "gravestone", dir: -1, kind: "entry", bars: pack(24, [[100.02, 101.9, 99.96, 99.99]]) },
  { id: "doji", dir: 0, kind: "veto", bars: pack(24, [[100.02, 100.95, 99.15, 100.06]]) },
  { id: "bull_harami", dir: 1, kind: "entry", bars: pack(24, [[101.2, 101.28, 99.5, 99.6], [99.9, 100.6, 99.85, 100.5]]) },
  { id: "bear_harami", dir: -1, kind: "entry", bars: pack(24, [[99.5, 101.15, 99.45, 101.05], [100.7, 100.78, 99.85, 99.95]]) },
  { id: "morning_doji", dir: 1, kind: "entry", bars: pack(24, [[101.4, 101.48, 99.42, 99.5], [99.55, 99.9, 99.3, 99.58], [99.7, 100.85, 99.6, 100.75]]) },
  { id: "evening_doji", dir: -1, kind: "entry", bars: pack(24, [[99.4, 101.35, 99.35, 101.25], [101.15, 101.4, 100.85, 101.18], [101.05, 101.1, 99.85, 99.95]]) },
  { id: "three_inside_up", dir: 1, kind: "entry", bars: pack(24, [[101.0, 101.08, 99.62, 99.7], [99.9, 100.5, 99.85, 100.4], [100.5, 101.4, 100.4, 101.3]]) },
  { id: "three_inside_down", dir: -1, kind: "entry", bars: pack(24, [[99.6, 101.05, 99.55, 100.95], [100.7, 100.78, 100.05, 100.15], [100.05, 100.1, 99.3, 99.4]]) },
  { id: "three_outside_up", dir: 1, kind: "entry", bars: pack(24, [[100.7, 100.75, 100.02, 100.1], [100.0, 100.95, 99.95, 100.85], [100.9, 101.25, 100.85, 101.15]]) },
  { id: "three_outside_down", dir: -1, kind: "entry", bars: pack(24, [[99.9, 100.55, 99.85, 100.5], [100.6, 100.65, 99.65, 99.75], [99.7, 99.75, 99.3, 99.4]]) },
  { id: "bull_belt", dir: 1, kind: "entry", bars: pack(24, [[99.6, 101.08, 99.58, 101.0]]) },
  { id: "bear_belt", dir: -1, kind: "entry", bars: pack(24, [[101.15, 101.18, 99.7, 99.78]]) },
  {
    id: "rising_three",
    dir: 1,
    kind: "entry",
    bars: pack(24, [
      [100, 102.1, 99.95, 102],
      [101.2, 101.4, 100.6, 101.0],
      [101.0, 101.3, 100.7, 101.15],
      [101.1, 101.25, 100.8, 100.95],
      [101.3, 102.55, 101.2, 102.45],
    ]),
  },
  {
    id: "falling_three",
    dir: -1,
    kind: "entry",
    bars: pack(24, [
      [102, 102.05, 99.9, 100],
      [100.8, 101.4, 100.55, 101.0],
      [101.0, 101.3, 100.7, 100.85],
      [100.9, 101.2, 100.65, 101.05],
      [100.7, 100.8, 99.4, 99.55],
    ]),
  },
  { id: "bull_kicking", dir: 1, kind: "entry", bars: pack(24, [[101.0, 101.05, 99.75, 99.8], [101.4, 102.65, 101.35, 102.6]]) },
  { id: "bear_kicking", dir: -1, kind: "entry", bars: pack(24, [[99.7, 100.95, 99.65, 100.9], [99.3, 99.35, 98.05, 98.1]]) },
  { id: "bull_counter", dir: 1, kind: "entry", bars: pack(24, [[101.0, 101.08, 99.7, 99.8], [99.4, 99.85, 99.35, 99.8]]) },
  { id: "bear_counter", dir: -1, kind: "entry", bars: pack(24, [[99.6, 100.85, 99.55, 100.8], [101.1, 101.15, 100.75, 100.8]]) },
  { id: "matching_low", dir: 1, kind: "entry", bars: pack(24, [[100.6, 100.65, 99.8, 100.15], [100.45, 100.5, 99.8, 100.22]]) },
  { id: "matching_high", dir: -1, kind: "entry", bars: pack(24, [[99.8, 100.6, 99.75, 100.35], [100.05, 100.6, 99.95, 100.2]]) },
  { id: "bull_sep", dir: 1, kind: "entry", bars: pack(24, [[100.4, 100.48, 99.65, 99.75], [100.4, 101.1, 100.35, 101.0]]) },
  { id: "bear_sep", dir: -1, kind: "entry", bars: pack(24, [[99.7, 100.45, 99.65, 100.4], [99.7, 99.75, 99.05, 99.15]]) },
  { id: "on_neck", dir: -1, kind: "entry", bars: pack(24, [[101.2, 101.28, 99.5, 99.6], [99.2, 99.55, 99.15, 99.5]]) },
  { id: "in_neck", dir: -1, kind: "entry", bars: pack(24, [[101.2, 101.28, 99.5, 99.6], [99.4, 99.9, 99.35, 99.85]]) },
  { id: "thrusting", dir: -1, kind: "entry", bars: pack(24, [[101.2, 101.28, 99.5, 99.6], [99.7, 100.2, 99.65, 100.15]]) },
  { id: "homing_pigeon", dir: 1, kind: "entry", bars: pack(24, [[101.0, 101.08, 99.52, 99.6], [100.6, 100.65, 99.85, 99.95]]) },
  { id: "stick_sandwich", dir: 1, kind: "entry", bars: pack(24, [[100.8, 100.88, 99.82, 99.9], [99.85, 100.6, 99.8, 100.5], [100.45, 100.5, 99.8, 99.9]]) },
  { id: "advance_block", dir: 0, kind: "veto", bars: pack(24, [[100, 101.3, 99.95, 101.2], [101.05, 101.9, 100.95, 101.75], [101.55, 102.55, 101.5, 101.9]]) },
  { id: "high_wave", dir: 0, kind: "veto", bars: pack(24, [[100.0, 100.95, 99.15, 100.28]]) },
  { id: "upside_tasuki", dir: 1, kind: "entry", bars: pack(24, [[100, 100.9, 99.95, 100.8], [101.2, 102.0, 101.15, 101.9], [101.6, 101.65, 100.95, 101.0]]) },
  { id: "downside_tasuki", dir: -1, kind: "entry", bars: pack(24, [[101, 101.05, 100.1, 100.2], [99.8, 99.85, 99.0, 99.1], [99.3, 100.0, 99.25, 99.85]]) },
  { id: "fvg_bull", dir: 1, kind: "entry", bars: pack(24, [[100, 100.2, 99.8, 100.05], [100.4, 101.5, 100.3, 101.4], [101.35, 101.7, 101.2, 101.5]]) },
  { id: "fvg_bear", dir: -1, kind: "entry", bars: pack(24, [[100, 100.2, 99.8, 99.95], [99.6, 99.7, 98.5, 98.6], [98.7, 98.8, 98.35, 98.5]]) },
  { id: "bos_bull", dir: 1, kind: "entry", bars: pack(24, [[100.4, 101.7, 100.3, 101.6]]) },
  { id: "bos_bear", dir: -1, kind: "entry", bars: pack(24, [[99.7, 99.8, 98.4, 98.5]]) },
  { id: "sweep_low", dir: 1, kind: "entry", bars: pack(24, [[100.15, 100.25, 99.15, 100.08]]) },
  { id: "sweep_high", dir: -1, kind: "entry", bars: pack(24, [[99.95, 100.95, 99.85, 100.0]]) },
  {
    id: "ob_bull",
    dir: 1,
    kind: "entry",
    bars: paint(24, (i) => {
      if (i === 16) return [100.5, 100.55, 99.9, 100.0];
      if (i === 17) return [100.05, 103.2, 100.0, 103.05];
      if (i === 23) return [100.3, 100.75, 100.15, 100.6];
      return quietAt(i);
    }),
  },
  {
    id: "ob_bear",
    dir: -1,
    kind: "entry",
    bars: paint(24, (i) => {
      if (i === 16) return [99.6, 100.2, 99.55, 100.15];
      if (i === 17) return [100.1, 100.15, 97.0, 97.15];
      if (i === 23) return [99.7, 99.95, 99.4, 99.5];
      return quietAt(i);
    }),
  },
  { id: "choch_bull", dir: 1, kind: "entry", bars: chochBull() },
  { id: "choch_bear", dir: -1, kind: "entry", bars: chochBear() },
  {
    id: "breaker_bull",
    dir: 1,
    kind: "entry",
    bars: paint(24, (i) => {
      if (i === 12) return [101.2, 101.5, 100.5, 100.6];
      if (i === 18) return [100.45, 100.6, 100.05, 100.3];
      if (i === 23) return [101.2, 101.95, 101.05, 101.8];
      return quietAt(i);
    }),
  },
  {
    id: "breaker_bear",
    dir: -1,
    kind: "entry",
    bars: paint(24, (i) => {
      if (i === 12) return [99.5, 100.1, 99.2, 100.05];
      if (i === 18) return [100.2, 100.7, 100.05, 100.4];
      if (i === 23) return [99.4, 99.5, 98.9, 99.0];
      return quietAt(i);
    }),
  },
  { id: "equal_lows", dir: 1, kind: "entry", bars: equalLows() },
  { id: "equal_highs", dir: -1, kind: "entry", bars: equalHighs() },
  { id: "displacement_bull", dir: 1, kind: "entry", bars: pack(24, [[100.1, 102.4, 100.05, 102.2]]) },
  { id: "displacement_bear", dir: -1, kind: "entry", bars: pack(24, [[100.2, 100.25, 97.9, 98.05]]) },
  {
    id: "premium_fade",
    dir: -1,
    kind: "entry",
    bars: paint(31, (i) => (i === 30 ? [101.15, 101.3, 100.85, 100.95] : [100 + (i % 7) * 0.04, 100.9, 99.3, 100 + ((i + 3) % 5) * 0.05])),
  },
  {
    id: "discount_buy",
    dir: 1,
    kind: "entry",
    bars: paint(31, (i) => (i === 30 ? [99.45, 99.7, 99.35, 99.6] : [100 + (i % 7) * 0.04, 101.4, 99.3, 100.2])),
  },
  { id: "rejection_bull", dir: 1, kind: "entry", bars: pack(24, [[99.9, 100.15, 98.3, 100.0]]) },
  { id: "rejection_bear", dir: -1, kind: "entry", bars: pack(24, [[100.15, 101.8, 99.95, 100.1]]) },
  {
    id: "mitigation_bull",
    dir: 1,
    kind: "entry",
    bars: paint(24, (i) => {
      if (i === 18) return [100, 102.45, 99.9, 102.3];
      if (i === 23) return [100.8, 101.55, 100.5, 101.35];
      return quietAt(i);
    }),
  },
  {
    id: "mitigation_bear",
    dir: -1,
    kind: "entry",
    bars: paint(24, (i) => {
      if (i === 18) return [102.2, 102.3, 99.7, 99.9];
      if (i === 23) return [101.0, 101.4, 100.3, 100.5];
      return quietAt(i);
    }),
  },
  { id: "trend_bull", dir: 1, kind: "entry", bars: trendBull() },
  { id: "trend_bear", dir: -1, kind: "entry", bars: trendBear() },
  { id: "range_fade", dir: -1, kind: "entry", bars: paint(24, (i) => (i === 23 ? [101.35, 101.5, 101.1, 101.2] : [100, 101.4, 99.2, 100.1 + (i % 2) * 0.05])) },
  { id: "range_break_bull", dir: 1, kind: "entry", bars: pack(24, [[100.3, 101.5, 100.2, 101.35]]) },
  { id: "range_break_bear", dir: -1, kind: "entry", bars: pack(24, [[99.8, 99.9, 98.6, 98.75]]) },
  { id: "double_bottom", dir: 1, kind: "entry", bars: doubleBottom() },
  { id: "double_top", dir: -1, kind: "entry", bars: doubleTop() },
  { id: "inside_break_bull", dir: 1, kind: "entry", bars: pack(24, [[99.6, 100.85, 99.35, 100.6], [100.15, 100.45, 99.7, 99.95], [100.2, 101.2, 100.05, 101.05]]) },
  { id: "inside_break_bear", dir: -1, kind: "entry", bars: pack(24, [[99.6, 100.85, 99.35, 100.6], [100.15, 100.45, 99.7, 99.95], [99.8, 99.9, 99.05, 99.15]]) },
  { id: "outside_bull", dir: 1, kind: "entry", bars: pack(24, [[99.9, 100.4, 99.7, 100.2], [99.85, 100.85, 99.4, 100.7]]) },
  { id: "outside_bear", dir: -1, kind: "entry", bars: pack(24, [[100.0, 100.4, 99.7, 99.9], [100.15, 100.7, 99.35, 99.5]]) },
  { id: "key_rev_bull", dir: 1, kind: "entry", bars: pack(24, [[100.2, 100.3, 99.8, 99.9], [99.7, 100.25, 99.4, 100.15]]) },
  { id: "key_rev_bear", dir: -1, kind: "entry", bars: pack(24, [[99.8, 100.25, 99.75, 100.15], [100.3, 100.7, 99.85, 99.95]]) },
  { id: "pullback_up", dir: 1, kind: "entry", bars: pullUp() },
  { id: "pullback_down", dir: -1, kind: "entry", bars: pullDown() },
  { id: "gap_hold_bull", dir: 1, kind: "entry", bars: pack(24, [[100, 100.2, 99.9, 100.1], [100.55, 101.05, 100.5, 100.95]]) },
  { id: "gap_hold_bear", dir: -1, kind: "entry", bars: pack(24, [[100, 100.15, 99.8, 99.9], [99.35, 99.4, 98.8, 98.95]]) },
  { id: "failed_bull", dir: 1, kind: "entry", bars: pack(24, [[100.1, 100.15, 99.35, 99.7], [99.75, 100.55, 99.7, 100.45]]) },
  { id: "failed_bear", dir: -1, kind: "entry", bars: pack(24, [[99.9, 100.75, 99.85, 100.55], [100.4, 100.45, 99.55, 99.7]]) },
  {
    id: "four_up",
    dir: 1,
    kind: "entry",
    bars: pack(24, [
      [99.8, 100.4, 99.75, 100.32],
      [100.2, 100.95, 100.15, 100.85],
      [100.7, 101.45, 100.65, 101.35],
      [101.2, 102.05, 101.15, 101.95],
    ]),
  },
  {
    id: "four_down",
    dir: -1,
    kind: "entry",
    bars: pack(24, [
      [101.3, 101.35, 100.65, 100.75],
      [100.9, 100.95, 100.2, 100.28],
      [100.4, 100.45, 99.7, 99.8],
      [99.95, 100.0, 99.2, 99.3],
    ]),
  },
  { id: "ema_cross_bull", dir: 1, kind: "entry", bars: pack(28, [[100.1, 102.4, 100.05, 102.25]]) },
  { id: "ema_cross_bear", dir: -1, kind: "entry", bars: pack(28, [[99.9, 99.95, 97.6, 97.75]]) },
  { id: "rsi_oversold", dir: 1, kind: "entry", bars: ramp(28, 110, -0.55, [95.2, 95.7, 95.05, 95.55]) },
  { id: "rsi_overbought", dir: -1, kind: "entry", bars: ramp(28, 80, 0.55, [94.6, 94.7, 93.9, 94.05]) },
  { id: "rsi_div_bull", dir: 1, kind: "entry", bars: rsiDivBull() },
  { id: "rsi_div_bear", dir: -1, kind: "entry", bars: rsiDivBear() },
  { id: "nr_bull", dir: 1, kind: "entry", bars: pack(24, [[100.0, 100.04, 99.98, 100.02], [100.05, 100.9, 100.0, 100.75]]) },
  { id: "nr_bear", dir: -1, kind: "entry", bars: pack(24, [[100.0, 100.04, 99.98, 100.02], [99.95, 100.0, 99.15, 99.3]]) },
  { id: "sma_reclaim", dir: 1, kind: "entry", bars: smaReclaim() },
];

function hammerBars(): Bar[] {
  const found = drills.find((d) => d.id === "hammer");
  if (!found) throw new Error("hammer drill missing");
  return found.bars;
}

function stopOut(pos: Position): Bar {
  if (pos.dir === 1) {
    return { t: pos.openedAt + 1, o: pos.entry, h: pos.entry, l: pos.sl - 1, c: pos.sl };
  }
  return { t: pos.openedAt + 1, o: pos.entry, h: pos.sl + 1, l: pos.entry, c: pos.sl };
}

function targetHit(pos: Position): Bar {
  if (pos.dir === 1) {
    return { t: pos.openedAt + 1, o: pos.entry, h: pos.tp + 0.4, l: (pos.sl + pos.entry) / 2, c: pos.tp };
  }
  return { t: pos.openedAt + 1, o: pos.entry, h: (pos.sl + pos.entry) / 2, l: pos.tp - 0.4, c: pos.tp };
}

describe("spider patterns", () => {
  it("runs 100 distinct spiders", () => {
    assert.equal(DETECTORS.length, 100);
    assert.equal(new Set(DETECTORS.map((d) => d.id)).size, 100);
    assert.equal(drills.length, 100);
    for (const det of DETECTORS) {
      assert.ok(det.rule.length > 12, det.id);
      assert.ok(["candle", "smc", "structure", "momentum"].includes(det.family), det.id);
    }
  });

  it("reads each textbook pattern and rejects a broken last bar", () => {
    const problems: string[] = [];
    const seen = new Set<string>();
    for (const drill of drills) {
      if (seen.has(drill.id)) problems.push(`duplicate drill ${drill.id}`);
      seen.add(drill.id);
      const hits = readSpiders(drill.bars);
      const hit = hits.find((h) => h.id === drill.id);
      if (!hit) {
        problems.push(`${drill.id} did not fire; saw ${hits.map((h) => h.id).join(", ") || "nothing"}`);
        continue;
      }
      if (hit.kind !== drill.kind || hit.dir !== drill.dir) {
        problems.push(`${drill.id} read ${hit.kind} ${hit.dir}, expected ${drill.kind} ${drill.dir}`);
      }
      if (hit.kind === "entry") {
        const close = drill.bars[drill.bars.length - 1].c;
        if (hit.dir === 1 && !(hit.sl < close && hit.tp > close)) problems.push(`${drill.id} stop/target on the wrong side`);
        if (hit.dir === -1 && !(hit.sl > close && hit.tp < close)) problems.push(`${drill.id} stop/target on the wrong side`);
        if (!(hit.confidence >= 66 && hit.confidence <= 90)) problems.push(`${drill.id} confidence ${hit.confidence}`);
      }
      const broken = readSpiders(spoil(drill.bars, drill.dir));
      if (broken.some((h) => h.id === drill.id)) problems.push(`${drill.id} still fired after the pattern was broken`);
    }
    for (const det of DETECTORS) if (!seen.has(det.id)) problems.push(`no textbook for ${det.id}`);
    assert.equal(problems.length, 0, problems.join("\n"));
  });
});

describe("controller and memory", () => {
  it("lets the hammer propose and only the controller open", () => {
    const s = rehearse(null, "XAUUSD", hammerBars(), { only: "hammer", tradesToday: 0 });
    assert.equal(s.positions.length, 1);
    const pos = s.positions[0];
    assert.equal(pos.spiderId, "hammer");
    assert.equal(pos.dir, 1);
    assert.equal(pos.symbol, "XAUUSD");
    assert.ok(Math.abs(Math.abs(pos.tp - pos.entry) * pos.units - LAW.poundTarget) < 0.05, `target pounds ${Math.abs(pos.tp - pos.entry) * pos.units}`);
    assert.ok(pos.riskUsd <= 1, `scratch ${pos.riskUsd}`);
    assert.equal(pos.sl, pos.entry);
    assert.ok(pos.tp > pos.entry);
    assert.match(s.mesh.map((line) => line.text).join(" "), /None of them can send/);
    const row = s.ballot?.rows.find((r) => r.spiderId === "hammer");
    assert.equal(row?.status, "taken");
  });

  it("does not send when disarmed, halted, or in free-fall", () => {
    const quiet = rehearse(null, "XAUUSD", hammerBars(), { only: "hammer", armed: false, tradesToday: 0 });
    assert.equal(quiet.positions.length, 0);
    assert.match(quiet.tape[0]?.text ?? "", /disarmed/i);

    const fall = rehearse(null, "XAUUSD", hammerBars(), { only: "hammer", regime: "freefall", tradesToday: 0 });
    assert.equal(fall.positions.length, 0);
    assert.match(fall.tape[0]?.text ?? "", /Free-fall/);

    const halted = rehearse(null, "XAUUSD", hammerBars(), { only: "hammer", halted: true, tradesToday: 0 });
    assert.equal(halted.positions.length, 0);
  });

  it("treats a doji as a veto and not an order", () => {
    const bars = drills.find((d) => d.id === "doji")!.bars;
    const s = rehearse(null, "XAUUSD", bars, { only: "doji", tradesToday: 0 });
    assert.equal(s.positions.length, 0);
    assert.equal(s.ballot?.rows[0]?.status, "veto");
  });

  it("learns from the close and eventually loses the right to be taken", () => {
    let s = rehearse(null, "XAUUSD", hammerBars(), { only: "hammer", tradesToday: 0 });
    const won = markToBar(s, "XAUUSD", targetHit(s.positions[0]));
    const hammer = won.spiders.find((sp) => sp.id === "hammer")!;
    assert.equal(hammer.wins, 1);
    assert.equal(hammer.losses, 0);
    assert.ok(Math.abs(hammer.weight - 1.055) < 1e-9, String(hammer.weight));
    assert.equal(won.journal[0]?.reason, "tp");
    assert.ok(won.spiders.filter((sp) => sp.id !== "hammer").every((sp) => sp.weight === 1 && sp.wins === 0));

    s = rehearse(null, "XAUUSD", hammerBars(), { only: "hammer", tradesToday: 0 });
    const before = s.account.cash;
    const flat = markToBar(s, "XAUUSD", stopOut(s.positions[0]));
    const scratched = flat.spiders.find((sp) => sp.id === "hammer")!;
    assert.equal(flat.positions.length, 0);
    assert.equal(flat.journal[0]?.pnl, 0);
    assert.equal(scratched.losses, 0);
    assert.equal(flat.account.cash, before);
  });

  it("prices from the pattern start, so the same shape at any chart level keeps the same offsets", () => {
    const low = rehearse(null, "XAUUSD", hammerBars(), { only: "hammer", tradesToday: 0 });
    const shift = 4362;
    const lifted = hammerBars().map((b) => ({ t: b.t, o: b.o + shift, h: b.h + shift, l: b.l + shift, c: b.c + shift }));
    const high = rehearse(null, "XAUUSD", lifted, { only: "hammer", tradesToday: 0 });
    const a = low.positions[0];
    const b = high.positions[0];
    assert.ok(a && b);
    const off = (p: Position) => [p.entry - p.origin, p.sl - p.origin, p.tp - p.origin];
    const oa = off(a);
    const ob = off(b);
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(oa[i] - ob[i]) < 1e-6, `${oa} vs ${ob}`);
    const last = hammerBars().at(-1)!;
    assert.equal(a.origin, last.o);
    assert.equal(a.sl, a.entry);
    assert.ok(a.tp > a.entry);
    assert.ok(Math.abs(Math.abs(a.tp - a.entry) * a.units - LAW.poundTarget) < 0.05);
    assert.match(a.note, /Pattern starts/);
    assert.match(low.tape[0]?.text ?? "", /Pattern starts/);
  });

  it("keeps the whole swarm on one book and still sends at most one order", () => {
    const s = rehearse(null, "XAUUSD", hammerBars(), { tradesToday: 0 });
    const voiced = s.spiders.filter((sp) => sp.signals > 0);
    assert.ok(voiced.length >= 2, voiced.map((sp) => sp.id).join(","));
    assert.ok(s.positions.length <= 1);
    if (s.positions.length === 1) {
      assert.ok(voiced.some((sp) => sp.id === s.positions[0].spiderId));
    }
    const live = getInitial();
    assert.equal(live.spiders.length, 100);
    const signals = live.spiders.reduce((n, sp) => n + sp.signals, 0);
    assert.ok(signals > 20, `warmup signals ${signals}`);
    const next = step(live);
    assert.equal(next.spiders.length, 100);
    assert.ok(next.positions.length <= 30);
  });

  it("banks pounds only while London is open", () => {
    assert.equal(inLondon(Date.UTC(2026, 11, 21, 9, 0, 0)), true);
    assert.equal(inLondon(Date.UTC(2026, 11, 21, 16, 30, 0)), false);
    assert.equal(inLondon(Date.UTC(2026, 11, 19, 10, 0, 0)), false);
    assert.equal(inLondon(120), null);
  });
});
