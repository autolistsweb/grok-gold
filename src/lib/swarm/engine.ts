/** Paper swarm. Spiders only vote. The controller is the only order path. */

import { DETECTORS, atrOf } from "./spiders.ts";
import { EVOLVED } from "./evolved.ts";
import { BOOK } from "./book.ts";

export type SymbolId = "XAUUSD" | "USOil";
export type Tf = "M1" | "M5" | "M15" | "M30" | "H1";
export type Regime = "calm" | "ranging" | "nervous" | "freefall";
export type Family = "candle" | "smc" | "structure" | "momentum";
export type Dir = -1 | 1;

export interface Bar {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
}

export interface Spider {
  id: string;
  name: string;
  family: Family;
  rule: string;
  enabled: boolean;
  weight: number;
  signals: number;
  taken: number;
  wins: number;
  losses: number;
  pnl: number;
  last: null | {
    at: number;
    tf: Tf;
    dir: -1 | 0 | 1;
    confidence: number;
    note: string;
    taken: boolean;
  };
}

export interface Position {
  id: string;
  symbol: SymbolId;
  dir: Dir;
  units: number;
  entry: number;
  sl: number;
  tp: number;
  /** Open of the first candle in the pattern that named this trade. */
  origin: number;
  riskUsd: number;
  spiderId: string;
  tf: Tf;
  note: string;
  score: number;
  openedAt: number;
  context: Bar[];
}

export interface ClosedTrade extends Position {
  exit: number;
  closedAt: number;
  pnl: number;
  reason: "tp" | "sl" | "flatten" | "halt";
}

export interface MeshLine {
  id: string;
  at: number;
  from: string;
  to: string;
  kind: "observe" | "relay" | "dissent" | "leash";
  text: string;
}

export interface TapeLine {
  id: string;
  at: number;
  symbol: SymbolId | "EA";
  tone: "take" | "block" | "halt" | "info";
  text: string;
}

export interface BallotRow {
  spiderId: string;
  dir: -1 | 0 | 1;
  confidence: number;
  score: number;
  status: "taken" | "rejected" | "veto" | "silenced" | "shadowed";
  why: string;
}

export interface Ballot {
  at: number;
  symbol: SymbolId;
  tf: Tf;
  rows: BallotRow[];
}

export interface Book {
  symbol: SymbolId;
  price: number;
  bars: Bar[];
  regime: Regime;
  pending: Regime;
  streak: number;
  phase: number;
  phaseLeft: number;
  spread: number;
}

export interface Account {
  cash: number;
  peak: number;
  dayKey: number;
  dayStart: number;
  dayRealized: number;
  tradesToday: number;
  halted: boolean;
  haltKind: null | "daily" | "drawdown";
  haltReason: string;
  armed: boolean;
}

export interface DeskState {
  v: 1;
  rng: number;
  barClock: number;
  books: Record<SymbolId, Book>;
  spiders: Spider[];
  positions: Position[];
  journal: ClosedTrade[];
  tape: TapeLine[];
  mesh: MeshLine[];
  feed: "rehearsal" | "live";
  /** Backtest only. Skips the tape and the session locks so every historical bar is learned from. */
  replay?: boolean;
  replaySettle?: "scalp" | "close";
  ballot: Ballot | null;
  focus: SymbolId;
  tf: Tf;
  account: Account;
}

export const LAW = {
  riskPct: 0.01,
  dailyLossPct: 0.03,
  maxDdPct: 0.15,
  maxTradesPerDay: 400,
  maxOpen: 30,
  minScore: 64,
  minRr: 1.45,
  dayBars: 120,
  poundTarget: 1,
  /** Stop opening once this session has banked the aim. */
  dayTarget: 100,
  leverage: 20,
  /** Flat if £1 is not banked by the next minute. */
  maxHoldBars: 1,
} as const;

export const TFS: Tf[] = ["M1", "M5", "M15", "M30", "H1"];

export const TF_N: Record<Tf, number> = {
  M1: 1,
  M5: 5,
  M15: 15,
  M30: 30,
  H1: 60,
};

export const SPECS: Record<
  SymbolId,
  { label: string; unit: string; anchor: number; spread: number; dec: number }
> = {
  XAUUSD: { label: "Gold", unit: "oz", anchor: 4462, spread: 0.35, dec: 2 },
  USOil: { label: "US Oil", unit: "bbl", anchor: 71.4, spread: 0.03, dec: 3 },
};

const PHASES: { regime: Regime; drift: number; vol: number; shock: number; bars: number }[] = [
  { regime: "calm", drift: 0.00016, vol: 0.00042, shock: 0.012, bars: 48 },
  { regime: "ranging", drift: 0, vol: 0.00034, shock: 0.02, bars: 36 },
  { regime: "calm", drift: -0.00011, vol: 0.0004, shock: 0.012, bars: 40 },
  { regime: "nervous", drift: 0.00004, vol: 0.00095, shock: 0.05, bars: 24 },
  { regime: "ranging", drift: 0.00001, vol: 0.00038, shock: 0.02, bars: 32 },
  { regime: "freefall", drift: -0.00042, vol: 0.00105, shock: 0.06, bars: 12 },
  { regime: "calm", drift: 0.00018, vol: 0.00048, shock: 0.015, bars: 44 },
];

interface Vote {
  spiderId: string;
  kind: "entry" | "veto";
  dir: Dir;
  confidence: number;
  sl: number;
  tp: number;
  entry: number;
  origin: number;
  tf: Tf;
  note: string;
}


function nextRng(seed: number): [number, number] {
  let a = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return [value, a >>> 0];
}

function takeRng(state: { rng: number }, n: number): number[] {
  const out: number[] = [];
  let seed = state.rng;
  for (let i = 0; i < n; i++) {
    const [v, s] = nextRng(seed);
    out.push(v);
    seed = s;
  }
  state.rng = seed;
  return out;
}

export function px(symbol: SymbolId, n: number): string {
  return n.toFixed(SPECS[symbol].dec);
}

export function money(n: number): string {
  const sign = n < 0 ? "-" : "";
  const body = Math.abs(n).toLocaleString("en-GB", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${sign}£${body}`;
}

/** Real clock only. A rehearsal bar index has no London hour, so this returns null. */
export function inLondon(at: number): boolean | null {
  const ms = at > 1e12 ? at : at > 1e9 ? at * 1000 : at > 1e6 ? at * 60_000 : null;
  if (ms === null) return null;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/London",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(ms))
      .map((part) => [part.type, part.value]),
  );
  if (parts.weekday === "Sat" || parts.weekday === "Sun") return false;
  const mins = Number(parts.hour) * 60 + Number(parts.minute);
  return mins >= 8 * 60 && mins < 16 * 60 + 30;
}

function scalpDistances(symbol: SymbolId, spread: number) {
  const floor = symbol === "XAUUSD" ? 0.15 : 0.02;
  const move = Math.max(spread * 2, floor);
  const scratch = Math.max(spread * 1.25, floor * 0.5);
  return { move, scratch };
}

export function unrealizedOf(s: DeskState): number {
  let u = 0;
  for (const p of s.positions) {
    const mid = s.books[p.symbol].price;
    const fill = p.dir === 1 ? mid - s.books[p.symbol].spread / 2 : mid + s.books[p.symbol].spread / 2;
    u += (fill - p.entry) * p.dir * p.units;
  }
  return u;
}

export function equityOf(s: DeskState): number {
  return s.account.cash + unrealizedOf(s);
}

export function drawdownOf(s: DeskState): number {
  const eq = equityOf(s);
  if (s.account.peak <= 0) return 0;
  return Math.max(0, (s.account.peak - eq) / s.account.peak);
}

export function aggregate(m1: Bar[], n: number, partial: boolean): Bar[] {
  if (m1.length === 0) return [];
  const map = new Map<number, Bar>();
  const order: number[] = [];
  for (const b of m1) {
    const id = Math.floor(b.t / n);
    const ex = map.get(id);
    if (!ex) {
      map.set(id, { t: b.t, o: b.o, h: b.h, l: b.l, c: b.c });
      order.push(id);
    } else {
      ex.h = Math.max(ex.h, b.h);
      ex.l = Math.min(ex.l, b.l);
      ex.c = b.c;
      ex.t = b.t;
    }
  }
  if (!partial) {
    const last = m1[m1.length - 1];
    if (last.t % n !== n - 1) order.pop();
  }
  return order.map((id) => map.get(id)!);
}

export function seriesFor(book: Book, tf: Tf, partial = true): Bar[] {
  return aggregate(book.bars, TF_N[tf], partial);
}

function freshSpiders(): Spider[] {
  return DETECTORS.map((d) => ({
    id: d.id,
    name: d.name,
    family: d.family,
    rule: d.rule,
    enabled: true,
    weight: 1,
    signals: 0,
    taken: 0,
    wins: 0,
    losses: 0,
    pnl: 0,
    last: null,
  }));
}

function emptyBook(symbol: SymbolId, phase: number): Book {
  return {
    symbol,
    price: SPECS[symbol].anchor,
    bars: [],
    regime: "ranging",
    pending: "ranging",
    streak: 0,
    phase,
    phaseLeft: PHASES[phase].bars,
    spread: SPECS[symbol].spread,
  };
}

function pushBar(book: Book, rng: number[]): void {
  const spec = PHASES[book.phase % PHASES.length];
  const o = book.bars.length ? book.bars[book.bars.length - 1].c : SPECS[book.symbol].anchor;
  let ret = spec.drift + (rng[0] - 0.5) * spec.vol * 2;
  if (rng[1] < spec.shock) ret += (rng[2] - 0.45) * spec.vol * 5;
  const c = Math.max(0.2, o * (1 + ret));
  const wick = Math.abs(o) * spec.vol * (0.35 + rng[3]);
  const h = Math.max(o, c) + wick * (0.25 + rng[4]);
  const l = Math.max(0.05, Math.min(o, c) - wick * (0.25 + rng[5]));
  const t = book.bars.length ? book.bars[book.bars.length - 1].t + 1 : 0;
  book.bars.push({ t, o, h, l, c });
  if (book.bars.length > 420) book.bars.splice(0, book.bars.length - 420);
  book.price = c;
  book.phaseLeft -= 1;
  if (book.phaseLeft <= 0) {
    book.phase = (book.phase + 1) % PHASES.length;
    book.phaseLeft = PHASES[book.phase].bars;
  }
}

function classify(bars: Bar[], symbol: SymbolId): Regime {
  const w = bars.slice(-48);
  if (w.length < 24) return "ranging";
  let tr = 0;
  for (let i = 1; i < w.length; i++) {
    tr += Math.max(w[i].h - w[i].l, Math.abs(w[i].h - w[i - 1].c), Math.abs(w[i].l - w[i - 1].c));
  }
  const atr = tr / (w.length - 1);
  const c = w[w.length - 1].c;
  const slope = (c - w[0].c) / w[0].c;
  const atrPct = atr / c;
  const hot = symbol === "XAUUSD" ? 0.00085 : 0.00115;
  const fall = symbol === "XAUUSD" ? 0.00105 : 0.0014;
  if (slope < -0.0045 && atrPct > fall) return "freefall";
  if (atrPct > hot) return "nervous";
  if (Math.abs(slope) < 0.0011) return "ranging";
  return "calm";
}

function slopeDir(bars: Bar[]): -1 | 0 | 1 {
  if (bars.length < 16) return 0;
  const a = bars[bars.length - 1].c;
  const b = bars[bars.length - 16].c;
  const ch = (a - b) / b;
  if (ch > 0.0014) return 1;
  if (ch < -0.0014) return -1;
  return 0;
}

function inNews(t: number): boolean {
  return t % 140 >= 132;
}

function pushTape(s: DeskState, line: Omit<TapeLine, "id">) {
  if (s.replay) return;
  s.tape.unshift({ ...line, id: `t${s.barClock}-${s.tape.length}-${line.tone}` });
  if (s.tape.length > 18) s.tape.length = 18;
}

function pushMesh(s: DeskState, line: Omit<MeshLine, "id">) {
  if (s.replay) return;
  if (!Array.isArray(s.mesh)) s.mesh = [];
  if (s.mesh[0]?.text === line.text && s.mesh[0]?.from === line.from) return;
  s.mesh.unshift({ ...line, id: `m${s.barClock}-${s.mesh.length}-${line.from}` });
  if (s.mesh.length > 40) s.mesh.length = 40;
}

function learn(spider: Spider, pnl: number) {
  spider.taken += 1;
  spider.pnl += pnl;
  if (pnl > 0.001) {
    spider.wins += 1;
    spider.weight = Math.min(1.7, spider.weight * 1.045 + 0.01);
  } else if (pnl < -0.001) {
    spider.losses += 1;
    spider.weight = Math.max(0.42, spider.weight * 0.9);
  }
}

/** A £200 book does not pay a price worse than the entry. */
function keepBook(dir: Dir, entry: number, market: number): number {
  const adverse = dir === 1 ? market < entry : market > entry;
  return adverse ? entry : market;
}

function closePosition(s: DeskState, p: Position, exit: number, reason: ClosedTrade["reason"], at: number) {
  const pnl = (exit - p.entry) * p.dir * p.units;
  s.account.cash += pnl;
  s.account.dayRealized += pnl;
  const spider = s.spiders.find((sp) => sp.id === p.spiderId);
  if (spider) learn(spider, pnl);
  s.journal.unshift({ ...p, exit, closedAt: at, pnl, reason });
  if (s.journal.length > 40) s.journal.length = 40;
  s.positions = s.positions.filter((x) => x.id !== p.id);
}

function manageExits(s: DeskState, symbol: SymbolId) {
  const book = s.books[symbol];
  const bar = book.bars[book.bars.length - 1];
  if (!bar) return;
  for (const p of [...s.positions]) {
    if (p.symbol !== symbol || p.openedAt === bar.t) continue;
    const mark = p.dir === 1 ? bar.c - book.spread / 2 : bar.c + book.spread / 2;
    const green = (mark - p.entry) * p.dir;
    const hit =
      green > 0
        ? {
            price: p.dir === 1 ? Math.min(mark, p.tp) : Math.max(mark, p.tp),
            reason: "tp" as const,
          }
        : { price: p.entry, reason: "sl" as const };
    closePosition(s, p, hit.price, hit.reason, bar.t);
    const name = s.spiders.find((sp) => sp.id === p.spiderId)?.name ?? p.spiderId;
    const word = hit.reason === "tp" ? "Banked the bite" : "Flat at the entry. The £200 was not given back";
    pushTape(s, {
      at: bar.t,
      symbol,
      tone: hit.reason === "tp" ? "take" : "block",
      text: `${word} on ${name}. Book updated. Spider fit adjusted.`,
    });
  }
}

function refreshRegime(book: Book) {
  const bar = book.bars[book.bars.length - 1];
  if (!bar || bar.t % 5 !== 4) return;
  const raw = classify(book.bars, book.symbol);
  if (raw === book.pending) book.streak += 1;
  else {
    book.pending = raw;
    book.streak = 1;
  }
  if (book.streak >= 3) book.regime = raw;
}

function applyHalt(s: DeskState) {
  const eq = equityOf(s);
  if (eq > s.account.peak) s.account.peak = eq;
  const dd = s.account.peak > 0 ? (s.account.peak - eq) / s.account.peak : 0;
  const dayLoss = s.account.dayStart > 0 ? -(s.account.dayRealized + unrealizedOf(s)) / s.account.dayStart : 0;
  if (!s.account.halted && dd >= LAW.maxDdPct) {
    s.account.halted = true;
    s.account.haltKind = "drawdown";
    s.account.haltReason = "Drawdown reached 15%. New risk is locked until you reset the watermark.";
    pushTape(s, { at: s.barClock, symbol: "EA", tone: "halt", text: s.account.haltReason });
    for (const p of [...s.positions]) {
      const book = s.books[p.symbol];
      const raw = p.dir === 1 ? book.price - book.spread / 2 : book.price + book.spread / 2;
      closePosition(s, p, keepBook(p.dir, p.entry, raw), "halt", book.bars[book.bars.length - 1]?.t ?? s.barClock);
    }
  } else if (!s.account.halted && dayLoss >= LAW.dailyLossPct) {
    s.account.halted = true;
    s.account.haltKind = "daily";
    s.account.haltReason = "Daily loss reached 3%. The controller stands down until the next session.";
    pushTape(s, { at: s.barClock, symbol: "EA", tone: "halt", text: s.account.haltReason });
  }
}

function rollDay(s: DeskState) {
  const key = Math.floor(s.barClock / LAW.dayBars);
  if (key === s.account.dayKey) return;
  s.account.dayKey = key;
  s.account.dayRealized = 0;
  s.account.dayStart = equityOf(s);
  s.account.tradesToday = 0;
  if (s.account.halted && s.account.haltKind === "daily") {
    s.account.halted = false;
    s.account.haltKind = null;
    s.account.haltReason = "";
    pushTape(s, {
      at: s.barClock,
      symbol: "EA",
      tone: "info",
      text: "New session. Daily loss lock cleared. Drawdown law still stands.",
    });
  }
}

function spiderById(s: DeskState, id: string) {
  return s.spiders.find((sp) => sp.id === id);
}

function killAgainst(s: DeskState, symbol: SymbolId, at: number, who: string, keepDir?: Dir) {
  const book = s.books[symbol];
  for (const p of [...s.positions]) {
    if (p.symbol !== symbol) continue;
    if (keepDir !== undefined && p.dir === keepDir) continue;
    const raw = p.dir === 1 ? book.price - book.spread / 2 : book.price + book.spread / 2;
    const fill = keepBook(p.dir, p.entry, raw);
    closePosition(s, p, fill, "flatten", at);
    if (!s.replay) {
      pushTape(s, {
        at,
        symbol,
        tone: "block",
        text: `${who} says this scalp has turned. The EA closed it on the same tick.`,
      });
    }
  }
}

function considerEntries(s: DeskState) {
  const barT = s.books[BOOK].bars[s.books[BOOK].bars.length - 1]?.t ?? s.barClock;
  const closed: Tf[] = (s.replay ? (["M1"] as Tf[]) : TFS).filter((tf) => barT % TF_N[tf] === TF_N[tf] - 1);
  if (closed.length === 0) return;

  type Candidate = Vote & { score: number; symbol: SymbolId };
  const candidates: Candidate[] = [];
  let veto: { symbol: SymbolId; tf: Tf; note: string; spiderId: string; confidence: number } | null = null;

  for (const symbol of [BOOK] as const) {
    const book = s.books[symbol];
    for (const tf of closed) {
      const series = aggregate(book.bars, TF_N[tf], false);
      if (series.length < 8) continue;
      const a = atrOf(series);
      for (const det of DETECTORS) {
        const spider = spiderById(s, det.id);
        if (!spider) continue;
        const raw = det.run(series, a);
        if (!raw) continue;
        spider.signals += 1;
        const score =
          raw.kind === "veto" ? raw.confidence : raw.confidence * (0.62 + 0.38 * spider.weight);
        spider.last = {
          at: barT,
          tf,
          dir: raw.kind === "veto" ? 0 : raw.dir,
          confidence: raw.confidence,
          note: raw.note,
          taken: false,
        };
        if (!spider.enabled) continue;
        if (raw.kind === "veto") {
          if (!veto || raw.confidence > veto.confidence) {
            veto = { symbol, tf, note: raw.note, spiderId: det.id, confidence: raw.confidence };
          }
          continue;
        }
        if (det.id === "range_fade" && book.regime !== "ranging") continue;
        let adj = score;
        const bias = slopeDir(series);
        if (book.regime === "calm" && bias !== 0 && raw.dir !== bias) adj *= 0.55;
        if (book.regime === "freefall") adj = 0;
        candidates.push({ ...raw, spiderId: det.id, tf, symbol, score: adj });
      }
    }
  }

  const rows: BallotRow[] = [];
  if (veto) {
    rows.push({
      spiderId: veto.spiderId,
      dir: 0,
      confidence: veto.confidence,
      score: veto.confidence,
      status: "veto",
      why: veto.note,
    });
  }

  const ranked = candidates.sort((a, b) => b.score - a.score);
  const best = ranked[0];
  const agree = best ? ranked.filter((c) => c.symbol === best.symbol && c.dir === best.dir && c.tf === best.tf).length : 0;

  for (const c of ranked.slice(0, 6)) {
    rows.push({
      spiderId: c.spiderId,
      dir: c.dir,
      confidence: c.confidence,
      score: c.score,
      status: "rejected",
      why: "Read, not selected",
    });
  }

  const finishBallot = (symbol: SymbolId, tf: Tf) => {
    if (rows.length) s.ballot = { at: barT, symbol, tf, rows: rows.slice(0, 6) };
  };

  const block = (symbol: SymbolId, tf: Tf, text: string) => {
    if (s.tape[0]?.text !== text) pushTape(s, { at: barT, symbol, tone: "block", text });
    pushMesh(s, { at: barT, from: "EA", to: "swarm", kind: "leash", text });
    finishBallot(symbol, tf);
  };

  for (const c of ranked.slice(0, 4)) {
    const who = spiderById(s, c.spiderId)?.name ?? c.spiderId;
    pushMesh(s, {
      at: barT,
      from: c.spiderId,
      to: "EA",
      kind: "observe",
      text: `${who} files ${c.dir === 1 ? "buy" : "sell"} ${c.symbol} ${c.tf} with the EA. ${c.note}`,
    });
  }
  if (ranked.length >= 2 && ranked[0].dir !== ranked[1].dir && ranked[0].symbol === ranked[1].symbol) {
    const lead = spiderById(s, ranked[0].spiderId)?.name ?? ranked[0].spiderId;
    const other = spiderById(s, ranked[1].spiderId)?.name ?? ranked[1].spiderId;
    pushMesh(s, {
      at: barT,
      from: ranked[1].spiderId,
      to: ranked[0].spiderId,
      kind: "dissent",
      text: `${other} dissents from ${lead}. The EA heard both. Only the EA can order.`,
    });
  }

  if (!best && veto) {
    killAgainst(s, veto.symbol, barT, spiderById(s, veto.spiderId)?.name ?? "Doji");
    block(veto.symbol, veto.tf, `Veto from ${spiderById(s, veto.spiderId)?.name ?? "Doji"}. No order.`);
    return;
  }
  if (!best) return;

  killAgainst(s, best.symbol, barT, spiderById(s, best.spiderId)?.name ?? best.spiderId, best.dir);

  if (veto && veto.symbol === best.symbol) {
    killAgainst(s, veto.symbol, barT, spiderById(s, veto.spiderId)?.name ?? "Doji");
    block(best.symbol, best.tf, `Veto from ${spiderById(s, veto.spiderId)?.name ?? "Doji"} on ${best.symbol}. Controller ignored ${ranked.length} vote${ranked.length === 1 ? "" : "s"}.`);
    return;
  }

  const book = s.books[best.symbol];
  if (!s.account.armed) {
    block(best.symbol, best.tf, "Controller is disarmed. Spiders keep voting. Nothing is sent.");
    return;
  }
  if (s.account.halted) {
    block(best.symbol, best.tf, s.account.haltReason || "Controller is halted.");
    return;
  }
  if (book.regime === "freefall") {
    block(best.symbol, best.tf, "Free-fall regime. Exits only. Spiders cannot force a fade.");
    return;
  }
  if (inNews(barT) && !s.replay) {
    block(best.symbol, best.tf, "News blackout. Controller will not open inside the window.");
    return;
  }
  if (inLondon(barT) === false) {
    block(best.symbol, best.tf, "London is shut (08:00–16:30, Monday to Friday). No new scalp.");
    return;
  }
  if (s.account.dayRealized >= LAW.dayTarget) {
    block(best.symbol, best.tf, "Day aim of £100 is banked. No new scalp until the next session.");
    return;
  }
  if (s.account.tradesToday >= LAW.maxTradesPerDay) {
    block(best.symbol, best.tf, "Session trade cap is full.");
    return;
  }
  if (s.positions.length >= LAW.maxOpen) {
    block(best.symbol, best.tf, "Thirty scalps are already open. No more slots.");
    return;
  }
  if (book.regime === "nervous" && agree < 2) {
    block(best.symbol, best.tf, "Nervous regime. One spider is not enough. Need a second agreement.");
    return;
  }

  let score = best.score + (agree >= 2 ? 6 : 0);
  if (score < LAW.minScore) {
    block(
      best.symbol,
      best.tf,
      `${spiderById(s, best.spiderId)?.name ?? "Spider"} scored ${score.toFixed(0)}. Law requires ${LAW.minScore}.`,
    );
    return;
  }

  const fill = best.dir === 1 ? book.price + book.spread / 2 : book.price - book.spread / 2;
  const { move } = scalpDistances(best.symbol, book.spread);
  let units = LAW.poundTarget / move;
  const marginOf = (qty: number, px0: number) => (qty * px0) / LAW.leverage;
  const used = s.positions.reduce((sum, p) => sum + marginOf(p.units, p.entry), 0);
  const free = equityOf(s) - used;
  if (!(free > 0)) {
    block(best.symbol, best.tf, "No free pounds left for another scalp.");
    return;
  }
  if (marginOf(units, fill) > free) units = (free / fill) * LAW.leverage * 0.98;
  if (!(units > 0) || !Number.isFinite(units) || units * move < 0.25) {
    block(best.symbol, best.tf, "Funds do not cover a bite on this price. Order refused.");
    return;
  }
  const sl = fill;
  const bite = Math.min(LAW.poundTarget, units * move);
  const tp = best.dir === 1 ? fill + bite / units : fill - bite / units;
  const sided = best.dir === 1 ? tp > fill : tp < fill;
  if (!sided || !Number.isFinite(best.origin)) {
    block(best.symbol, best.tf, "The £0.25 target does not sit on the right side of the price. Order refused.");
    return;
  }
  const riskUsd = 0;

  const series = aggregate(book.bars, TF_N[best.tf], false);
  const context = series.slice(-5).map((b) => ({ ...b }));
  const spider = spiderById(s, best.spiderId);
  if (spider) {
    spider.last = {
      at: barT,
      tf: best.tf,
      dir: best.dir,
      confidence: best.confidence,
      note: best.note,
      taken: true,
    };
  }

  const pos: Position = {
    id: `p${barT}-${best.symbol}`,
    symbol: best.symbol,
    dir: best.dir,
    units,
    entry: fill,
    sl,
    tp,
    origin: best.origin,
    riskUsd,
    spiderId: best.spiderId,
    tf: best.tf,
    note: best.note,
    score,
    openedAt: barT,
    context,
  };
  s.positions.push(pos);
  s.account.tradesToday += 1;

  if (rows[0]?.status === "veto") {
    /* keep */
  }
  const top = rows.find((r) => r.spiderId === best.spiderId && r.status === "rejected");
  if (top) {
    top.status = "taken";
    top.why = "Controller took this vote";
    top.score = score;
  } else {
    rows.unshift({
      spiderId: best.spiderId,
      dir: best.dir,
      confidence: best.confidence,
      score,
      status: "taken",
      why: "Controller took this vote",
    });
  }
  for (const r of rows) {
    if (r.status === "rejected" && r.spiderId !== best.spiderId && r.dir === best.dir) {
      r.status = "shadowed";
      r.why = "Agreed, but the controller takes one order";
    }
  }

  const name = spider?.name ?? best.spiderId;
  const side = best.dir === 1 ? "Buy" : "Sell";
  pushTape(s, {
    at: barT,
    symbol: best.symbol,
    tone: "take",
    text: `${side} ${best.symbol} from ${name} · ${best.tf}. Pattern starts ${best.origin.toFixed(2)}. Entry ${best.entry.toFixed(2)}, filled ${fill.toFixed(2)}. Scratch ${sl.toFixed(2)}. Bank £${LAW.poundTarget.toFixed(2)} at ${tp.toFixed(2)}.`,
  });
  pushMesh(s, {
    at: barT,
    from: "EA",
    to: "swarm",
    kind: "relay",
    text: `EA took ${side.toLowerCase()} ${best.symbol} from ${name}. Other spiders were told. None of them can send.`,
  });
  finishBallot(best.symbol, best.tf);
}

export interface RehearseOpts {
  only?: string;
  regime?: Regime;
  armed?: boolean;
  tradesToday?: number;
  halted?: boolean;
}

/** Run the real ballot on a finished bar series. Spider memory on `input` is kept. */
export function rehearse(input: DeskState | null, symbol: SymbolId, bars: Bar[], opts: RehearseOpts = {}): DeskState {
  const s = input ? (structuredClone(input) as DeskState) : bare();
  if (!Array.isArray(s.mesh)) s.mesh = [];
  s.positions = [];
  s.feed = "rehearsal";
  s.ballot = null;
  const other: SymbolId = symbol === "XAUUSD" ? "USOil" : "XAUUSD";
  const quiet = symbol === "XAUUSD" ? 75 : SPECS.XAUUSD.anchor;
  s.books[symbol].bars = bars.map((b) => ({ ...b }));
  s.books[symbol].price = bars[bars.length - 1]?.c ?? s.books[symbol].price;
  s.books[symbol].regime = opts.regime ?? "calm";
  s.books[symbol].pending = s.books[symbol].regime;
  s.books[other].bars = bars.map((b) => ({
    t: b.t,
    o: quiet,
    h: quiet + 0.05,
    l: quiet - 0.05,
    c: quiet + (b.t % 2 ? 0.01 : -0.01),
  }));
  s.books[other].price = quiet;
  s.books[other].regime = "calm";
  s.focus = symbol;
  s.barClock = bars[bars.length - 1]?.t ?? s.barClock;
  s.account.armed = opts.armed !== false;
  if (opts.halted) {
    s.account.halted = true;
    s.account.haltReason = s.account.haltReason || "Halted.";
  } else {
    s.account.halted = false;
    s.account.haltKind = null;
    s.account.haltReason = "";
  }
  if (opts.tradesToday !== undefined) s.account.tradesToday = opts.tradesToday;
  if (opts.only) {
    for (const sp of s.spiders) sp.enabled = sp.id === opts.only;
  }
  considerEntries(s);
  return s;
}

/** Push one bar and let the controller manage stops and targets. Does not open a new trade. */
export function markToBar(input: DeskState, symbol: SymbolId, bar: Bar): DeskState {
  const s = structuredClone(input) as DeskState;
  const book = s.books[symbol];
  book.bars.push({ ...bar });
  if (book.bars.length > 420) book.bars.splice(0, book.bars.length - 420);
  book.price = bar.c;
  manageExits(s, symbol);
  return s;
}

/** Empty book used to walk historical bars. Starts at £200. */
export function createReplay(settle: "scalp" | "close"): DeskState {
  const s = bare();
  s.replay = true;
  s.replaySettle = settle;
  s.account.armed = true;
  s.account.cash = 200;
  s.account.peak = 200;
  s.account.dayStart = 200;
  return s;
}

/** One historical bar. Decision and any kill happen before this function returns. */
export function replayBar(s: DeskState, symbol: SymbolId, bar: Bar): void {
  const book = s.books[symbol];
  book.bars.push(bar);
  if (book.bars.length > 240) book.bars.splice(0, book.bars.length - 240);
  book.price = bar.c;
  s.focus = symbol;
  s.barClock = bar.t;
  refreshRegime(book);
  manageExits(s, symbol);
  rollDay(s);
  applyHalt(s);
  if (!s.account.halted) considerEntries(s);
}

export function step(input: DeskState): DeskState {
  if (input.feed === "live") return input;
  const s = structuredClone(input) as DeskState;
  if (!Array.isArray(s.mesh)) s.mesh = [];
  s.barClock += 1;
  for (const symbol of [BOOK] as const) {
    const rnd = takeRng(s, 6);
    pushBar(s.books[symbol], rnd);
    refreshRegime(s.books[symbol]);
    manageExits(s, symbol);
  }
  rollDay(s);
  applyHalt(s);
  considerEntries(s);
  return s;
}

function bare(): DeskState {
  return {
    v: 1,
    rng: 0x5eed1234,
    barClock: 0,
    books: {
      XAUUSD: emptyBook("XAUUSD", 0),
      USOil: emptyBook("USOil", 2),
    },
    spiders: freshSpiders(),
    positions: [],
    journal: [],
    tape: [],
    mesh: [],
    feed: "rehearsal",
    ballot: null,
    focus: BOOK,
    tf: "M15",
    account: {
      cash: 200,
      peak: 200,
      dayKey: 0,
      dayStart: 200,
      dayRealized: 0,
      tradesToday: 0,
      halted: false,
      haltKind: null,
      haltReason: "",
      armed: true,
    },
  };
}

function applyEvolved(s: DeskState) {
  for (const sp of s.spiders) {
    const mem = EVOLVED.spiders[sp.id];
    if (!mem) continue;
    sp.weight = mem.weight;
    sp.enabled = mem.enabled;
  }
}

function buildInitial(): DeskState {
  let s = bare();
  for (let i = 0; i < 260; i++) s = step(s);
  if (s.account.halted && s.account.haltKind === "daily") {
    s = step(s);
    s.account.dayKey = Math.floor(s.barClock / LAW.dayBars) - 1;
    rollDay(s);
  }
  applyEvolved(s);
  return s;
}

const INITIAL: DeskState = buildInitial();

export function getInitial(): DeskState {
  return structuredClone(INITIAL);
}

export function isSavedDesk(x: unknown): x is DeskState {
  if (!x || typeof x !== "object") return false;
  const s = x as DeskState;
  return (
    s.v === 1 &&
    Array.isArray(s.spiders) &&
    s.spiders.length === INITIAL.spiders.length &&
    !!s.books?.XAUUSD?.bars &&
    !!s.books?.USOil?.bars &&
    !!s.account
  );
}

export function normalizeDesk(input: DeskState): DeskState {
  if (!Array.isArray(input.mesh)) input.mesh = [];
  if (input.feed !== "live" && input.feed !== "rehearsal") input.feed = "rehearsal";
  for (const sp of input.spiders) {
    if (!sp.rule) {
      const det = DETECTORS.find((d) => d.id === sp.id);
      if (det) sp.rule = det.rule;
    }
  }
  for (const pos of input.positions) {
    if (typeof pos.origin !== "number") pos.origin = pos.entry;
  }
  return input;
}

export interface LiveTick {
  symbol: SymbolId;
  bid: number;
  ask: number;
  at: number;
}

function bankOrScratch(s: DeskState, symbol: SymbolId, at: number) {
  const book = s.books[symbol];
  const barT = book.bars[book.bars.length - 1]?.t ?? s.barClock;
  if (inLondon(at) === false) {
    for (const p of [...s.positions]) {
      if (p.symbol !== symbol) continue;
      const raw = p.dir === 1 ? book.price - book.spread / 2 : book.price + book.spread / 2;
      closePosition(s, p, keepBook(p.dir, p.entry, raw), "flatten", barT);
    }
    return;
  }
  const bid = book.price - book.spread / 2;
  const ask = book.price + book.spread / 2;
  for (const p of [...s.positions]) {
    if (p.symbol !== symbol) continue;
    const mark = p.dir === 1 ? bid : ask;
    const pnl = (mark - p.entry) * p.dir * p.units;
    if (pnl >= LAW.poundTarget) closePosition(s, p, mark, "tp", barT);
    else if (pnl < 0) closePosition(s, p, p.entry, "sl", barT);
  }
}

function applyTickMutable(s: DeskState, tick: LiveTick) {
  const book = s.books[tick.symbol];
  if (!book) return;
  if (!(tick.bid > 0) || !(tick.ask >= tick.bid)) return;
  const mid = (tick.bid + tick.ask) / 2;
  book.price = mid;
  book.spread = tick.ask - tick.bid;
  const bucket = Math.floor(tick.at / 60000);
  const last = book.bars[book.bars.length - 1];
  const fresh = !last || last.t !== bucket;
  if (fresh) {
    book.bars.push({ t: bucket, o: mid, h: Math.max(tick.bid, tick.ask), l: Math.min(tick.bid, tick.ask), c: mid });
    if (book.bars.length > 420) book.bars.splice(0, book.bars.length - 420);
    refreshRegime(book);
  } else {
    last.h = Math.max(last.h, tick.bid, tick.ask);
    last.l = Math.min(last.l, tick.bid, tick.ask);
    last.c = mid;
  }
  manageExits(s, tick.symbol);
  bankOrScratch(s, tick.symbol, tick.at);
  if (fresh) {
    rollDay(s);
    applyHalt(s);
    considerEntries(s);
  } else {
    applyHalt(s);
  }
}

export function applyLiveTicks(input: DeskState, ticks: LiveTick[]): DeskState {
  const usable = ticks.filter((t) => t.symbol === BOOK && t.bid > 0 && t.ask >= t.bid);
  if (usable.length === 0) return input;
  let s = normalizeDesk(structuredClone(input) as DeskState);
  if (s.feed !== "live") {
    if (s.positions.length) s = flattenAll(s, "Controller flattened rehearsal risk before taking live prices.");
    s.feed = "live";
    (Object.keys(s.books) as SymbolId[]).forEach((id) => {
      s.books[id].bars = [];
    });
    pushTape(s, {
      at: s.barClock,
      symbol: "EA",
      tone: "info",
      text: "Live quotes replaced the rehearsal tape. Spiders read them only through the EA.",
    });
    pushMesh(s, {
      at: s.barClock,
      from: "EA",
      to: "swarm",
      kind: "leash",
      text: "Price source is the venue link. Spiders still cannot send an order.",
    });
  }
  for (const tick of usable) applyTickMutable(s, tick);
  return s;
}

export function resumeRehearsal(input: DeskState): DeskState {
  const s = normalizeDesk(structuredClone(input) as DeskState);
  if (s.feed === "rehearsal") return s;
  s.feed = "rehearsal";
  pushTape(s, {
    at: s.barClock,
    symbol: "EA",
    tone: "info",
    text: "Rehearsal tape resumed from the last price. Fills are not the broker.",
  });
  return s;
}

export function toggleArm(input: DeskState): DeskState {
  const s = structuredClone(input) as DeskState;
  s.account.armed = !s.account.armed;
  pushTape(s, {
    at: s.barClock,
    symbol: "EA",
    tone: "info",
    text: s.account.armed
      ? "Controller armed. It may open when the law allows."
      : "Controller disarmed. Open positions stay managed. No new orders.",
  });
  return s;
}

export function flattenAll(input: DeskState, why = "Flattened. Spiders did not choose the exit. The controller did."): DeskState {
  const s = structuredClone(input) as DeskState;
  if (s.positions.length === 0) {
    pushTape(s, { at: s.barClock, symbol: "EA", tone: "info", text: "Already flat." });
    return s;
  }
  for (const p of [...s.positions]) {
    const book = s.books[p.symbol];
    const raw = p.dir === 1 ? book.price - book.spread / 2 : book.price + book.spread / 2;
    closePosition(s, p, keepBook(p.dir, p.entry, raw), "flatten", book.bars[book.bars.length - 1]?.t ?? s.barClock);
  }
  pushTape(s, {
    at: s.barClock,
    symbol: "EA",
    tone: "info",
    text: why,
  });
  return s;
}

export function resetHalt(input: DeskState): DeskState {
  const s = structuredClone(input) as DeskState;
  if (!s.account.halted || s.account.haltKind !== "drawdown") return s;
  s.account.halted = false;
  s.account.haltKind = null;
  s.account.haltReason = "";
  s.account.peak = equityOf(s);
  pushTape(s, {
    at: s.barClock,
    symbol: "EA",
    tone: "info",
    text: "Drawdown watermark reset by hand. Risk law is unchanged.",
  });
  return s;
}

export function setSpider(input: DeskState, id: string, enabled: boolean): DeskState {
  const s = structuredClone(input) as DeskState;
  const spider = s.spiders.find((sp) => sp.id === id);
  if (!spider || spider.enabled === enabled) return s;
  spider.enabled = enabled;
  pushTape(s, {
    at: s.barClock,
    symbol: "EA",
    tone: "info",
    text: enabled
      ? `${spider.name} returned to the ballot. It still cannot send orders.`
      : `${spider.name} stood down. Open risk, if any, stays with the controller.`,
  });
  return s;
}

export function setFocus(input: DeskState, focus: SymbolId, tf: Tf): DeskState {
  if (input.focus === focus && input.tf === tf) return input;
  const s = structuredClone(input) as DeskState;
  s.focus = focus;
  s.tf = tf;
  return s;
}

export function journalCsv(s: DeskState): string {
  const head = "closed_bar,symbol,side,spider,tf,entry,exit,sl,tp,pnl,reason,note";
  const lines = s.journal.map((t) => {
    const side = t.dir === 1 ? "buy" : "sell";
    const note = `"${t.note.replaceAll('"', "'")}"`;
    return [t.closedAt, t.symbol, side, t.spiderId, t.tf, t.entry, t.exit, t.sl, t.tp, t.pnl.toFixed(2), t.reason, note].join(",");
  });
  return [head, ...lines].join("\n");
}

export function votesCsv(s: DeskState): string {
  const head = "bar,symbol,spider,tf,dir,confidence,score,status,why";
  if (!s.ballot) return head + "\n";
  const lines = s.ballot.rows.map((r) =>
    [s.ballot!.at, s.ballot!.symbol, r.spiderId, s.ballot!.tf, r.dir, r.confidence.toFixed(0), r.score.toFixed(1), r.status, `"${r.why.replaceAll('"', "'")}"`].join(","),
  );
  return [head, ...lines].join("\n");
}

export function spiderName(s: DeskState, id: string): string {
  return s.spiders.find((sp) => sp.id === id)?.name ?? id;
}
