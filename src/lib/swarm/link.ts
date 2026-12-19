/** Loopback linker contract. Paths stay tokens. Secrets never go to the app server. */

import type { SymbolId } from "@/lib/swarm/engine";
import { BOOK } from "@/lib/swarm/book";

export const EA_PORT = 17840;
export const MT4_PORT = 17842;
export const LINK_ORIGIN = "http://127.0.0.1";

export const PATH_TOKENS = [
  { token: "{install}", note: "Folder the linker was started from." },
  { token: "{install}/data", note: "Logins and the link record. Not a fixed drive path." },
  { token: "{metaquotes}", note: "Filled only after a search at install. Not written into source." },
  { token: "{metaquotes}/MQL4/Files", note: "Where the EA reads hive_link.ini and writes quotes." },
] as const;

export interface RouteRow {
  port: number;
  method: string;
  path: string;
  who: string;
  note: string;
}

export const ROUTES: RouteRow[] = [
  { port: EA_PORT, method: "GET", path: "/status", who: "Desk", note: "Health, discovered terminal id, no secrets." },
  { port: EA_PORT, method: "GET", path: "/quotes", who: "Spiders, via the EA", note: "Live bids. Spiders do not open their own socket." },
  { port: EA_PORT, method: "POST", path: "/venues", who: "Desk", note: "Platform logins. Accepted only on loopback." },
  { port: EA_PORT, method: "POST", path: "/intent", who: "EA", note: "An order the controller already allowed. The EA checks the law again." },
  { port: EA_PORT, method: "POST", path: "/mesh", who: "Spiders", note: "Talk. Relayed by the EA. Spiders never bind a port." },
  { port: MT4_PORT, method: "POST", path: "/mesh", who: "MetaTrader", note: "Same relay, so the terminal allow-list can name one host." },
];

export type Environment = "demo" | "live";
export type Execution = "paper" | "ig" | "mt4";

export interface IgDraft {
  environment: Environment;
  apiKey: string;
  identifier: string;
  password: string;
  trade: boolean;
}

export interface TerminalDraft {
  environment: Environment;
  login: string;
  password: string;
  server: string;
  trade: boolean;
}

export interface ExtraDraft {
  name: string;
  environment: Environment;
  login: string;
  password: string;
  server: string;
}

export interface VenueDraft {
  execution: Execution;
  ig: IgDraft;
  mt4: TerminalDraft;
  mt5: TerminalDraft;
  extra: ExtraDraft[];
}

export interface VenueRuntime {
  state: string;
  account: string;
  environment: Environment | "";
  trade: boolean;
  error: string;
}

export interface LinkStatus {
  ok: true;
  install: "{install}";
  metaquotes: {
    mt4: { found: boolean; id: string };
    mt5: { found: boolean; id: string };
  };
  firewall: { ok: boolean; detail: string };
  webRequest: { ok: boolean; detail: string };
  venues: {
    ig: VenueRuntime;
    mt4: VenueRuntime;
    mt5: VenueRuntime;
    extra: { name: string; stored: boolean }[];
  };
  quotesLive: boolean;
  sources: ("ig" | "mt4" | "mt5")[];
  ports: { ea: boolean; mt4: boolean };
}

export interface LiveTick {
  symbol: SymbolId;
  bid: number;
  ask: number;
  at: number;
  source: "ig" | "mt4" | "mt5";
}

export interface LinkMesh {
  at: number;
  from: string;
  to: string;
  kind: string;
  text: string;
}

const PUBLIC_KEY = "hive-venues-public-v1";

export function emptyDraft(): VenueDraft {
  return {
    execution: "paper",
    ig: { environment: "demo", apiKey: "", identifier: "", password: "", trade: false },
    mt4: { environment: "demo", login: "", password: "", server: "", trade: false },
    mt5: { environment: "demo", login: "", password: "", server: "", trade: false },
    extra: [],
  };
}

interface PublicBlob {
  execution: Execution;
  ig: { environment: Environment; identifier: string; trade: boolean };
  mt4: { environment: Environment; login: string; server: string; trade: boolean };
  mt5: { environment: Environment; login: string; server: string; trade: boolean };
  extra: { name: string; environment: Environment; login: string; server: string }[];
}

export function loadPublicDraft(): VenueDraft {
  const draft = emptyDraft();
  try {
    const raw = localStorage.getItem(PUBLIC_KEY);
    if (!raw) return draft;
    const blob = JSON.parse(raw) as PublicBlob;
    if (blob.execution === "ig" || blob.execution === "mt4" || blob.execution === "paper") draft.execution = blob.execution;
    if (blob.ig) {
      draft.ig.environment = blob.ig.environment === "live" ? "live" : "demo";
      draft.ig.identifier = String(blob.ig.identifier ?? "");
      draft.ig.trade = !!blob.ig.trade;
    }
    if (blob.mt4) {
      draft.mt4.environment = blob.mt4.environment === "live" ? "live" : "demo";
      draft.mt4.login = String(blob.mt4.login ?? "");
      draft.mt4.server = String(blob.mt4.server ?? "");
      draft.mt4.trade = !!blob.mt4.trade;
    }
    if (blob.mt5) {
      draft.mt5.environment = blob.mt5.environment === "live" ? "live" : "demo";
      draft.mt5.login = String(blob.mt5.login ?? "");
      draft.mt5.server = String(blob.mt5.server ?? "");
      draft.mt5.trade = !!blob.mt5.trade;
    }
    if (Array.isArray(blob.extra)) {
      draft.extra = blob.extra.slice(0, 8).map((row) => ({
        name: String(row.name ?? ""),
        environment: row.environment === "live" ? "live" : "demo",
        login: String(row.login ?? ""),
        password: "",
        server: String(row.server ?? ""),
      }));
    }
  } catch {
    return emptyDraft();
  }
  return draft;
}

export function savePublicDraft(draft: VenueDraft) {
  const blob: PublicBlob = {
    execution: draft.execution,
    ig: { environment: draft.ig.environment, identifier: draft.ig.identifier, trade: draft.ig.trade },
    mt4: { environment: draft.mt4.environment, login: draft.mt4.login, server: draft.mt4.server, trade: draft.mt4.trade },
    mt5: { environment: draft.mt5.environment, login: draft.mt5.login, server: draft.mt5.server, trade: draft.mt5.trade },
    extra: draft.extra.map((row) => ({
      name: row.name,
      environment: row.environment,
      login: row.login,
      server: row.server,
    })),
  };
  localStorage.setItem(PUBLIC_KEY, JSON.stringify(blob));
}

async function loopback<T>(path: string, init?: RequestInit): Promise<T | null> {
  try {
    const res = await fetch(`${LINK_ORIGIN}:${EA_PORT}${path}`, {
      ...init,
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export function probeStatus(): Promise<LinkStatus | null> {
  return loopback<LinkStatus>("/status");
}

export async function fetchQuotes(): Promise<LiveTick[]> {
  const body = await loopback<{ ticks: LiveTick[] }>("/quotes");
  if (!body || !Array.isArray(body.ticks)) return [];
  return body.ticks.filter(
    (t) =>
      t.symbol === BOOK &&
      Number.isFinite(t.bid) &&
      Number.isFinite(t.ask) &&
      t.ask >= t.bid &&
      t.bid > 0,
  );
}

export function fetchLinkMesh(): Promise<LinkMesh[] | null> {
  return loopback<{ lines: LinkMesh[] }>("/mesh").then((body) => (body && Array.isArray(body.lines) ? body.lines : null));
}

export async function handVenues(draft: VenueDraft, launch?: "mt4" | "mt5"): Promise<{ ok: boolean; detail: string }> {
  try {
    const res = await fetch(`${LINK_ORIGIN}:${EA_PORT}/venues`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...draft, launch: launch ?? "" }),
      signal: AbortSignal.timeout(8000),
    });
    const body = (await res.json().catch(() => null)) as { ok?: boolean; detail?: string } | null;
    if (!res.ok || !body?.ok) {
      return { ok: false, detail: body?.detail || "The linker refused the logins." };
    }
    return { ok: true, detail: body.detail || "Logins are on this computer, in the install data folder." };
  } catch {
    return {
      ok: false,
      detail: "The linker is not running on this computer. Passwords were not stored. They stay in this form until you leave.",
    };
  }
}

export async function postIntent(payload: {
  symbol: SymbolId;
  dir: -1 | 1;
  sl: number;
  tp: number;
  score: number;
  spider: string;
  venue: "ig" | "mt4";
}): Promise<{ accepted: boolean; reason: string } | null> {
  try {
    const res = await fetch(`${LINK_ORIGIN}:${EA_PORT}/intent`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(4000),
    });
    const body = (await res.json().catch(() => null)) as { accepted?: boolean; reason?: string } | null;
    if (!body) return null;
    return { accepted: !!body.accepted, reason: body.reason || (body.accepted ? "Sent to the EA." : "Refused.") };
  } catch {
    return null;
  }
}
