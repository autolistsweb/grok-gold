import type { Bar, Dir, Family } from "./engine.ts";

/** A spider's read. It is not an order. The controller is the only sender. */
export interface SpiderVote {
  kind: "entry" | "veto";
  dir: Dir;
  confidence: number;
  sl: number;
  tp: number;
  /** Close of the candle that completes the pattern. */
  entry: number;
  /** Open of the first candle of this pattern. The pattern, not the chart, is the reference. */
  origin: number;
  note: string;
}

export interface Detector {
  id: string;
  name: string;
  family: Family;
  rule: string;
  run: (bars: Bar[], atr: number) => SpiderVote | null;
}

export interface SpiderRead extends SpiderVote {
  id: string;
  name: string;
  family: Family;
  rule: string;
  dir: -1 | 0 | 1;
}

function parts(b: Bar) {
  const range = Math.max(1e-9, b.h - b.l);
  const body = Math.abs(b.c - b.o);
  const upper = b.h - Math.max(b.o, b.c);
  const lower = Math.min(b.o, b.c) - b.l;
  return { range, body, upper, lower, bull: b.c >= b.o, bodyPct: body / range };
}

export function atrOf(bars: Bar[], n = 14): number {
  const w = bars.slice(-(n + 1));
  if (w.length < 3) return Math.max(1e-6, (bars[bars.length - 1]?.c ?? 1) * 0.001);
  let s = 0;
  for (let i = 1; i < w.length; i++) {
    const hi = w[i].h;
    const lo = w[i].l;
    const pc = w[i - 1].c;
    s += Math.max(hi - lo, Math.abs(hi - pc), Math.abs(lo - pc));
  }
  return Math.max(1e-8, s / (w.length - 1));
}

function lowest(bars: Bar[], n: number): number {
  let v = Infinity;
  const w = bars.slice(-n);
  for (const b of w) if (b.l < v) v = b.l;
  return v;
}

function highest(bars: Bar[], n: number): number {
  let v = -Infinity;
  const w = bars.slice(-n);
  for (const b of w) if (b.h > v) v = b.h;
  return v;
}

function vote(dir: Dir, confidence: number, pattern: Bar[], note: string, rr = 1.7): SpiderVote {
  const formed = pattern.length ? pattern : [];
  const origin = formed[0].o;
  const entry = formed[formed.length - 1].c;
  let hi = -Infinity;
  let lo = Infinity;
  for (const b of formed) {
    if (b.h > hi) hi = b.h;
    if (b.l < lo) lo = b.l;
  }
  const height = Math.max(1e-8, hi - lo);
  const pad = height * 0.08;
  let sl = dir === 1 ? lo - pad : hi + pad;
  if (dir === 1 && !(sl < entry)) sl = entry - height * 0.5;
  if (dir === -1 && !(sl > entry)) sl = entry + height * 0.5;
  const dist = Math.abs(entry - sl);
  const opposite = dir === 1 ? hi : lo;
  const room = dir === 1 ? opposite - entry : entry - opposite;
  // A wide pattern already contains its target (the other side of the same shape).
  // A single candle does not, so the target is the pattern's own height projected from the entry.
  const tp = room >= dist * 1.45 ? opposite : dir === 1 ? entry + dist * rr : entry - dist * rr;
  const digits = Math.abs(entry) >= 100 ? 2 : Math.abs(entry) >= 1 ? 3 : 5;
  const px = (n: number) => n.toFixed(digits);
  return {
    kind: "entry",
    dir,
    confidence,
    sl,
    tp,
    entry,
    origin,
    note: `${note}. Pattern starts ${px(origin)}. Entry ${px(entry)}. Stop ${px(sl)}. Target ${px(tp)}.`,
  };
}

function veto(confidence: number, b: Bar, note: string): SpiderVote {
  return { kind: "veto", dir: 1, confidence, sl: b.l, tp: b.h, entry: b.c, origin: b.o, note };
}

function bull(b: Bar): boolean {
  return b.c > b.o;
}

function bear(b: Bar): boolean {
  return b.c < b.o;
}

function atLow(bars: Bar[], n = 6): boolean {
  const b = bars[bars.length - 1];
  return b.l <= lowest(bars.slice(0, -1), n);
}

function atHigh(bars: Bar[], n = 6): boolean {
  const b = bars[bars.length - 1];
  return b.h >= highest(bars.slice(0, -1), n);
}

function ema(bars: Bar[], n: number): number[] {
  const k = 2 / (n + 1);
  const out: number[] = [];
  let prev = bars[0]?.c ?? 0;
  for (const b of bars) {
    prev = b.c * k + prev * (1 - k);
    out.push(prev);
  }
  return out;
}

function sma(bars: Bar[], n: number, end = bars.length): number | null {
  if (end < n) return null;
  let s = 0;
  for (let i = end - n; i < end; i++) s += bars[i].c;
  return s / n;
}

function rsiSeries(bars: Bar[], n = 14): number[] {
  const out = bars.map(() => 50);
  if (bars.length <= n) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = bars[i].c - bars[i - 1].c;
    if (d >= 0) gain += d;
    else loss -= d;
  }
  let avgG = gain / n;
  let avgL = loss / n;
  const at = (g: number, l: number) => (l <= 1e-12 ? 100 : 100 - 100 / (1 + g / l));
  out[n] = at(avgG, avgL);
  for (let i = n + 1; i < bars.length; i++) {
    const d = bars[i].c - bars[i - 1].c;
    avgG = (avgG * (n - 1) + (d > 0 ? d : 0)) / n;
    avgL = (avgL * (n - 1) + (d < 0 ? -d : 0)) / n;
    out[i] = at(avgG, avgL);
  }
  return out;
}

function rsi(bars: Bar[], n = 14): number {
  const s = rsiSeries(bars, n);
  return s[s.length - 1] ?? 50;
}

function swingIdx(bars: Bar[], kind: "h" | "l"): number[] {
  const out: number[] = [];
  for (let i = 2; i < bars.length - 2; i++) {
    const b = bars[i];
    if (kind === "h" && b.h > bars[i - 1].h && b.h > bars[i - 2].h && b.h >= bars[i + 1].h && b.h >= bars[i + 2].h) out.push(i);
    if (kind === "l" && b.l < bars[i - 1].l && b.l < bars[i - 2].l && b.l <= bars[i + 1].l && b.l <= bars[i + 2].l) out.push(i);
  }
  return out;
}

export const DETECTORS: Detector[] = [
  {
    id: "hammer",
    name: "Hammer",
    family: "candle",
    rule: "Lower wick at least twice the body, tiny upper wick, at a local low",
    run: (bars, atr) => {
      if (bars.length < 8) return null;
      const b = bars[bars.length - 1];
      const p = parts(b);
      if (!(p.lower >= p.body * 2 && p.upper <= p.range * 0.2 && p.bodyPct <= 0.38)) return null;
      if (!atLow(bars, 6)) return null;
      return vote(1, 72, bars.slice(-1), "Hammer at a local low");
    },
  },
  {
    id: "inv_hammer",
    name: "Inverted hammer",
    family: "candle",
    rule: "Long upper wick after a down bar, low still holds the local low",
    run: (bars, atr) => {
      if (bars.length < 8) return null;
      const b = bars[bars.length - 1];
      const prev = bars[bars.length - 2];
      const p = parts(b);
      if (!(p.upper >= p.body * 2 && p.lower <= p.range * 0.2 && p.bodyPct <= 0.38)) return null;
      if (!bear(prev) || !atLow(bars, 6)) return null;
      return vote(1, 66, bars.slice(-2), "Inverted hammer after a down bar", 1.6);
    },
  },
  {
    id: "shooting_star",
    name: "Shooting star",
    family: "candle",
    rule: "Long upper wick, small body and lower wick, at a local high",
    run: (bars, atr) => {
      if (bars.length < 8) return null;
      const b = bars[bars.length - 1];
      const p = parts(b);
      if (!(p.upper >= p.body * 2 && p.lower <= p.range * 0.2 && p.bodyPct <= 0.38)) return null;
      if (!atHigh(bars, 6)) return null;
      return vote(-1, 72, bars.slice(-1), "Shooting star at a local high");
    },
  },
  {
    id: "hanging_man",
    name: "Hanging man",
    family: "candle",
    rule: "Long lower wick after an up bar, printing at a local high",
    run: (bars, atr) => {
      if (bars.length < 8) return null;
      const b = bars[bars.length - 1];
      const prev = bars[bars.length - 2];
      const p = parts(b);
      if (!(p.lower >= p.body * 2 && p.upper <= p.range * 0.22 && p.bodyPct <= 0.4)) return null;
      if (!bull(prev) || !atHigh(bars, 6)) return null;
      return vote(-1, 66, bars.slice(-2), "Hanging man after a push up", 1.55);
    },
  },
  {
    id: "bull_engulf",
    name: "Bullish engulfing",
    family: "candle",
    rule: "Bull body opens at or below the prior bear close and closes at or above that open",
    run: (bars, atr) => {
      if (bars.length < 6) return null;
      const a = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      if (!(bear(a) && bull(b) && b.o <= a.c && b.c >= a.o)) return null;
      if (Math.abs(b.c - b.o) < Math.abs(a.c - a.o) * 1.05) return null;
      return vote(1, 76, bars.slice(-2), "Bull body wraps the prior bear body");
    },
  },
  {
    id: "bear_engulf",
    name: "Bearish engulfing",
    family: "candle",
    rule: "Bear body opens at or above the prior bull close and closes at or below that open",
    run: (bars, atr) => {
      if (bars.length < 6) return null;
      const a = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      if (!(bull(a) && bear(b) && b.o >= a.c && b.c <= a.o)) return null;
      if (Math.abs(b.c - b.o) < Math.abs(a.c - a.o) * 1.05) return null;
      return vote(-1, 76, bars.slice(-2), "Bear body wraps the prior bull body");
    },
  },
  {
    id: "morning_star",
    name: "Morning star",
    family: "candle",
    rule: "Long bear, small middle bar, bull close back through the first bar's midpoint",
    run: (bars, atr) => {
      if (bars.length < 8) return null;
      const a = bars[bars.length - 3];
      const m = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      const pa = parts(a);
      const pm = parts(m);
      if (!(bear(a) && pa.bodyPct > 0.45 && pm.bodyPct < 0.35 && bull(b))) return null;
      if (b.c < (a.o + a.c) / 2) return null;
      return vote(1, 78, bars.slice(-3), "Morning star off a low", 1.8);
    },
  },
  {
    id: "evening_star",
    name: "Evening star",
    family: "candle",
    rule: "Long bull, small middle bar, bear close back through the first bar's midpoint",
    run: (bars, atr) => {
      if (bars.length < 8) return null;
      const a = bars[bars.length - 3];
      const m = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      const pa = parts(a);
      const pm = parts(m);
      if (!(bull(a) && pa.bodyPct > 0.45 && pm.bodyPct < 0.35 && bear(b))) return null;
      if (b.c > (a.o + a.c) / 2) return null;
      return vote(-1, 78, bars.slice(-3), "Evening star off a high", 1.8);
    },
  },
  {
    id: "three_soldiers",
    name: "Three white soldiers",
    family: "candle",
    rule: "Three bull bars, each opening inside the prior body and closing higher",
    run: (bars, atr) => {
      if (bars.length < 8) return null;
      const w = bars.slice(-3);
      for (let i = 0; i < 3; i++) {
        const p = parts(w[i]);
        if (!(bull(w[i]) && p.bodyPct > 0.55)) return null;
        if (i > 0 && !(w[i].c > w[i - 1].c && w[i].o <= w[i - 1].c && w[i].o >= w[i - 1].o)) return null;
      }
      return vote(1, 74, bars.slice(-3), "Three white soldiers", 1.6);
    },
  },
  {
    id: "three_crows",
    name: "Three black crows",
    family: "candle",
    rule: "Three bear bars, each opening inside the prior body and closing lower",
    run: (bars, atr) => {
      if (bars.length < 8) return null;
      const w = bars.slice(-3);
      for (let i = 0; i < 3; i++) {
        const p = parts(w[i]);
        if (!(bear(w[i]) && p.bodyPct > 0.55)) return null;
        if (i > 0 && !(w[i].c < w[i - 1].c && w[i].o >= w[i - 1].c && w[i].o <= w[i - 1].o)) return null;
      }
      return vote(-1, 74, bars.slice(-3), "Three black crows", 1.6);
    },
  },
  {
    id: "piercing",
    name: "Piercing line",
    family: "candle",
    rule: "Bull bar opens below the prior bear close and finishes above its midpoint, not above its open",
    run: (bars, atr) => {
      if (bars.length < 6) return null;
      const a = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      const mid = (a.o + a.c) / 2;
      if (!(bear(a) && bull(b) && b.o < a.c && b.c > mid && b.c < a.o)) return null;
      return vote(1, 68, bars.slice(-2), "Piercing line through the prior midpoint");
    },
  },
  {
    id: "dark_cloud",
    name: "Dark cloud",
    family: "candle",
    rule: "Bear bar opens above the prior bull close and finishes below its midpoint, not below its open",
    run: (bars, atr) => {
      if (bars.length < 6) return null;
      const a = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      const mid = (a.o + a.c) / 2;
      if (!(bull(a) && bear(b) && b.o > a.c && b.c < mid && b.c > a.o)) return null;
      return vote(-1, 68, bars.slice(-2), "Dark cloud through the prior midpoint");
    },
  },
  {
    id: "bull_maru",
    name: "Bullish marubozu",
    family: "candle",
    rule: "Bull bar with almost no wick and a body larger than average range",
    run: (bars, atr) => {
      if (bars.length < 6) return null;
      const b = bars[bars.length - 1];
      const p = parts(b);
      if (!(bull(b) && p.bodyPct > 0.82 && p.body > atr * 0.8)) return null;
      return vote(1, 66, bars.slice(-1), "Bullish marubozu", 1.5);
    },
  },
  {
    id: "bear_maru",
    name: "Bearish marubozu",
    family: "candle",
    rule: "Bear bar with almost no wick and a body larger than average range",
    run: (bars, atr) => {
      if (bars.length < 6) return null;
      const b = bars[bars.length - 1];
      const p = parts(b);
      if (!(bear(b) && p.bodyPct > 0.82 && p.body > atr * 0.8)) return null;
      return vote(-1, 66, bars.slice(-1), "Bearish marubozu", 1.5);
    },
  },
  {
    id: "tweezer_bottom",
    name: "Tweezer bottom",
    family: "candle",
    rule: "Two bars share a low, the first bearish and the second bullish",
    run: (bars, atr) => {
      if (bars.length < 6) return null;
      const a = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      if (Math.abs(a.l - b.l) > atr * 0.15) return null;
      if (!(bear(a) && bull(b))) return null;
      return vote(1, 67, bars.slice(-2), "Tweezer bottom");
    },
  },
  {
    id: "tweezer_top",
    name: "Tweezer top",
    family: "candle",
    rule: "Two bars share a high, the first bullish and the second bearish",
    run: (bars, atr) => {
      if (bars.length < 6) return null;
      const a = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      if (Math.abs(a.h - b.h) > atr * 0.15) return null;
      if (!(bull(a) && bear(b))) return null;
      return vote(-1, 67, bars.slice(-2), "Tweezer top");
    },
  },
  {
    id: "dragonfly",
    name: "Dragonfly doji",
    family: "candle",
    rule: "Open and close at the high, long lower wick, at a local low",
    run: (bars, atr) => {
      if (bars.length < 8) return null;
      const fly = (bar: Bar) => {
        const p = parts(bar);
        return p.bodyPct < 0.08 && p.lower >= p.range * 0.75 && p.upper <= p.range * 0.08;
      };
      const b = bars[bars.length - 1];
      const prev = bars[bars.length - 2];
      if (fly(prev) && bull(b) && b.c > Math.max(prev.o, prev.c) && prev.l <= lowest(bars.slice(0, -2), 6)) {
        return vote(1, 74, bars.slice(-2), "Dragonfly confirmed. Entry is this close, stop under the tail");
      }
      if (!fly(b) || !atLow(bars, 6)) return null;
      return vote(1, 70, bars.slice(-1), "Dragonfly doji at a local low");
    },
  },
  {
    id: "gravestone",
    name: "Gravestone doji",
    family: "candle",
    rule: "Open and close at the low, long upper wick, at a local high",
    run: (bars, atr) => {
      if (bars.length < 8) return null;
      const b = bars[bars.length - 1];
      const p = parts(b);
      if (!(p.bodyPct < 0.08 && p.upper >= p.range * 0.75 && p.lower <= p.range * 0.08)) return null;
      if (!atHigh(bars, 6)) return null;
      return vote(-1, 70, bars.slice(-1), "Gravestone doji at a local high");
    },
  },
  {
    id: "doji",
    name: "Doji",
    family: "candle",
    rule: "Tiny body with wicks on both sides. Indecision, so the controller will not open",
    run: (bars, atr) => {
      if (bars.length < 6) return null;
      const b = bars[bars.length - 1];
      const p = parts(b);
      if (!(p.bodyPct < 0.12 && p.range > atr * 0.55 && p.upper > p.range * 0.2 && p.lower > p.range * 0.2)) return null;
      return veto(74, b, "Doji. Both wicks, no decision. No order.");
    },
  },
  {
    id: "bull_harami",
    name: "Bullish harami",
    family: "candle",
    rule: "Small bull body sits entirely inside the prior long bear body",
    run: (bars, atr) => {
      if (bars.length < 6) return null;
      const a = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      const pa = parts(a);
      const pb = parts(b);
      if (!(bear(a) && bull(b) && pa.bodyPct > 0.55 && pb.body < pa.body * 0.6)) return null;
      if (!(b.o >= a.c && b.c <= a.o)) return null;
      return vote(1, 66, bars.slice(-2), "Bullish harami inside a bear body");
    },
  },
  {
    id: "bear_harami",
    name: "Bearish harami",
    family: "candle",
    rule: "Small bear body sits entirely inside the prior long bull body",
    run: (bars, atr) => {
      if (bars.length < 6) return null;
      const a = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      const pa = parts(a);
      const pb = parts(b);
      if (!(bull(a) && bear(b) && pa.bodyPct > 0.55 && pb.body < pa.body * 0.6)) return null;
      if (!(b.o <= a.c && b.c >= a.o)) return null;
      return vote(-1, 66, bars.slice(-2), "Bearish harami inside a bull body");
    },
  },
  {
    id: "morning_doji",
    name: "Morning doji star",
    family: "candle",
    rule: "Long bear, doji in the middle, bull close through the first midpoint",
    run: (bars, atr) => {
      if (bars.length < 8) return null;
      const a = bars[bars.length - 3];
      const m = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      const pa = parts(a);
      const pm = parts(m);
      if (!(bear(a) && pa.bodyPct > 0.5 && pm.bodyPct < 0.12 && bull(b))) return null;
      if (b.c < (a.o + a.c) / 2) return null;
      return vote(1, 77, bars.slice(-3), "Morning doji star", 1.8);
    },
  },
  {
    id: "evening_doji",
    name: "Evening doji star",
    family: "candle",
    rule: "Long bull, doji in the middle, bear close through the first midpoint",
    run: (bars, atr) => {
      if (bars.length < 8) return null;
      const a = bars[bars.length - 3];
      const m = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      const pa = parts(a);
      const pm = parts(m);
      if (!(bull(a) && pa.bodyPct > 0.5 && pm.bodyPct < 0.12 && bear(b))) return null;
      if (b.c > (a.o + a.c) / 2) return null;
      return vote(-1, 77, bars.slice(-3), "Evening doji star", 1.8);
    },
  },
  {
    id: "three_inside_up",
    name: "Three inside up",
    family: "candle",
    rule: "Bear bar, bull harami, then a bull close above the first bar's open",
    run: (bars, atr) => {
      if (bars.length < 8) return null;
      const a = bars[bars.length - 3];
      const m = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      if (!(bear(a) && bull(m) && bull(b))) return null;
      if (!(m.o >= a.c && m.c <= a.o && parts(m).body < parts(a).body)) return null;
      if (!(b.c > a.o)) return null;
      return vote(1, 75, bars.slice(-3), "Three inside up");
    },
  },
  {
    id: "three_inside_down",
    name: "Three inside down",
    family: "candle",
    rule: "Bull bar, bear harami, then a bear close below the first bar's open",
    run: (bars, atr) => {
      if (bars.length < 8) return null;
      const a = bars[bars.length - 3];
      const m = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      if (!(bull(a) && bear(m) && bear(b))) return null;
      if (!(m.o <= a.c && m.c >= a.o && parts(m).body < parts(a).body)) return null;
      if (!(b.c < a.o)) return null;
      return vote(-1, 75, bars.slice(-3), "Three inside down");
    },
  },
  {
    id: "three_outside_up",
    name: "Three outside up",
    family: "candle",
    rule: "Bear bar, bull engulfing bar, then another higher bull close",
    run: (bars, atr) => {
      if (bars.length < 8) return null;
      const a = bars[bars.length - 3];
      const m = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      if (!(bear(a) && bull(m) && bull(b))) return null;
      if (!(m.o <= a.c && m.c >= a.o && Math.abs(m.c - m.o) > Math.abs(a.c - a.o))) return null;
      if (!(b.c > m.c)) return null;
      return vote(1, 76, bars.slice(-3), "Three outside up");
    },
  },
  {
    id: "three_outside_down",
    name: "Three outside down",
    family: "candle",
    rule: "Bull bar, bear engulfing bar, then another lower bear close",
    run: (bars, atr) => {
      if (bars.length < 8) return null;
      const a = bars[bars.length - 3];
      const m = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      if (!(bull(a) && bear(m) && bear(b))) return null;
      if (!(m.o >= a.c && m.c <= a.o && Math.abs(m.c - m.o) > Math.abs(a.c - a.o))) return null;
      if (!(b.c < m.c)) return null;
      return vote(-1, 76, bars.slice(-3), "Three outside down");
    },
  },
  {
    id: "bull_belt",
    name: "Bullish belt hold",
    family: "candle",
    rule: "Long bull bar that opens on its low, at a local low",
    run: (bars, atr) => {
      if (bars.length < 8) return null;
      const b = bars[bars.length - 1];
      const p = parts(b);
      if (!(bull(b) && p.bodyPct > 0.7 && p.lower <= p.range * 0.05 && p.body > atr * 0.7)) return null;
      if (!atLow(bars, 6)) return null;
      return vote(1, 67, bars.slice(-1), "Bullish belt hold");
    },
  },
  {
    id: "bear_belt",
    name: "Bearish belt hold",
    family: "candle",
    rule: "Long bear bar that opens on its high, at a local high",
    run: (bars, atr) => {
      if (bars.length < 8) return null;
      const b = bars[bars.length - 1];
      const p = parts(b);
      if (!(bear(b) && p.bodyPct > 0.7 && p.upper <= p.range * 0.05 && p.body > atr * 0.7)) return null;
      if (!atHigh(bars, 6)) return null;
      return vote(-1, 67, bars.slice(-1), "Bearish belt hold");
    },
  },
  {
    id: "rising_three",
    name: "Rising three methods",
    family: "candle",
    rule: "Long bull, three small bars inside its range, then a bull close above the first close",
    run: (bars, atr) => {
      if (bars.length < 10) return null;
      const w = bars.slice(-5);
      const a = w[0];
      const pa = parts(a);
      if (!(bull(a) && pa.bodyPct > 0.55)) return null;
      for (let i = 1; i <= 3; i++) {
        if (w[i].h > a.h || w[i].l < a.l) return null;
        if (parts(w[i]).body > pa.body * 0.6) return null;
      }
      if (!(bull(w[4]) && w[4].c > a.c)) return null;
      return vote(1, 73, bars.slice(-5), "Rising three methods", 1.6);
    },
  },
  {
    id: "falling_three",
    name: "Falling three methods",
    family: "candle",
    rule: "Long bear, three small bars inside its range, then a bear close below the first close",
    run: (bars, atr) => {
      if (bars.length < 10) return null;
      const w = bars.slice(-5);
      const a = w[0];
      const pa = parts(a);
      if (!(bear(a) && pa.bodyPct > 0.55)) return null;
      for (let i = 1; i <= 3; i++) {
        if (w[i].h > a.h || w[i].l < a.l) return null;
        if (parts(w[i]).body > pa.body * 0.6) return null;
      }
      if (!(bear(w[4]) && w[4].c < a.c)) return null;
      return vote(-1, 73, bars.slice(-5), "Falling three methods", 1.6);
    },
  },
  {
    id: "bull_kicking",
    name: "Bullish kicking",
    family: "candle",
    rule: "Bear marubozu, then a bull marubozu that gaps above it",
    run: (bars, atr) => {
      if (bars.length < 6) return null;
      const a = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      const pa = parts(a);
      const pb = parts(b);
      if (!(bear(a) && bull(b) && pa.bodyPct > 0.7 && pb.bodyPct > 0.7)) return null;
      if (!(b.o > a.h)) return null;
      return vote(1, 74, bars.slice(-2), "Bullish kicking gap");
    },
  },
  {
    id: "bear_kicking",
    name: "Bearish kicking",
    family: "candle",
    rule: "Bull marubozu, then a bear marubozu that gaps below it",
    run: (bars, atr) => {
      if (bars.length < 6) return null;
      const a = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      const pa = parts(a);
      const pb = parts(b);
      if (!(bull(a) && bear(b) && pa.bodyPct > 0.7 && pb.bodyPct > 0.7)) return null;
      if (!(b.o < a.l)) return null;
      return vote(-1, 74, bars.slice(-2), "Bearish kicking gap");
    },
  },
  {
    id: "bull_counter",
    name: "Bullish counterattack",
    family: "candle",
    rule: "Bull bar opens below the prior bear close and finishes back at that close",
    run: (bars, atr) => {
      if (bars.length < 6) return null;
      const a = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      if (!(bear(a) && bull(b) && b.o < a.c)) return null;
      if (Math.abs(b.c - a.c) > Math.max(atr * 0.12, 1e-6)) return null;
      return vote(1, 66, bars.slice(-2), "Bullish counterattack");
    },
  },
  {
    id: "bear_counter",
    name: "Bearish counterattack",
    family: "candle",
    rule: "Bear bar opens above the prior bull close and finishes back at that close",
    run: (bars, atr) => {
      if (bars.length < 6) return null;
      const a = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      if (!(bull(a) && bear(b) && b.o > a.c)) return null;
      if (Math.abs(b.c - a.c) > Math.max(atr * 0.12, 1e-6)) return null;
      return vote(-1, 66, bars.slice(-2), "Bearish counterattack");
    },
  },
  {
    id: "matching_low",
    name: "Matching low",
    family: "candle",
    rule: "Two bear bars share the same low and the second does not break it",
    run: (bars, atr) => {
      if (bars.length < 6) return null;
      const a = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      if (!(bear(a) && bear(b))) return null;
      if (Math.abs(a.l - b.l) > atr * 0.1) return null;
      if (b.c < a.c) return null;
      return vote(1, 66, bars.slice(-2), "Matching low");
    },
  },
  {
    id: "matching_high",
    name: "Matching high",
    family: "candle",
    rule: "Two bull bars share the same high and the second does not break it",
    run: (bars, atr) => {
      if (bars.length < 6) return null;
      const a = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      if (!(bull(a) && bull(b))) return null;
      if (Math.abs(a.h - b.h) > atr * 0.1) return null;
      if (b.c > a.c) return null;
      return vote(-1, 66, bars.slice(-2), "Matching high");
    },
  },
  {
    id: "bull_sep",
    name: "Bullish separating lines",
    family: "candle",
    rule: "Bear bar, then a bull bar that opens at the same price and closes up",
    run: (bars, atr) => {
      if (bars.length < 6) return null;
      const a = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      if (!(bear(a) && bull(b))) return null;
      if (Math.abs(b.o - a.o) > atr * 0.1) return null;
      if (!(b.c > a.o)) return null;
      return vote(1, 66, bars.slice(-2), "Bullish separating lines");
    },
  },
  {
    id: "bear_sep",
    name: "Bearish separating lines",
    family: "candle",
    rule: "Bull bar, then a bear bar that opens at the same price and closes down",
    run: (bars, atr) => {
      if (bars.length < 6) return null;
      const a = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      if (!(bull(a) && bear(b))) return null;
      if (Math.abs(b.o - a.o) > atr * 0.1) return null;
      if (!(b.c < a.o)) return null;
      return vote(-1, 66, bars.slice(-2), "Bearish separating lines");
    },
  },
  {
    id: "on_neck",
    name: "On-neck",
    family: "candle",
    rule: "After a long bear bar, a small bull bar closes at that bar's low",
    run: (bars, atr) => {
      if (bars.length < 6) return null;
      const a = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      if (!(bear(a) && parts(a).bodyPct > 0.55 && bull(b))) return null;
      if (!(b.o < a.l && Math.abs(b.c - a.l) <= atr * 0.15 && b.c <= a.c)) return null;
      return vote(-1, 66, bars.slice(-2), "On-neck continuation");
    },
  },
  {
    id: "in_neck",
    name: "In-neck",
    family: "candle",
    rule: "After a long bear bar, a bull bar closes just inside that body, below the quarter mark",
    run: (bars, atr) => {
      if (bars.length < 6) return null;
      const a = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      const body = a.o - a.c;
      if (!(bear(a) && parts(a).bodyPct > 0.55 && bull(b) && body > 0)) return null;
      if (!(b.c > a.c && b.c < a.c + body * 0.25)) return null;
      return vote(-1, 66, bars.slice(-2), "In-neck continuation");
    },
  },
  {
    id: "thrusting",
    name: "Thrusting",
    family: "candle",
    rule: "After a long bear bar, a bull bar closes inside the body but below the midpoint",
    run: (bars, atr) => {
      if (bars.length < 6) return null;
      const a = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      const body = a.o - a.c;
      const mid = (a.o + a.c) / 2;
      if (!(bear(a) && parts(a).bodyPct > 0.55 && bull(b) && body > 0)) return null;
      if (!(b.c >= a.c + body * 0.25 && b.c < mid)) return null;
      return vote(-1, 66, bars.slice(-2), "Thrusting line");
    },
  },
  {
    id: "homing_pigeon",
    name: "Homing pigeon",
    family: "candle",
    rule: "Two bear bars, the second body tucked inside the first",
    run: (bars, atr) => {
      if (bars.length < 6) return null;
      const a = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      if (!(bear(a) && bear(b) && parts(a).bodyPct > 0.45)) return null;
      if (!(b.o <= a.o && b.c >= a.c && parts(b).body < parts(a).body)) return null;
      return vote(1, 66, bars.slice(-2), "Homing pigeon");
    },
  },
  {
    id: "stick_sandwich",
    name: "Stick sandwich",
    family: "candle",
    rule: "Bear, bull, bear, and the third close matches the first close",
    run: (bars, atr) => {
      if (bars.length < 8) return null;
      const a = bars[bars.length - 3];
      const m = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      if (!(bear(a) && bull(m) && bear(b))) return null;
      if (Math.abs(b.c - a.c) > atr * 0.12) return null;
      return vote(1, 67, bars.slice(-3), "Stick sandwich");
    },
  },
  {
    id: "advance_block",
    name: "Advance block",
    family: "candle",
    rule: "Three bull bars with shrinking bodies and a long upper wick on the last. Stand down",
    run: (bars, atr) => {
      if (bars.length < 8) return null;
      const w = bars.slice(-3);
      if (!w.every((b) => bull(b))) return null;
      const bodies = w.map((b) => parts(b).body);
      if (!(bodies[1] < bodies[0] * 0.85 && bodies[2] < bodies[1] * 0.85)) return null;
      const last = parts(w[2]);
      if (!(last.upper > last.body && last.range > atr * 0.45)) return null;
      return veto(70, w[2], "Advance block. The push is stalling.");
    },
  },
  {
    id: "high_wave",
    name: "High wave",
    family: "candle",
    rule: "Both wicks are long and the body is small, but not a pure doji. Stand down",
    run: (bars, atr) => {
      if (bars.length < 6) return null;
      const b = bars[bars.length - 1];
      const p = parts(b);
      if (!(p.bodyPct >= 0.12 && p.bodyPct < 0.25 && p.upper > p.range * 0.33 && p.lower > p.range * 0.33 && p.range > atr * 0.7)) return null;
      return veto(68, b, "High wave. Too much disagreement to open.");
    },
  },
  {
    id: "upside_tasuki",
    name: "Upside tasuki gap",
    family: "candle",
    rule: "Two bull bars gapped apart, then a bear bar that closes into the gap but not below the first close",
    run: (bars, atr) => {
      if (bars.length < 8) return null;
      const a = bars[bars.length - 3];
      const m = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      if (!(bull(a) && bull(m) && bear(b))) return null;
      if (!(m.o > a.h)) return null;
      if (!(b.o < m.c && b.c < m.o && b.c > a.c)) return null;
      return vote(1, 68, bars.slice(-3), "Upside tasuki gap");
    },
  },
  {
    id: "downside_tasuki",
    name: "Downside tasuki gap",
    family: "candle",
    rule: "Two bear bars gapped apart, then a bull bar that closes into the gap but not above the first close",
    run: (bars, atr) => {
      if (bars.length < 8) return null;
      const a = bars[bars.length - 3];
      const m = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      if (!(bear(a) && bear(m) && bull(b))) return null;
      if (!(m.o < a.l)) return null;
      if (!(b.o > m.c && b.c > m.o && b.c < a.c)) return null;
      return vote(-1, 68, bars.slice(-3), "Downside tasuki gap");
    },
  },
  {
    id: "fvg_bull",
    name: "Bullish fair value gap",
    family: "smc",
    rule: "The latest low is above the high from two bars back, leaving a gap",
    run: (bars, atr) => {
      if (bars.length < 8) return null;
      const a = bars[bars.length - 3];
      const b = bars[bars.length - 1];
      if (!(b.l > a.h && b.l - a.h > atr * 0.15)) return null;
      return vote(1, 70, bars.slice(-3), "Bullish fair value gap", 1.65);
    },
  },
  {
    id: "fvg_bear",
    name: "Bearish fair value gap",
    family: "smc",
    rule: "The latest high is below the low from two bars back, leaving a gap",
    run: (bars, atr) => {
      if (bars.length < 8) return null;
      const a = bars[bars.length - 3];
      const b = bars[bars.length - 1];
      if (!(b.h < a.l && a.l - b.h > atr * 0.15)) return null;
      return vote(-1, 70, bars.slice(-3), "Bearish fair value gap", 1.65);
    },
  },
  {
    id: "bos_bull",
    name: "Bullish break of structure",
    family: "smc",
    rule: "Close through the highest high of the prior twelve bars",
    run: (bars, atr) => {
      if (bars.length < 16) return null;
      const prior = bars.slice(-13, -1);
      const b = bars[bars.length - 1];
      const hi = highest(prior, prior.length);
      if (!(b.c > hi && b.c - hi > atr * 0.1)) return null;
      return vote(1, 73, bars.slice(-13), "Bullish break of structure");
    },
  },
  {
    id: "bos_bear",
    name: "Bearish break of structure",
    family: "smc",
    rule: "Close through the lowest low of the prior twelve bars",
    run: (bars, atr) => {
      if (bars.length < 16) return null;
      const prior = bars.slice(-13, -1);
      const b = bars[bars.length - 1];
      const lo = lowest(prior, prior.length);
      if (!(b.c < lo && lo - b.c > atr * 0.1)) return null;
      return vote(-1, 73, bars.slice(-13), "Bearish break of structure");
    },
  },
  {
    id: "sweep_low",
    name: "Sell-side sweep",
    family: "smc",
    rule: "Wick through the prior swing lows, close back inside",
    run: (bars, atr) => {
      if (bars.length < 14) return null;
      const prior = bars.slice(-12, -1);
      const b = bars[bars.length - 1];
      const lo = lowest(prior, prior.length);
      if (!(b.l < lo - atr * 0.05 && b.c > lo)) return null;
      return vote(1, 75, bars.slice(-12), "Sell-side liquidity sweep", 1.75);
    },
  },
  {
    id: "sweep_high",
    name: "Buy-side sweep",
    family: "smc",
    rule: "Wick through the prior swing highs, close back inside",
    run: (bars, atr) => {
      if (bars.length < 14) return null;
      const prior = bars.slice(-12, -1);
      const b = bars[bars.length - 1];
      const hi = highest(prior, prior.length);
      if (!(b.h > hi + atr * 0.05 && b.c < hi)) return null;
      return vote(-1, 75, bars.slice(-12), "Buy-side liquidity sweep", 1.75);
    },
  },
  {
    id: "ob_bull",
    name: "Bullish order block",
    family: "smc",
    rule: "Retest of the last down candle before a bullish impulse, then a bull close",
    run: (bars, atr) => {
      if (bars.length < 12) return null;
      const b = bars[bars.length - 1];
      for (let i = bars.length - 6; i >= bars.length - 10 && i >= 1; i--) {
        const ob = bars[i];
        if (!bear(ob)) continue;
        if (bars[i + 1].c - ob.c < atr * 1.3) continue;
        const top = Math.max(ob.o, ob.c);
        const bot = Math.min(ob.o, ob.c);
        if (b.l <= top && b.c >= bot && bull(b)) return vote(1, 71, bars.slice(-10), "Bullish order block retest");
      }
      return null;
    },
  },
  {
    id: "ob_bear",
    name: "Bearish order block",
    family: "smc",
    rule: "Retest of the last up candle before a bearish impulse, then a bear close",
    run: (bars, atr) => {
      if (bars.length < 12) return null;
      const b = bars[bars.length - 1];
      for (let i = bars.length - 6; i >= bars.length - 10 && i >= 1; i--) {
        const ob = bars[i];
        if (!bull(ob)) continue;
        if (ob.c - bars[i + 1].c < atr * 1.3) continue;
        const top = Math.max(ob.o, ob.c);
        const bot = Math.min(ob.o, ob.c);
        if (b.h >= bot && b.c <= top && bear(b)) return vote(-1, 71, bars.slice(-10), "Bearish order block retest");
      }
      return null;
    },
  },
  {
    id: "choch_bull",
    name: "Bullish change of character",
    family: "smc",
    rule: "Lower lows, then a close through the last swing high",
    run: (bars, atr) => {
      if (bars.length < 18) return null;
      const lows = swingIdx(bars, "l");
      const highs = swingIdx(bars, "h");
      if (lows.length < 2 || highs.length < 1) return null;
      const l0 = lows[lows.length - 2];
      const l1 = lows[lows.length - 1];
      if (!(bars[l1].l < bars[l0].l)) return null;
      const after = highs.filter((i) => i > l0 && i < bars.length - 1);
      if (!after.length) return null;
      const h = bars[after[after.length - 1]].h;
      const b = bars[bars.length - 1];
      if (!(b.c > h && b.c - h > atr * 0.08 && bull(b))) return null;
      return vote(1, 74, bars.slice(-18), "Bullish change of character");
    },
  },
  {
    id: "choch_bear",
    name: "Bearish change of character",
    family: "smc",
    rule: "Higher highs, then a close through the last swing low",
    run: (bars, atr) => {
      if (bars.length < 18) return null;
      const lows = swingIdx(bars, "l");
      const highs = swingIdx(bars, "h");
      if (highs.length < 2 || lows.length < 1) return null;
      const h0 = highs[highs.length - 2];
      const h1 = highs[highs.length - 1];
      if (!(bars[h1].h > bars[h0].h)) return null;
      const after = lows.filter((i) => i > h0 && i < bars.length - 1);
      if (!after.length) return null;
      const l = bars[after[after.length - 1]].l;
      const b = bars[bars.length - 1];
      if (!(b.c < l && l - b.c > atr * 0.08 && bear(b))) return null;
      return vote(-1, 74, bars.slice(-18), "Bearish change of character");
    },
  },
  {
    id: "breaker_bull",
    name: "Bullish breaker",
    family: "smc",
    rule: "A supply candle's low was broken, then price closes back above that candle",
    run: (bars, atr) => {
      if (bars.length < 16) return null;
      const b = bars[bars.length - 1];
      for (let i = bars.length - 8; i >= Math.max(2, bars.length - 14); i--) {
        const ob = bars[i];
        if (!bear(ob)) continue;
        if (!(ob.h >= bars[i - 1].h && ob.h >= bars[i - 2].h)) continue;
        let broke = false;
        for (let k = i + 1; k < bars.length - 1; k++) if (bars[k].l < ob.l) broke = true;
        if (!broke) continue;
        if (bull(b) && b.c > ob.h) return vote(1, 70, bars.slice(-14), "Bullish breaker");
      }
      return null;
    },
  },
  {
    id: "breaker_bear",
    name: "Bearish breaker",
    family: "smc",
    rule: "A demand candle's high was broken, then price closes back below that candle",
    run: (bars, atr) => {
      if (bars.length < 16) return null;
      const b = bars[bars.length - 1];
      for (let i = bars.length - 8; i >= Math.max(2, bars.length - 14); i--) {
        const ob = bars[i];
        if (!bull(ob)) continue;
        if (!(ob.l <= bars[i - 1].l && ob.l <= bars[i - 2].l)) continue;
        let broke = false;
        for (let k = i + 1; k < bars.length - 1; k++) if (bars[k].h > ob.h) broke = true;
        if (!broke) continue;
        if (bear(b) && b.c < ob.l) return vote(-1, 70, bars.slice(-14), "Bearish breaker");
      }
      return null;
    },
  },
  {
    id: "equal_lows",
    name: "Equal lows",
    family: "smc",
    rule: "Two swing lows at the same price, then a wick through them and a close back above",
    run: (bars, atr) => {
      if (bars.length < 16) return null;
      const lows = swingIdx(bars, "l");
      if (lows.length < 2) return null;
      const a = bars[lows[lows.length - 2]].l;
      const c = bars[lows[lows.length - 1]].l;
      if (Math.abs(a - c) > atr * 0.15) return null;
      const level = Math.min(a, c);
      const b = bars[bars.length - 1];
      if (!(b.l < level - atr * 0.04 && b.c > level && bull(b))) return null;
      return vote(1, 74, bars.slice(-16), "Equal lows swept");
    },
  },
  {
    id: "equal_highs",
    name: "Equal highs",
    family: "smc",
    rule: "Two swing highs at the same price, then a wick through them and a close back below",
    run: (bars, atr) => {
      if (bars.length < 16) return null;
      const highs = swingIdx(bars, "h");
      if (highs.length < 2) return null;
      const a = bars[highs[highs.length - 2]].h;
      const c = bars[highs[highs.length - 1]].h;
      if (Math.abs(a - c) > atr * 0.15) return null;
      const level = Math.max(a, c);
      const b = bars[bars.length - 1];
      if (!(b.h > level + atr * 0.04 && b.c < level && bear(b))) return null;
      return vote(-1, 74, bars.slice(-16), "Equal highs swept");
    },
  },
  {
    id: "displacement_bull",
    name: "Bullish displacement",
    family: "smc",
    rule: "One bar ranges well beyond average and closes in its top quarter",
    run: (bars, atr) => {
      if (bars.length < 8) return null;
      const b = bars[bars.length - 1];
      const p = parts(b);
      if (!(p.range > atr * 1.7 && p.bodyPct > 0.62 && (b.c - b.l) / p.range >= 0.75 && bull(b))) return null;
      return vote(1, 72, bars.slice(-1), "Bullish displacement");
    },
  },
  {
    id: "displacement_bear",
    name: "Bearish displacement",
    family: "smc",
    rule: "One bar ranges well beyond average and closes in its bottom quarter",
    run: (bars, atr) => {
      if (bars.length < 8) return null;
      const b = bars[bars.length - 1];
      const p = parts(b);
      if (!(p.range > atr * 1.7 && p.bodyPct > 0.62 && (b.h - b.c) / p.range >= 0.75 && bear(b))) return null;
      return vote(-1, 72, bars.slice(-1), "Bearish displacement");
    },
  },
  {
    id: "premium_fade",
    name: "Premium fade",
    family: "smc",
    rule: "Bearish close in the top 12% of the last 30 bars",
    run: (bars, atr) => {
      if (bars.length < 30) return null;
      const w = bars.slice(-30);
      const hi = highest(w, w.length);
      const lo = lowest(w, w.length);
      const span = hi - lo;
      if (span < atr * 2) return null;
      const b = w[w.length - 1];
      if (!(((b.c - lo) / span) >= 0.88 && bear(b))) return null;
      return vote(-1, 66, bars.slice(-30), "Fade of premium", 1.5);
    },
  },
  {
    id: "discount_buy",
    name: "Discount buy",
    family: "smc",
    rule: "Bullish close in the bottom 12% of the last 30 bars",
    run: (bars, atr) => {
      if (bars.length < 30) return null;
      const w = bars.slice(-30);
      const hi = highest(w, w.length);
      const lo = lowest(w, w.length);
      const span = hi - lo;
      if (span < atr * 2) return null;
      const b = w[w.length - 1];
      if (!(((b.c - lo) / span) <= 0.12 && bull(b))) return null;
      return vote(1, 66, bars.slice(-30), "Buy in discount", 1.5);
    },
  },
  {
    id: "rejection_bull",
    name: "Bullish rejection",
    family: "smc",
    rule: "Lower wick is at least 60% of the bar, at the 20-bar low",
    run: (bars, atr) => {
      if (bars.length < 20) return null;
      const b = bars[bars.length - 1];
      const p = parts(b);
      if (!(p.lower >= p.range * 0.6 && p.bodyPct <= 0.3 && p.range > atr * 0.5)) return null;
      if (b.l > lowest(bars.slice(0, -1), 20)) return null;
      return vote(1, 71, bars.slice(-1), "Bullish rejection wick");
    },
  },
  {
    id: "rejection_bear",
    name: "Bearish rejection",
    family: "smc",
    rule: "Upper wick is at least 60% of the bar, at the 20-bar high",
    run: (bars, atr) => {
      if (bars.length < 20) return null;
      const b = bars[bars.length - 1];
      const p = parts(b);
      if (!(p.upper >= p.range * 0.6 && p.bodyPct <= 0.3 && p.range > atr * 0.5)) return null;
      if (b.h < highest(bars.slice(0, -1), 20)) return null;
      return vote(-1, 71, bars.slice(-1), "Bearish rejection wick");
    },
  },
  {
    id: "mitigation_bull",
    name: "Bullish mitigation",
    family: "smc",
    rule: "Price trades back to the midpoint of a bull impulse, then closes up",
    run: (bars, atr) => {
      if (bars.length < 12) return null;
      const b = bars[bars.length - 1];
      for (let i = bars.length - 4; i >= bars.length - 8 && i >= 1; i--) {
        const imp = bars[i];
        if (!(bull(imp) && parts(imp).body > atr)) continue;
        const mid = (imp.o + imp.c) / 2;
        if (b.l <= mid && b.c > imp.o && bull(b)) return vote(1, 68, bars.slice(-8), "Bullish mitigation");
      }
      return null;
    },
  },
  {
    id: "mitigation_bear",
    name: "Bearish mitigation",
    family: "smc",
    rule: "Price trades back to the midpoint of a bear impulse, then closes down",
    run: (bars, atr) => {
      if (bars.length < 12) return null;
      const b = bars[bars.length - 1];
      for (let i = bars.length - 4; i >= bars.length - 8 && i >= 1; i--) {
        const imp = bars[i];
        if (!(bear(imp) && parts(imp).body > atr)) continue;
        const mid = (imp.o + imp.c) / 2;
        if (b.h >= mid && b.c < imp.o && bear(b)) return vote(-1, 68, bars.slice(-8), "Bearish mitigation");
      }
      return null;
    },
  },
  {
    id: "trend_bull",
    name: "Higher-high trend",
    family: "structure",
    rule: "Last two swing highs and swing lows are both rising, and the bar closes up",
    run: (bars, atr) => {
      if (bars.length < 18) return null;
      const highs = swingIdx(bars, "h");
      const lows = swingIdx(bars, "l");
      if (highs.length < 2 || lows.length < 2) return null;
      const h1 = bars[highs[highs.length - 1]].h;
      const h0 = bars[highs[highs.length - 2]].h;
      const l1 = bars[lows[lows.length - 1]].l;
      const l0 = bars[lows[lows.length - 2]].l;
      const b = bars[bars.length - 1];
      if (!(h1 > h0 && l1 > l0 && bull(b) && b.c > l1)) return null;
      return vote(1, 69, bars.slice(-18), "Rising swing structure", 1.8);
    },
  },
  {
    id: "trend_bear",
    name: "Lower-low trend",
    family: "structure",
    rule: "Last two swing highs and swing lows are both falling, and the bar closes down",
    run: (bars, atr) => {
      if (bars.length < 18) return null;
      const highs = swingIdx(bars, "h");
      const lows = swingIdx(bars, "l");
      if (highs.length < 2 || lows.length < 2) return null;
      const h1 = bars[highs[highs.length - 1]].h;
      const h0 = bars[highs[highs.length - 2]].h;
      const l1 = bars[lows[lows.length - 1]].l;
      const l0 = bars[lows[lows.length - 2]].l;
      const b = bars[bars.length - 1];
      if (!(h1 < h0 && l1 < l0 && bear(b) && b.c < h1)) return null;
      return vote(-1, 69, bars.slice(-18), "Falling swing structure", 1.8);
    },
  },
  {
    id: "range_fade",
    name: "Range fade",
    family: "structure",
    rule: "Close in the outer 14% of a 20-bar range that is wide enough to fade. Only while the book is ranging",
    run: (bars, atr) => {
      if (bars.length < 20) return null;
      const w = bars.slice(-20);
      const hi = highest(w, w.length);
      const lo = lowest(w, w.length);
      const span = hi - lo;
      if (span < atr * 2.2) return null;
      const b = w[w.length - 1];
      const pos = (b.c - lo) / span;
      if (pos >= 0.86) return vote(-1, 66, bars.slice(-20), "Fade the top of a 20-bar range", 1.5);
      if (pos <= 0.14) return vote(1, 66, bars.slice(-20), "Fade the bottom of a 20-bar range", 1.5);
      return null;
    },
  },
  {
    id: "range_break_bull",
    name: "Range break up",
    family: "structure",
    rule: "Close above the highest high of the prior 20 bars",
    run: (bars, atr) => {
      if (bars.length < 22) return null;
      const prior = bars.slice(-21, -1);
      const b = bars[bars.length - 1];
      const hi = highest(prior, prior.length);
      if (!(bull(b) && b.c > hi && b.c - hi > atr * 0.08)) return null;
      return vote(1, 70, bars.slice(-21), "Close above the 20-bar high");
    },
  },
  {
    id: "range_break_bear",
    name: "Range break down",
    family: "structure",
    rule: "Close below the lowest low of the prior 20 bars",
    run: (bars, atr) => {
      if (bars.length < 22) return null;
      const prior = bars.slice(-21, -1);
      const b = bars[bars.length - 1];
      const lo = lowest(prior, prior.length);
      if (!(bear(b) && b.c < lo && lo - b.c > atr * 0.08)) return null;
      return vote(-1, 70, bars.slice(-21), "Close below the 20-bar low");
    },
  },
  {
    id: "double_bottom",
    name: "Double bottom",
    family: "structure",
    rule: "Two swing lows within a third of a range, then a bull close through the neckline",
    run: (bars, atr) => {
      if (bars.length < 20) return null;
      const lows = swingIdx(bars, "l");
      if (lows.length < 2) return null;
      const i0 = lows[lows.length - 2];
      const i1 = lows[lows.length - 1];
      if (i1 - i0 < 3) return null;
      const p0 = bars[i0].l;
      const p1 = bars[i1].l;
      if (Math.abs(p0 - p1) > atr * 0.45) return null;
      let peak = -Infinity;
      for (let i = i0; i <= i1; i++) peak = Math.max(peak, bars[i].h);
      const b = bars[bars.length - 1];
      if (!(bull(b) && b.c > peak)) return null;
      return vote(1, 74, bars.slice(-20), "Double bottom through the neckline");
    },
  },
  {
    id: "double_top",
    name: "Double top",
    family: "structure",
    rule: "Two swing highs within a third of a range, then a bear close through the neckline",
    run: (bars, atr) => {
      if (bars.length < 20) return null;
      const highs = swingIdx(bars, "h");
      if (highs.length < 2) return null;
      const i0 = highs[highs.length - 2];
      const i1 = highs[highs.length - 1];
      if (i1 - i0 < 3) return null;
      const p0 = bars[i0].h;
      const p1 = bars[i1].h;
      if (Math.abs(p0 - p1) > atr * 0.45) return null;
      let trough = Infinity;
      for (let i = i0; i <= i1; i++) trough = Math.min(trough, bars[i].l);
      const b = bars[bars.length - 1];
      if (!(bear(b) && b.c < trough)) return null;
      return vote(-1, 74, bars.slice(-20), "Double top through the neckline");
    },
  },
  {
    id: "inside_break_bull",
    name: "Inside bar break up",
    family: "structure",
    rule: "A bar inside the one before it, then a close above the mother bar's high",
    run: (bars, atr) => {
      if (bars.length < 8) return null;
      const mother = bars[bars.length - 3];
      const inside = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      if (!(inside.h < mother.h && inside.l > mother.l)) return null;
      if (!(bull(b) && b.c > mother.h)) return null;
      return vote(1, 70, bars.slice(-3), "Inside bar break up");
    },
  },
  {
    id: "inside_break_bear",
    name: "Inside bar break down",
    family: "structure",
    rule: "A bar inside the one before it, then a close below the mother bar's low",
    run: (bars, atr) => {
      if (bars.length < 8) return null;
      const mother = bars[bars.length - 3];
      const inside = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      if (!(inside.h < mother.h && inside.l > mother.l)) return null;
      if (!(bear(b) && b.c < mother.l)) return null;
      return vote(-1, 70, bars.slice(-3), "Inside bar break down");
    },
  },
  {
    id: "outside_bull",
    name: "Bullish outside bar",
    family: "structure",
    rule: "Higher high, lower low, and a close above the prior high",
    run: (bars, atr) => {
      if (bars.length < 6) return null;
      const a = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      if (!(b.h > a.h && b.l < a.l && b.c > a.h && bull(b))) return null;
      return vote(1, 72, bars.slice(-2), "Bullish outside bar");
    },
  },
  {
    id: "outside_bear",
    name: "Bearish outside bar",
    family: "structure",
    rule: "Higher high, lower low, and a close below the prior low",
    run: (bars, atr) => {
      if (bars.length < 6) return null;
      const a = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      if (!(b.h > a.h && b.l < a.l && b.c < a.l && bear(b))) return null;
      return vote(-1, 72, bars.slice(-2), "Bearish outside bar");
    },
  },
  {
    id: "key_rev_bull",
    name: "Bullish key reversal",
    family: "structure",
    rule: "New low versus the prior bar, close back above that bar's close",
    run: (bars, atr) => {
      if (bars.length < 8) return null;
      const a = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      if (!(b.l < a.l && b.c > a.c && bull(b) && b.o <= a.c)) return null;
      return vote(1, 70, bars.slice(-2), "Bullish key reversal");
    },
  },
  {
    id: "key_rev_bear",
    name: "Bearish key reversal",
    family: "structure",
    rule: "New high versus the prior bar, close back below that bar's close",
    run: (bars, atr) => {
      if (bars.length < 8) return null;
      const a = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      if (!(b.h > a.h && b.c < a.c && bear(b) && b.o >= a.c)) return null;
      return vote(-1, 70, bars.slice(-2), "Bearish key reversal");
    },
  },
  {
    id: "pullback_up",
    name: "Uptrend pullback",
    family: "structure",
    rule: "A rising 21-bar average, a dip onto it, then a bull close back above it",
    run: (bars, atr) => {
      if (bars.length < 26) return null;
      const slow = ema(bars, 21);
      const i = bars.length - 1;
      if (!(slow[i] > slow[i - 5])) return null;
      const b = bars[i];
      const prev = bars[i - 1];
      if (!(bear(prev) && bull(b) && b.c > slow[i])) return null;
      if (Math.min(b.l, prev.l) > slow[i] + atr * 0.25) return null;
      return vote(1, 68, bars.slice(-6), "Pullback to a rising average");
    },
  },
  {
    id: "pullback_down",
    name: "Downtrend pullback",
    family: "structure",
    rule: "A falling 21-bar average, a bounce onto it, then a bear close back below it",
    run: (bars, atr) => {
      if (bars.length < 26) return null;
      const slow = ema(bars, 21);
      const i = bars.length - 1;
      if (!(slow[i] < slow[i - 5])) return null;
      const b = bars[i];
      const prev = bars[i - 1];
      if (!(bull(prev) && bear(b) && b.c < slow[i])) return null;
      if (Math.max(b.h, prev.h) < slow[i] - atr * 0.25) return null;
      return vote(-1, 68, bars.slice(-6), "Pullback to a falling average");
    },
  },
  {
    id: "gap_hold_bull",
    name: "Gap and hold up",
    family: "structure",
    rule: "Opens above the prior high and closes still above it",
    run: (bars, atr) => {
      if (bars.length < 6) return null;
      const a = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      if (!(b.o > a.h && b.c > a.h && b.c > b.o && b.o - a.h > atr * 0.05)) return null;
      return vote(1, 68, bars.slice(-2), "Gap up held");
    },
  },
  {
    id: "gap_hold_bear",
    name: "Gap and hold down",
    family: "structure",
    rule: "Opens below the prior low and closes still below it",
    run: (bars, atr) => {
      if (bars.length < 6) return null;
      const a = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      if (!(b.o < a.l && b.c < a.l && b.c < b.o && a.l - b.o > atr * 0.05)) return null;
      return vote(-1, 68, bars.slice(-2), "Gap down held");
    },
  },
  {
    id: "failed_bull",
    name: "Failed breakdown",
    family: "structure",
    rule: "The prior bar closed weak through a 10-bar low, and this bar closes back above that bar's open",
    run: (bars, atr) => {
      if (bars.length < 14) return null;
      const a = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      const floor = lowest(bars.slice(0, -2), 10);
      if (!(a.l < floor && a.c < a.o && a.c <= floor + atr * 0.05)) return null;
      if (!(bull(b) && b.c > a.o)) return null;
      return vote(1, 73, bars.slice(-2), "Failed breakdown reclaimed");
    },
  },
  {
    id: "failed_bear",
    name: "Failed breakout",
    family: "structure",
    rule: "The prior bar closed strong through a 10-bar high, and this bar closes back below that bar's open",
    run: (bars, atr) => {
      if (bars.length < 14) return null;
      const a = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      const cap = highest(bars.slice(0, -2), 10);
      if (!(a.h > cap && a.c > a.o && a.c >= cap - atr * 0.05)) return null;
      if (!(bear(b) && b.c < a.o)) return null;
      return vote(-1, 73, bars.slice(-2), "Failed breakout rejected");
    },
  },
  {
    id: "four_up",
    name: "Four higher closes",
    family: "structure",
    rule: "Four bull bars in a row, each closing above the last",
    run: (bars, atr) => {
      if (bars.length < 8) return null;
      const w = bars.slice(-4);
      for (let i = 0; i < 4; i++) {
        if (!(bull(w[i]) && parts(w[i]).bodyPct > 0.45)) return null;
        if (i > 0 && !(w[i].c > w[i - 1].c)) return null;
      }
      return vote(1, 67, bars.slice(-4), "Four higher closes", 1.5);
    },
  },
  {
    id: "four_down",
    name: "Four lower closes",
    family: "structure",
    rule: "Four bear bars in a row, each closing below the last",
    run: (bars, atr) => {
      if (bars.length < 8) return null;
      const w = bars.slice(-4);
      for (let i = 0; i < 4; i++) {
        if (!(bear(w[i]) && parts(w[i]).bodyPct > 0.45)) return null;
        if (i > 0 && !(w[i].c < w[i - 1].c)) return null;
      }
      return vote(-1, 67, bars.slice(-4), "Four lower closes", 1.5);
    },
  },
  {
    id: "ema_cross_bull",
    name: "Bullish average cross",
    family: "momentum",
    rule: "The 8-bar average crosses above the 21-bar average on this bar, and the bar closes up",
    run: (bars, atr) => {
      if (bars.length < 24) return null;
      const fast = ema(bars, 8);
      const slow = ema(bars, 21);
      const i = bars.length - 1;
      const b = bars[i];
      if (!(fast[i - 1] <= slow[i - 1] && fast[i] > slow[i] && bull(b))) return null;
      return vote(1, 68, bars.slice(-2), "8-bar average crossed above the 21");
    },
  },
  {
    id: "ema_cross_bear",
    name: "Bearish average cross",
    family: "momentum",
    rule: "The 8-bar average crosses below the 21-bar average on this bar, and the bar closes down",
    run: (bars, atr) => {
      if (bars.length < 24) return null;
      const fast = ema(bars, 8);
      const slow = ema(bars, 21);
      const i = bars.length - 1;
      const b = bars[i];
      if (!(fast[i - 1] >= slow[i - 1] && fast[i] < slow[i] && bear(b))) return null;
      return vote(-1, 68, bars.slice(-2), "8-bar average crossed below the 21");
    },
  },
  {
    id: "rsi_oversold",
    name: "RSI oversold",
    family: "momentum",
    rule: "14-bar RSI is under 30 and the bar closes up",
    run: (bars, atr) => {
      if (bars.length < 20) return null;
      const b = bars[bars.length - 1];
      const value = rsi(bars, 14);
      if (!(value < 30 && bull(b))) return null;
      return vote(1, 67, bars.slice(-14), `RSI ${value.toFixed(0)} and a bull close`);
    },
  },
  {
    id: "rsi_overbought",
    name: "RSI overbought",
    family: "momentum",
    rule: "14-bar RSI is over 70 and the bar closes down",
    run: (bars, atr) => {
      if (bars.length < 20) return null;
      const b = bars[bars.length - 1];
      const value = rsi(bars, 14);
      if (!(value > 70 && bear(b))) return null;
      return vote(-1, 67, bars.slice(-14), `RSI ${value.toFixed(0)} and a bear close`);
    },
  },
  {
    id: "rsi_div_bull",
    name: "Bullish RSI divergence",
    family: "momentum",
    rule: "Price prints a lower swing low while RSI at that low is higher, then the bar closes up",
    run: (bars, atr) => {
      if (bars.length < 30) return null;
      const lows = swingIdx(bars, "l");
      if (lows.length < 2) return null;
      const i0 = lows[lows.length - 2];
      const i1 = lows[lows.length - 1];
      if (i0 < 14 || i1 - i0 < 4) return null;
      if (!(bars[i1].l < bars[i0].l - atr * 0.05)) return null;
      const r = rsiSeries(bars, 14);
      if (!(r[i1] > r[i0] + 4)) return null;
      const b = bars[bars.length - 1];
      if (!bull(b)) return null;
      return vote(1, 73, bars.slice(-16), "Bullish RSI divergence");
    },
  },
  {
    id: "rsi_div_bear",
    name: "Bearish RSI divergence",
    family: "momentum",
    rule: "Price prints a higher swing high while RSI at that high is lower, then the bar closes down",
    run: (bars, atr) => {
      if (bars.length < 30) return null;
      const highs = swingIdx(bars, "h");
      if (highs.length < 2) return null;
      const i0 = highs[highs.length - 2];
      const i1 = highs[highs.length - 1];
      if (i0 < 14 || i1 - i0 < 4) return null;
      if (!(bars[i1].h > bars[i0].h + atr * 0.05)) return null;
      const r = rsiSeries(bars, 14);
      if (!(r[i1] < r[i0] - 4)) return null;
      const b = bars[bars.length - 1];
      if (!bear(b)) return null;
      return vote(-1, 73, bars.slice(-16), "Bearish RSI divergence");
    },
  },
  {
    id: "nr_bull",
    name: "Narrow-range break up",
    family: "momentum",
    rule: "The prior bar is the narrowest of seven, and this bar closes above it",
    run: (bars, atr) => {
      if (bars.length < 12) return null;
      const prev = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      const window = bars.slice(-8, -1);
      const prevRange = prev.h - prev.l;
      if (window.length < 7) return null;
      if (!window.every((x) => prevRange <= x.h - x.l + 1e-9)) return null;
      if (!(bull(b) && b.c > prev.h && b.h - b.l > atr * 0.8)) return null;
      return vote(1, 69, bars.slice(-8), "Narrow range broke up");
    },
  },
  {
    id: "nr_bear",
    name: "Narrow-range break down",
    family: "momentum",
    rule: "The prior bar is the narrowest of seven, and this bar closes below it",
    run: (bars, atr) => {
      if (bars.length < 12) return null;
      const prev = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      const window = bars.slice(-8, -1);
      const prevRange = prev.h - prev.l;
      if (window.length < 7) return null;
      if (!window.every((x) => prevRange <= x.h - x.l + 1e-9)) return null;
      if (!(bear(b) && b.c < prev.l && b.h - b.l > atr * 0.8)) return null;
      return vote(-1, 69, bars.slice(-8), "Narrow range broke down");
    },
  },
  {
    id: "sma_reclaim",
    name: "Average reclaim",
    family: "momentum",
    rule: "The prior close was under a flat or rising 20-bar average, and this bull bar closes back above it",
    run: (bars, atr) => {
      if (bars.length < 24) return null;
      const now = sma(bars, 20);
      const prevSma = sma(bars, 20, bars.length - 1);
      const older = sma(bars, 20, bars.length - 3);
      const prev = bars[bars.length - 2];
      const b = bars[bars.length - 1];
      if (now === null || prevSma === null || older === null) return null;
      if (!(prev.c < prevSma && bull(b) && b.c > now && now >= older)) return null;
      return vote(1, 66, bars.slice(-20), "Close reclaimed the 20-bar average");
    },
  },
];

export function readSpiders(bars: Bar[]): SpiderRead[] {
  if (!bars.length) return [];
  const atr = atrOf(bars);
  const out: SpiderRead[] = [];
  for (const det of DETECTORS) {
    const raw = det.run(bars, atr);
    if (!raw) continue;
    out.push({
      id: det.id,
      name: det.name,
      family: det.family,
      rule: det.rule,
      ...raw,
      dir: raw.kind === "veto" ? 0 : raw.dir,
    });
  }
  return out;
}
