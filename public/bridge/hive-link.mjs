/**
 * Hive linker. Run this from the install folder on the machine that has MetaTrader.
 * Every path is resolved from this folder, the process environment, or a search.
 * Nothing in this file names a user directory.
 */
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const BOOK = "XAUUSD";
const EA_PORT = 17840;
const MT4_PORT = 17842;
const here = path.dirname(fileURLToPath(import.meta.url));

function dataRoot() {
  const norm = here.replaceAll("\\", "/");
  if (norm.includes("/public/bridge")) return path.resolve(here, "..", "..", "hive-data");
  return path.join(here, "data");
}

function ensureData() {
  fs.mkdirSync(dataRoot(), { recursive: true });
}

function venuesPath() {
  return path.join(dataRoot(), "venues.json");
}

function readVenues() {
  try {
    return JSON.parse(fs.readFileSync(venuesPath(), "utf8"));
  } catch {
    return { ig: {}, mt4: {}, mt5: {}, extra: [] };
  }
}

function writeJson(file, value) {
  ensureData();
  fs.writeFileSync(file, JSON.stringify(value, null, 2), { mode: 0o600 });
}

function mask(value) {
  const s = String(value || "");
  if (!s) return "";
  if (s.length <= 4) return "••••";
  return `${s.slice(0, 2)}•••${s.slice(-2)}`;
}

function findTerminals() {
  const hits = [];
  const seen = new Set();
  const queue = [];
  const pushDir = (dir) => {
    if (!dir || seen.has(dir)) return;
    seen.add(dir);
    queue.push(dir);
  };

  let walk = here;
  for (let i = 0; i < 6; i++) {
    pushDir(walk);
    pushDir(path.join(walk, "MetaQuotes", "Terminal"));
    const parent = path.dirname(walk);
    if (parent === walk) break;
    walk = parent;
  }
  for (const key of ["APPDATA", "LOCALAPPDATA"]) {
    if (!process.env[key]) continue;
    const term = path.join(process.env[key], "MetaQuotes", "Terminal");
    pushDir(term);
    if (!fs.existsSync(term)) continue;
    try {
      for (const name of fs.readdirSync(term)) pushDir(path.join(term, name));
    } catch {
      /* unreadable seed */
    }
  }

  const found = [];
  for (const dir of queue) {
    if (!fs.existsSync(dir)) continue;
    let kind = "";
    if (fs.existsSync(path.join(dir, "MQL4"))) kind = "mt4";
    else if (fs.existsSync(path.join(dir, "MQL5"))) kind = "mt5";
    if (!kind) continue;
    const id = path.basename(dir);
    if (hits.find((h) => h.dataPath === dir)) continue;
    hits.push({ kind, id, dataPath: dir });
    found.push(dir);
  }
  return hits;
}

function findTerminalExe(kind) {
  const exes = kind === "mt4" ? ["terminal.exe"] : ["terminal64.exe", "terminal.exe"];
  const roots = [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.ProgramW6432].filter(Boolean);
  for (const root of roots) {
    let names = [];
    try {
      names = fs.readdirSync(root);
    } catch {
      continue;
    }
    for (const name of names) {
      if (!/metatrader/i.test(name)) continue;
      for (const exe of exes) {
        const candidate = path.join(root, name, exe);
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  }
  return "";
}

function authorizeFirewall() {
  if (process.platform !== "win32") {
    return { ok: true, detail: "Loopback only. This is not Windows, so no firewall rule was required." };
  }
  const notes = [];
  let ok = true;
  for (const [name, port] of [
    ["Hive EA command", EA_PORT],
    ["Hive MT4 route", MT4_PORT],
  ]) {
    const probe = spawnSync("netsh", ["advfirewall", "firewall", "show", "rule", `name=${name}`], { encoding: "utf8" });
    const shown = `${probe.stdout || ""} ${probe.stderr || ""}`;
    if (probe.status === 0 && /localport/i.test(shown)) {
      notes.push(`${name} already allowed.`);
      continue;
    }
    const added = spawnSync(
      "netsh",
      [
        "advfirewall",
        "firewall",
        "add",
        "rule",
        `name=${name}`,
        "dir=in",
        "action=allow",
        "protocol=TCP",
        `localport=${port}`,
        "remoteip=127.0.0.1",
      ],
      { encoding: "utf8" },
    );
    const text = `${added.stdout || ""} ${added.stderr || ""}`.trim();
    if (added.status === 0 || /already exists/i.test(text)) notes.push(`${name} allowed on loopback.`);
    else {
      ok = false;
      notes.push(`${name} was not added. Run the linker as administrator if you want the rule written. ${text.slice(0, 120)}`);
    }
  }
  return { ok, detail: notes.join(" ") };
}

function patchWebRequest(dataPath) {
  const url = `http://127.0.0.1:${MT4_PORT}`;
  const ini = path.join(dataPath, "config", "common.ini");
  if (!fs.existsSync(ini)) return { ok: false, detail: "Terminal config has no common.ini yet." };
  try {
    const buf = fs.readFileSync(ini);
    const utf16 = buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe;
    let text = utf16 ? buf.slice(2).toString("utf16le") : buf.toString("utf8");
    if (!/\[Experts\]/i.test(text)) {
      text += `\r\n[Experts]\r\nWebRequest=1\r\nWebRequestUrl=${url}\r\n`;
    } else if (/WebRequestUrl=/i.test(text)) {
      text = text.replace(/WebRequest=\d+/i, "WebRequest=1");
      text = text.replace(/WebRequestUrl=(.*)/i, (_m, rest) => {
        if (String(rest).includes(url)) return `WebRequestUrl=${rest}`;
        return `WebRequestUrl=${String(rest).trim()};${url}`;
      });
    } else {
      text = text.replace(/\[Experts\]/i, `[Experts]\r\nWebRequest=1\r\nWebRequestUrl=${url}`);
    }
    const out = utf16 ? Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, "utf16le")]) : Buffer.from(text);
    fs.writeFileSync(ini, out);
    return { ok: true, detail: `Allowed ${url}. Restart MetaTrader if it was already open.` };
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message : "Could not edit the terminal allow-list." };
  }
}

function writeLinkIni(terminals, venues) {
  const login = String(venues.mt4?.login || "").trim();
  const body = [`Host=http://127.0.0.1:${MT4_PORT}`, `ExpectedLogin=${/^\d+$/.test(login) ? login : "0"}`, ""].join("\r\n");
  for (const term of terminals) {
    if (term.kind !== "mt4") continue;
    const folder = path.join(term.dataPath, "MQL4", "Files");
    try {
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(path.join(folder, "hive_link.ini"), body);
    } catch {
      /* terminal folder not writable */
    }
  }
}

function canon(symbol) {
  const s = String(symbol || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!s) return "";
  if (s.includes("XAU") || s === "GOLD") return "XAUUSD";
  if (s.includes("OIL") || s === "WTI" || s === "XTIUSD" || s === "CL") return "USOil";
  return "";
}

function asMs(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return Date.now();
  return n < 1e12 ? n * 1000 : n;
}

function readQuoteFile(file, source) {
  if (!fs.existsSync(file)) return [];
  let text = "";
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return [];
  }
  const ticks = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const [sym, time, bid, ask] = line.split(",").map((cell) => cell.trim().replace(/^"|"$/g, ""));
    const symbol = canon(sym);
    const b = Number(bid);
    const a = Number(ask);
    if (!symbol || !(b > 0) || !(a >= b)) continue;
    ticks.push({ symbol, bid: b, ask: a, at: asMs(time), source });
  }
  return ticks;
}

const GOLD_EPICS = ["CS.D.CFDGOLD.CFD.IP", "CS.D.IN_GOLD.MFI.IP", "IX.D.GOLD.IFM.IP"];
const OIL_EPICS = ["CC.D.CL.UMP.IP", "CS.D.USCGC.TODAY.IP"];

const runtime = {
  terminals: [],
  firewall: { ok: false, detail: "" },
  webRequest: { ok: false, detail: "MetaQuotes has not been linked yet." },
  ig: { cst: "", token: "", error: "", epics: { XAUUSD: "", USOil: "" } },
  ticks: [],
  mesh: [],
  ports: { ea: false, mt4: false },
};

function venueState(kind) {
  const venues = readVenues();
  const row = venues[kind] || {};
  if (kind === "ig") {
    const has = !!(row.apiKey && row.identifier && row.password);
    let state = "empty";
    if (runtime.ig.cst) state = "signed-in";
    else if (runtime.ig.error) state = "rejected";
    else if (has) state = "saved";
    return {
      state,
      account: mask(row.identifier),
      environment: row.environment === "live" ? "live" : row.environment === "demo" ? "demo" : "",
      trade: !!row.trade,
      error: runtime.ig.error || "",
    };
  }
  const has = !!(row.login && row.password && row.server);
  const term = runtime.terminals.find((t) => t.kind === kind);
  const fresh = runtime.ticks.some((t) => t.source === kind && Date.now() - t.at < 20000);
  let state = "empty";
  if (fresh) state = "live";
  else if (term && has) state = "linked";
  else if (term) state = "terminal-found";
  else if (has) state = "saved";
  return {
    state,
    account: mask(row.login),
    environment: row.environment === "live" ? "live" : row.environment === "demo" ? "demo" : "",
    trade: !!row.trade,
    error: "",
  };
}

function statusBody() {
  const mt4 = runtime.terminals.find((t) => t.kind === "mt4");
  const mt5 = runtime.terminals.find((t) => t.kind === "mt5");
  const venues = readVenues();
  const sources = [...new Set(runtime.ticks.filter((t) => Date.now() - t.at < 20000).map((t) => t.source))];
  return {
    ok: true,
    install: "{install}",
    metaquotes: {
      mt4: { found: !!mt4, id: mt4 ? mt4.id : "" },
      mt5: { found: !!mt5, id: mt5 ? mt5.id : "" },
    },
    firewall: runtime.firewall,
    webRequest: runtime.webRequest,
    venues: {
      ig: venueState("ig"),
      mt4: venueState("mt4"),
      mt5: venueState("mt5"),
      extra: Array.isArray(venues.extra) ? venues.extra.map((row) => ({ name: String(row.name || "Platform"), stored: !!(row.login && row.password) })) : [],
    },
    quotesLive: sources.length > 0,
    sources,
    ports: runtime.ports,
  };
}

function mergeSecret(prev, next, key) {
  if (next && String(next).length) return String(next);
  return prev ? String(prev) : "";
}

function envOf(value) {
  return value === "live" ? "live" : "demo";
}

function applyVenues(body) {
  const prev = readVenues();
  const next = {
    ig: {
      environment: envOf(body.ig?.environment),
      apiKey: mergeSecret(prev.ig?.apiKey, body.ig?.apiKey, "apiKey"),
      identifier: String(body.ig?.identifier || prev.ig?.identifier || ""),
      password: mergeSecret(prev.ig?.password, body.ig?.password, "password"),
      trade: !!body.ig?.trade,
    },
    mt4: {
      environment: envOf(body.mt4?.environment),
      login: String(body.mt4?.login || ""),
      password: mergeSecret(prev.mt4?.password, body.mt4?.password, "password"),
      server: String(body.mt4?.server || ""),
      trade: !!body.mt4?.trade,
    },
    mt5: {
      environment: envOf(body.mt5?.environment),
      login: String(body.mt5?.login || ""),
      password: mergeSecret(prev.mt5?.password, body.mt5?.password, "password"),
      server: String(body.mt5?.server || ""),
      trade: !!body.mt5?.trade,
    },
    extra: Array.isArray(body.extra)
      ? body.extra.slice(0, 8).map((row, i) => {
          const before = Array.isArray(prev.extra) ? prev.extra[i] : {};
          return {
            name: String(row.name || "Platform").slice(0, 40),
            environment: envOf(row.environment),
            login: String(row.login || ""),
            password: mergeSecret(before?.password, row.password, "password"),
            server: String(row.server || "").slice(0, 120),
          };
        })
      : prev.extra || [],
  };
  writeJson(venuesPath(), next);
  writeLinkIni(runtime.terminals, next);
  return next;
}

function launchTerminal(kind, creds) {
  if (!creds.login || !creds.password || !creds.server) {
    return { ok: false, detail: "Login, password, and server are all required before the terminal can be signed in." };
  }
  const exe = findTerminalExe(kind);
  if (!exe) return { ok: false, detail: "The terminal program was not found. The data folder can still be linked without it." };
  const iniPath = path.join(dataRoot(), `${kind}-start.ini`);
  const text = `[Common]\r\nLogin=${creds.login}\r\nPassword=${creds.password}\r\nServer=${creds.server}\r\n`;
  fs.writeFileSync(iniPath, text, { mode: 0o600 });
  const child = spawn(exe, [`/config:${iniPath}`], { detached: true, stdio: "ignore" });
  child.unref();
  return { ok: true, detail: "Terminal was started from the discovered install. The password file stays in the linker data folder." };
}

async function igLogin() {
  const row = readVenues().ig || {};
  runtime.ig.error = "";
  if (!row.apiKey || !row.identifier || !row.password) {
    runtime.ig.cst = "";
    runtime.ig.token = "";
    return;
  }
  const host = row.environment === "live" ? "https://api.ig.com/gateway/deal" : "https://demo-api.ig.com/gateway/deal";
  try {
    const res = await fetch(`${host}/session`, {
      method: "POST",
      headers: {
        "X-IG-API-KEY": row.apiKey,
        "Content-Type": "application/json",
        Accept: "application/json; charset=UTF-8",
        Version: "2",
      },
      body: JSON.stringify({ identifier: row.identifier, password: row.password }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      runtime.ig.cst = "";
      runtime.ig.token = "";
      runtime.ig.error = `IG refused the login (${res.status}).`;
      return;
    }
    runtime.ig.cst = res.headers.get("cst") || "";
    runtime.ig.token = res.headers.get("x-security-token") || "";
    runtime.ig.host = host;
    if (!runtime.ig.cst || !runtime.ig.token) runtime.ig.error = "IG signed in without a session token.";
  } catch {
    runtime.ig.cst = "";
    runtime.ig.token = "";
    runtime.ig.error = "IG could not be reached.";
  }
}

async function igPrice(epic) {
  const res = await fetch(`${runtime.ig.host}/markets/${encodeURIComponent(epic)}`, {
    headers: {
      "X-IG-API-KEY": readVenues().ig.apiKey,
      CST: runtime.ig.cst,
      "X-SECURITY-TOKEN": runtime.ig.token,
      Accept: "application/json; charset=UTF-8",
      Version: "3",
    },
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 401) {
    runtime.ig.cst = "";
    return null;
  }
  if (!res.ok) return null;
  const body = await res.json();
  const bid = Number(body?.snapshot?.bid);
  const ask = Number(body?.snapshot?.offer);
  if (!(bid > 0) || !(ask >= bid)) return null;
  return { bid, ask, min: Number(body?.dealingRules?.minDealSize?.value) || 1 };
}

async function pollIg() {
  if (!runtime.ig.cst) {
    await igLogin();
    if (!runtime.ig.cst) return;
  }
  const next = runtime.ticks.filter((t) => t.source !== "ig");
  const list = BOOK === "USOil" ? OIL_EPICS : GOLD_EPICS;
  const symbol = BOOK;
  const preferred = runtime.ig.epics[symbol] ? [runtime.ig.epics[symbol], ...list] : list;
    for (const epic of preferred) {
      try {
        const quote = await igPrice(epic);
        if (!quote) continue;
        runtime.ig.epics[symbol] = epic;
        next.push({ symbol, bid: quote.bid, ask: quote.ask, at: Date.now(), source: "ig", min: quote.min });
        break;
      } catch {
        /* try the next epic */
      }
    }
  runtime.ticks = [...next.filter((t) => t.source !== "ig"), ...next.filter((t) => t.source === "ig")].slice(-12);
}

function pollFiles() {
  const fresh = [];
  for (const term of runtime.terminals) {
    const folder = term.kind === "mt4" ? "MQL4" : "MQL5";
    const file = path.join(term.dataPath, folder, "Files", "hive_quote.csv");
    fresh.push(...readQuoteFile(file, term.kind).filter((tick) => tick.symbol === BOOK));
  }
  const rest = runtime.ticks.filter((t) => t.source === "ig");
  runtime.ticks = [...rest, ...fresh].slice(-12);
}

function writeOrderFile(order) {
  const line = [order.symbol, order.dir, order.sl, order.tp, order.score, order.spider].join(",");
  let wrote = false;
  for (const term of runtime.terminals) {
    if (term.kind !== "mt4") continue;
    const file = path.join(term.dataPath, "MQL4", "Files", "hive_order.csv");
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, line);
      wrote = true;
    } catch {
      /* not writable */
    }
  }
  return wrote;
}

async function sendIg(order) {
  const row = readVenues().ig || {};
  if (!row.trade) return { accepted: false, reason: "Send is off for IG." };
  if (row.environment === "live" && !row.trade) return { accepted: false, reason: "IG live send is off." };
  if (!runtime.ig.cst) await igLogin();
  if (!runtime.ig.cst) return { accepted: false, reason: runtime.ig.error || "IG is not signed in." };
  const epic = runtime.ig.epics[order.symbol];
  if (!epic) return { accepted: false, reason: "IG has no live price for that book yet." };
  const direction = order.dir > 0 ? "BUY" : "SELL";
  const tick = runtime.ticks.find((t) => t.symbol === order.symbol && t.source === "ig");
  const size = tick?.min > 0 ? tick.min : 1;
  try {
    const res = await fetch(`${runtime.ig.host}/positions/otc`, {
      method: "POST",
      headers: {
        "X-IG-API-KEY": row.apiKey,
        CST: runtime.ig.cst,
        "X-SECURITY-TOKEN": runtime.ig.token,
        "Content-Type": "application/json",
        Accept: "application/json; charset=UTF-8",
        Version: "2",
      },
      body: JSON.stringify({
        epic,
        expiry: "-",
        direction,
        size,
        orderType: "MARKET",
        guaranteedStop: false,
        forceOpen: true,
        stopLevel: Number(order.sl),
        limitLevel: Number(order.tp),
        currencyCode: "USD",
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      let code = "";
      try {
        const err = await res.json();
        code = String(err?.errorCode || "");
      } catch {
        code = "";
      }
      return { accepted: false, reason: `IG did not take the order${code ? ` (${code})` : ""}.` };
    }
    return { accepted: true, reason: "IG accepted the order. The EA sized it to the venue minimum, stop and target unchanged." };
  } catch {
    return { accepted: false, reason: "IG could not be reached for the order." };
  }
}

function send(res, code, body) {
  const raw = JSON.stringify(body);
  res.writeHead(code, {
    "content-type": "application/json; charset=utf-8",
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type",
    "access-control-allow-private-network": "true",
    "cache-control": "no-store",
  });
  res.end(raw);
}

function loopback(req) {
  const address = req.socket.remoteAddress || "";
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 65536) {
        reject(new Error("too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function handle(req, res) {
  if (!loopback(req)) {
    send(res, 403, { ok: false, detail: "This linker only talks to the same computer." });
    return;
  }
  if (req.method === "OPTIONS") {
    send(res, 204, {});
    return;
  }
  const url = new URL(req.url || "/", "http://127.0.0.1");
  if (req.method === "GET" && url.pathname === "/status") {
    send(res, 200, statusBody());
    return;
  }
  if (req.method === "GET" && url.pathname === "/quotes") {
    send(res, 200, {
      ticks: runtime.ticks.map(({ symbol, bid, ask, at, source }) => ({ symbol, bid, ask, at, source })),
    });
    return;
  }
  if (req.method === "GET" && url.pathname === "/mesh") {
    send(res, 200, { lines: runtime.mesh });
    return;
  }
  if (req.method === "POST" && url.pathname === "/mesh") {
    try {
      const body = JSON.parse(await readBody(req));
      const text = String(body.text || "").slice(0, 280);
      if (text) {
        runtime.mesh.unshift({
          at: Date.now(),
          from: String(body.from || "spider").slice(0, 40),
          to: String(body.to || "EA").slice(0, 40),
          kind: String(body.kind || "observe").slice(0, 20),
          text,
        });
        runtime.mesh = runtime.mesh.slice(0, 40);
      }
      send(res, 200, { ok: true });
    } catch {
      send(res, 400, { ok: false, detail: "Mesh message was not readable." });
    }
    return;
  }
  if (req.method === "POST" && url.pathname === "/venues") {
    try {
      const body = JSON.parse(await readBody(req));
      const saved = applyVenues(body);
      let detail = "Logins are in the install data folder. They were not sent anywhere else.";
      if (body.launch === "mt4") {
        const launched = launchTerminal("mt4", saved.mt4);
        detail = launched.detail;
      } else if (body.launch === "mt5") {
        const launched = launchTerminal("mt5", saved.mt5);
        detail = launched.detail;
      }
      runtime.ig.error = "";
      void igLogin();
      send(res, 200, { ok: true, detail });
    } catch {
      send(res, 400, { ok: false, detail: "Those login details could not be read." });
    }
    return;
  }
  if (req.method === "POST" && url.pathname === "/intent") {
    try {
      const body = JSON.parse(await readBody(req));
      const symbol = canon(body.symbol);
      const dir = Number(body.dir);
      const sl = Number(body.sl);
      const tp = Number(body.tp);
      if (!symbol || (dir !== 1 && dir !== -1) || !(sl > 0) || !(tp > 0)) {
        send(res, 200, { accepted: false, reason: "The EA refused an incomplete order." });
        return;
      }
      const order = { symbol, dir, sl, tp, score: Number(body.score) || 0, spider: String(body.spider || "ea").slice(0, 40) };
      if (body.venue === "ig") {
        const result = await sendIg(order);
        send(res, 200, result);
        return;
      }
      if (body.venue === "mt4") {
        const venues = readVenues();
        if (!venues.mt4?.trade) {
          send(res, 200, { accepted: false, reason: "Send is off for MetaTrader 4." });
          return;
        }
        const wrote = writeOrderFile(order);
        send(res, 200, wrote
          ? { accepted: true, reason: "Handed to the EA file in MQL4/Files. The EA will send it only if the law still holds." }
          : { accepted: false, reason: "MetaQuotes Files folder was not writable." });
        return;
      }
      send(res, 200, { accepted: false, reason: "Execution is paper. Nothing was sent." });
    } catch {
      send(res, 400, { accepted: false, reason: "Order intent was not readable." });
    }
    return;
  }
  send(res, 404, { ok: false, detail: "No such route." });
}

function listen(port, flag) {
  const server = http.createServer((req, res) => {
    void handle(req, res);
  });
  server.on("error", () => {
    runtime.ports[flag] = false;
  });
  server.listen(port, "127.0.0.1", () => {
    runtime.ports[flag] = true;
  });
  return server;
}

function boot() {
  runtime.terminals = findTerminals();
  runtime.firewall = authorizeFirewall();
  const patches = runtime.terminals.filter((t) => t.kind === "mt4").map((t) => patchWebRequest(t.dataPath));
  if (!runtime.terminals.length) runtime.webRequest = { ok: false, detail: "No MetaQuotes terminal data folder was found from this install." };
  else if (!patches.length) runtime.webRequest = { ok: false, detail: "A terminal was found, but it is not MT4, so the WebRequest list was left alone." };
  else runtime.webRequest = patches.some((p) => p.ok)
    ? { ok: true, detail: patches.map((p) => p.detail).join(" ") }
    : { ok: false, detail: patches.map((p) => p.detail).join(" ") };
  writeLinkIni(runtime.terminals, readVenues());
  const summary = {
    mt4: runtime.terminals.filter((t) => t.kind === "mt4").map((t) => t.id),
    mt5: runtime.terminals.filter((t) => t.kind === "mt5").map((t) => t.id),
    firewall: runtime.firewall.ok,
    webRequest: runtime.webRequest.ok,
  };
  if (process.argv.includes("--check")) {
    console.log(JSON.stringify(summary));
    return;
  }
  listen(EA_PORT, "ea");
  listen(MT4_PORT, "mt4");
  setInterval(() => {
    try {
      pollFiles();
    } catch {
      /* keep the loop */
    }
  }, 1000);
  setInterval(() => {
    void pollIg();
  }, 5000);
  void pollIg();
  console.log(`Hive linker watching on 127.0.0.1:${EA_PORT} and :${MT4_PORT}`);
}

boot();
