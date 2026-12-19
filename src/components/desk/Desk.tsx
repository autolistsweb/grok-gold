import { useEffect, useRef, useState } from "react";
import { Download, Pause, Play, Shield } from "lucide-react";
import { LinkerPanel } from "@/components/desk/LinkerPanel";
import { VenuesPanel } from "@/components/desk/VenuesPanel";
import {
  LAW,
  SPECS,
  TFS,
  applyLiveTicks,
  drawdownOf,
  equityOf,
  flattenAll,
  getInitial,
  isSavedDesk,
  journalCsv,
  money,
  normalizeDesk,
  px,
  resetHalt,
  resumeRehearsal,
  seriesFor,
  setFocus,
  setSpider,
  spiderName,
  step,
  toggleArm,
  unrealizedOf,
  votesCsv,
  type BallotRow,
  type Bar,
  type DeskState,
  type Family,
  type MeshLine,
  type Position,
  type Regime,
  type SymbolId,
  type Tf,
} from "@/lib/swarm/engine";
import { BOOK } from "@/lib/swarm/book";
import { EVOLVED } from "@/lib/swarm/evolved";
import {
  emptyDraft,
  fetchLinkMesh,
  fetchQuotes,
  handVenues,
  loadPublicDraft,
  postIntent,
  probeStatus,
  savePublicDraft,
  type LinkMesh,
  type LinkStatus,
  type VenueDraft,
} from "@/lib/swarm/link";

const STORE_KEY = "hive-controller-v1";

type View = "book" | "venues" | "linker" | "mesh";

function feedLabel(feed: DeskState["feed"], link: LinkStatus | null) {
  if (feed !== "live") return "Rehearsal tape";
  const sources = link?.sources ?? [];
  const mt = sources.includes("mt4") || sources.includes("mt5");
  if (sources.includes("ig") && mt) return "Live · IG + MetaTrader";
  if (sources.includes("ig")) return "Live · IG";
  if (mt) return "Live · MetaTrader";
  return "Live quotes";
}

function regimeCopy(r: Regime): string {
  if (r === "freefall") return "Free-fall";
  if (r === "nervous") return "Nervous";
  if (r === "ranging") return "Ranging";
  return "Calm";
}

function regimeTone(r: Regime): string {
  if (r === "freefall") return "text-down";
  if (r === "nervous") return "text-warn";
  return "text-muted";
}

function sideWord(dir: number): string {
  if (dir > 0) return "Buy";
  if (dir < 0) return "Sell";
  return "Veto";
}

function downloadText(name: string, text: string) {
  const blob = new Blob([text], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function Desk() {
  const [desk, setDesk] = useState<DeskState>(getInitial);
  const [ready, setReady] = useState(false);
  const [running, setRunning] = useState(true);
  const [speed, setSpeed] = useState<1 | 2 | 4>(1);
  const [family, setFamily] = useState<"all" | Family>("all");
  const [readsOnly, setReadsOnly] = useState(false);
  const [view, setView] = useState<View>("book");
  const [link, setLink] = useState<LinkStatus | null>(null);
  const [draft, setDraft] = useState<VenueDraft>(emptyDraft);
  const [notice, setNotice] = useState("");
  const [relay, setRelay] = useState("");
  const [holdLive, setHoldLive] = useState(false);
  const [terminalMesh, setTerminalMesh] = useState<LinkMesh[]>([]);
  const primed = useRef(false);
  const known = useRef<Set<string>>(new Set());
  const linked = useRef(false);

  useEffect(() => {
    linked.current = !!link;
  }, [link]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (isSavedDesk(parsed)) setDesk(normalizeDesk(parsed));
      }
    } catch {
      /* keep the seeded book */
    }
    setDraft(loadPublicDraft());
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready || !running) return;
    const ms = speed === 1 ? 120 : speed === 2 ? 60 : 30;
    const id = window.setInterval(() => setDesk((d) => step(d)), ms);
    return () => window.clearInterval(id);
  }, [ready, running, speed]);

  useEffect(() => {
    if (!ready || desk.barClock % 10 !== 0) return;
    localStorage.setItem(STORE_KEY, JSON.stringify(desk));
  }, [desk, ready]);

  useEffect(() => {
    if (!ready) return;
    if (view === "book" && !linked.current) return;
    let stop = false;
    const pull = async () => {
      const next = await probeStatus();
      if (stop) return;
      setLink(next);
      if (!next) return;
      const lines = await fetchLinkMesh();
      if (!stop && lines) setTerminalMesh(lines);
      if (!next.quotesLive || holdLive) return;
      const ticks = await fetchQuotes();
      if (!stop && ticks.length) setDesk((d) => applyLiveTicks(d, ticks));
    };
    void pull();
    const id = window.setInterval(() => void pull(), 500);
    return () => {
      stop = true;
      window.clearInterval(id);
    };
  }, [ready, holdLive, view]);

  useEffect(() => {
    if (!ready) return;
    if (!primed.current) {
      for (const position of desk.positions) known.current.add(position.id);
      primed.current = true;
      return;
    }
    if (draft.execution === "paper" || !desk.account.armed || !link) return;
    const venue = draft.execution;
    if (!link.venues[venue].trade) return;
    for (const position of desk.positions) {
      if (known.current.has(position.id)) continue;
      known.current.add(position.id);
      void postIntent({
        symbol: position.symbol,
        dir: position.dir,
        sl: position.sl,
        tp: position.tp,
        score: position.score,
        spider: position.spiderId,
        venue,
      }).then((result) => {
        if (result) setRelay(result.reason);
      });
    }
  }, [ready, desk.positions, desk.account.armed, draft.execution, link]);

  async function saveLogins(launch?: "mt4" | "mt5") {
    savePublicDraft(draft);
    const result = await handVenues(draft, launch);
    setNotice(result.detail);
    if (!result.ok) return;
    setDraft({
      ...draft,
      ig: { ...draft.ig, password: "", apiKey: "" },
      mt4: { ...draft.mt4, password: "" },
      mt5: { ...draft.mt5, password: "" },
      extra: draft.extra.map((row) => ({ ...row, password: "" })),
    });
    setLink(await probeStatus());
  }

  const eq = equityOf(desk);
  const dd = drawdownOf(desk);
  const openPnl = unrealizedOf(desk);
  const day = desk.account.dayRealized + openPnl;
  const book = desk.books[desk.focus];
  const bars = seriesFor(book, desk.tf, true).slice(-80);
  const spiders = desk.spiders.filter((sp) => (family === "all" || sp.family === family) && (!readsOnly || sp.last));
  const withRead = desk.spiders.filter((sp) => sp.last).length;
  const picture = pictureOf(desk);

  return (
    <main className="min-h-dvh bg-bg text-fg">
      <header className="border-b border-line px-4 py-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <div className="mr-auto flex items-center gap-3">
            <span className="grid size-11 place-items-center rounded-md border border-line bg-surface text-fg">
              <Shield className="size-5" aria-hidden="true" />
            </span>
            <div>
              <div className="text-xs font-medium tracking-wide text-muted">{SPECS[BOOK].label}</div>
              <h1 className="text-lg font-semibold leading-tight tracking-tight">Controller</h1>
            </div>
            <span className="rounded-sm border border-line px-2 py-1 text-xs font-medium text-muted">
              {feedLabel(desk.feed, link)}
            </span>
          </div>
          <Metric label="Equity" value={money(eq)} />
          <Metric label="Day" value={money(day)} tone={day >= 0 ? "up" : "down"} />
          <Metric label="Aim" value={`£${LAW.dayTarget}`} />
          <Metric label="Open" value={money(openPnl)} tone={openPnl >= 0 ? "up" : "down"} />
          <Metric label="Positions" value={String(desk.positions.length)} />
          <Metric label="Drawdown" value={`${(dd * 100).toFixed(1)}%`} tone={dd >= 0.1 ? "down" : "flat"} />
          <Metric label="Session" value={`${desk.account.tradesToday}/${LAW.maxTradesPerDay}`} />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setDesk((d) => toggleArm(d))}
              className="h-11 rounded-sm bg-accent px-3 text-sm font-medium text-accent-fg"
            >
              {desk.account.armed ? "Disarm" : "Arm"}
            </button>
            <button
              type="button"
              onClick={() => setRunning((v) => !v)}
              className="inline-flex h-11 items-center gap-2 rounded-sm border border-line bg-surface px-3 text-sm font-medium"
            >
              {running ? <Pause className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
              {running ? "Hold tape" : "Run tape"}
            </button>
            <button
              type="button"
              onClick={() => setDesk((d) => flattenAll(d))}
              className="h-11 rounded-sm border border-line bg-surface px-3 text-sm font-medium"
            >
              Flatten
            </button>
            {desk.feed === "live" && (
              <button
                type="button"
                onClick={() => {
                  setHoldLive(true);
                  setDesk((d) => resumeRehearsal(d));
                }}
                className="h-11 rounded-sm border border-line bg-surface px-3 text-sm font-medium"
              >
                Rehearsal
              </button>
            )}
            {holdLive && (
              <button type="button" onClick={() => setHoldLive(false)} className="h-11 rounded-sm border border-line bg-surface px-3 text-sm font-medium">
                Take live quotes
              </button>
            )}
          </div>
        </div>
        {desk.account.halted && (
          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-md border border-line bg-surface px-3 py-2 text-sm">
            <span className="font-medium text-down">Halted</span>
            <span className="text-muted">{desk.account.haltReason}</span>
            {desk.account.haltKind === "drawdown" && (
              <button
                type="button"
                onClick={() => setDesk((d) => resetHalt(d))}
                className="h-11 rounded-sm border border-line px-3 text-sm font-medium"
              >
                Reset watermark
              </button>
            )}
          </div>
        )}
      </header>
      {EVOLVED.asOf && (
        <p className="border-b border-line px-4 py-2 text-xs text-muted">{EVOLVED.blurb}</p>
      )}

      <nav className="flex gap-2 overflow-x-auto border-b border-line px-4 py-2">
        {(
          [
            ["book", "Book"],
            ["venues", "Logins"],
            ["linker", "Linker"],
            ["mesh", "Swarm"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setView(id)}
            className={
              "h-11 shrink-0 rounded-sm border px-3 text-sm " +
              (view === id ? "border-accent bg-accent text-accent-fg" : "border-line bg-surface")
            }
          >
            {label}
          </button>
        ))}
      </nav>
      {relay && <p className="border-b border-line px-4 py-2 text-sm text-muted">{relay}</p>}

      {view === "venues" && <VenuesPanel draft={draft} setDraft={setDraft} status={link} notice={notice} onSave={(launch) => void saveLogins(launch)} />}
      {view === "linker" && <LinkerPanel status={link} />}
      {view === "mesh" && <MeshBoard desk={desk} terminal={terminalMesh} />}

      {view === "book" && (
      <>
      <div className="desk-grid">
        <aside className="desk-panel flex flex-col gap-4 p-4">
          <div>
            <h2 className="text-xs font-medium tracking-wide text-muted">Chart</h2>
            <div className="mt-2 grid gap-2">
              {([BOOK] as SymbolId[]).map((id) => {
                const b = desk.books[id];
                const active = desk.focus === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setDesk((d) => setFocus(d, id, d.tf))}
                    className={
                      "rounded-md border px-3 py-3 text-left " +
                      (active ? "border-accent bg-surface-2" : "border-line bg-surface")
                    }
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-medium">{SPECS[id].label}</span>
                      <span className="font-mono text-sm tabular-nums">{px(id, b.price)}</span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-xs text-muted">
                      <span>{id}</span>
                      <span className={regimeTone(b.regime)}>{regimeCopy(b.regime)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <h2 className="text-xs font-medium tracking-wide text-muted">Timeframe</h2>
            <div className="mt-2 flex flex-wrap gap-2">
              {TFS.map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setDesk((d) => setFocus(d, d.focus, tf))}
                  className={
                    "h-11 min-w-11 rounded-sm border px-2 font-mono text-xs " +
                    (desk.tf === tf ? "border-accent bg-accent text-accent-fg" : "border-line bg-surface text-fg")
                  }
                >
                  {tf}
                </button>
              ))}
            </div>
          </div>
          <div className="rounded-md border border-line bg-surface p-3">
            <h2 className="text-sm font-medium">Controller law</h2>
            <p className="mt-1 text-sm text-muted">
              Spiders vote. Only this EA opens, sizes, stops, or flattens. They cannot raise these caps.
            </p>
            <ul className="mt-3 grid gap-1 font-mono text-xs text-muted tabular-nums">
              <li>£1 a scalp, closed flat if it is not green</li>
              <li>Stop opening after £100 is banked today</li>
              <li>Scratch if price goes against the fill</li>
              <li>Out within a minute if it has not paid</li>
              <li>London 08:00–16:30, Monday to Friday</li>
              <li>As many as the pounds can carry</li>
              <li>3% daily loss lock</li>
              <li>15% drawdown halt</li>
              <li>Gold and US oil only</li>
            </ul>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => downloadText("hive-journal.csv", journalCsv(desk))}
              className="inline-flex h-11 items-center gap-2 rounded-sm border border-line px-3 text-sm"
            >
              <Download className="size-4" aria-hidden="true" />
              Journal
            </button>
            <button
              type="button"
              onClick={() => downloadText("swarm_votes.csv", votesCsv(desk))}
              className="inline-flex h-11 items-center gap-2 rounded-sm border border-line px-3 text-sm"
            >
              <Download className="size-4" aria-hidden="true" />
              Votes
            </button>
            <a
              href="/ea/SwarmController.mq4"
              download
              className="inline-flex h-11 items-center gap-2 rounded-sm border border-line px-3 text-sm"
            >
              <Download className="size-4" aria-hidden="true" />
              EA source
            </a>
          </div>
        </aside>

        <section className="desk-panel panel-chart flex flex-col gap-3 p-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-sm font-medium">
                {SPECS[desk.focus].label}
                <span className="ml-2 font-mono text-xs text-muted">{desk.tf}</span>
              </h2>
              <p className="text-xs text-muted">
                Spread {px(desk.focus, book.spread)} · bar {desk.barClock}
                {desk.feed === "live" ? " · venue prices" : " · rehearsal"}
                {running ? "" : " · tape held"}
              </p>
            </div>
            <div className="flex gap-2">
              {([1, 2, 4] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setSpeed(n)}
                  className={
                    "h-11 min-w-11 rounded-sm border px-2 font-mono text-xs " +
                    (speed === n ? "border-accent bg-surface-2" : "border-line")
                  }
                >
                  {n}×
                </button>
              ))}
            </div>
          </div>
          <CandleChart bars={bars} symbol={desk.focus} positions={desk.positions} />
          <p className="text-sm">
            <span className="text-muted">On this picture · </span>
            {picture ?? "No spider has a claim on this book yet."}
          </p>
          <div>
            <h3 className="text-xs font-medium tracking-wide text-muted">Open risk</h3>
            {desk.positions.length === 0 ? (
              <p className="mt-2 text-sm text-muted">Flat. The controller has nothing on.</p>
            ) : (
              <ul className="mt-2 grid gap-2">
                {desk.positions.map((p) => (
                  <PositionCard key={p.id} desk={desk} position={p} />
                ))}
              </ul>
            )}
          </div>
        </section>

        <aside className="desk-panel flex flex-col gap-4 p-4">
          <div>
            <h2 className="text-xs font-medium tracking-wide text-muted">Last ballot</h2>
            {desk.ballot ? (
              <div className="mt-2">
                <p className="text-xs text-muted">
                  {desk.ballot.symbol} · {desk.ballot.tf} · bar {desk.ballot.at}
                </p>
                <ul className="mt-2 grid gap-2">
                  {desk.ballot.rows.map((row, i) => (
                    <BallotLine key={`${row.spiderId}-${row.status}-${i}`} desk={desk} row={row} />
                  ))}
                </ul>
              </div>
            ) : (
              <p className="mt-2 text-sm text-muted">No ballot yet.</p>
            )}
          </div>
          <div>
            <h2 className="text-xs font-medium tracking-wide text-muted">Controller tape</h2>
            <ul className="mt-2 grid max-h-80 gap-2 overflow-auto">
              {desk.tape.length === 0 && <li className="text-sm text-muted">Quiet.</li>}
              {desk.tape.map((line) => (
                <li key={line.id} className="border-b border-line pb-2 text-sm">
                  <span className={line.tone === "take" ? "text-up" : line.tone === "halt" || line.tone === "block" ? "text-down" : "text-muted"}>
                    {line.symbol === "EA" ? "EA" : line.symbol}
                  </span>
                  <span className="text-muted"> · {line.text}</span>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>

      <section className="border-t border-line">
        <div className="flex flex-wrap items-center gap-2 px-4 py-3">
          <h2 className="mr-auto text-sm font-medium">Spiders</h2>
          <span className="text-xs text-muted">
            {desk.spiders.length} spiders · {withRead} with a read
          </span>
          <button
            type="button"
            onClick={() => setReadsOnly((v) => !v)}
            className={"h-11 rounded-sm border px-3 text-sm " + (readsOnly ? "border-accent bg-surface-2" : "border-line")}
          >
            With a read
          </button>
          {(
            [
              ["all", "All"],
              ["candle", "Candles"],
              ["smc", "SMC"],
              ["structure", "Structure"],
              ["momentum", "Momentum"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFamily(id)}
              className={
                "h-11 rounded-sm border px-3 text-sm " +
                (family === id ? "border-accent bg-surface-2" : "border-line")
              }
            >
              {label}
            </button>
          ))}
        </div>
        <div className="spider-scroll px-4 pb-4">
          <div className="grid gap-px overflow-hidden rounded-md border border-line bg-line">
            {spiders.map((sp) => {
              const last = sp.last;
              return (
                <div key={sp.id} id={`spider-${sp.id}`} className="grid items-center gap-3 bg-bg px-3 py-2 sm:grid-cols-[auto_minmax(0,1.4fr)_7rem_5rem_6rem]">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={sp.enabled}
                    aria-label={sp.enabled ? `Stand down ${sp.name}` : `Restore ${sp.name}`}
                    onClick={() => setDesk((d) => setSpider(d, sp.id, !sp.enabled))}
                    className="grid h-11 w-14 shrink-0 place-items-center"
                  >
                    <span
                      className={
                        "relative h-7 w-12 rounded-full border " +
                        (sp.enabled ? "border-accent bg-surface-2" : "border-line bg-surface")
                      }
                    >
                      <span
                        className={
                          "absolute top-0.5 size-5 rounded-full " +
                          (sp.enabled ? "right-0.5 bg-accent" : "left-0.5 bg-subtle")
                        }
                      />
                    </span>
                  </button>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{sp.name}</div>
                    <div className="truncate text-xs text-muted">{sp.rule}</div>
                    <div className="truncate text-xs text-muted">
                      {sp.family === "smc" ? "SMC" : sp.family === "candle" ? "Candle" : sp.family === "momentum" ? "Momentum" : "Structure"}
                      {last ? ` · ${last.tf} ${last.dir === 0 ? "veto" : sideWord(last.dir)} ${last.confidence.toFixed(0)}` : " · quiet"}
                      {last?.taken ? " · taken" : ""}
                    </div>
                  </div>
                  <div className="font-mono text-xs tabular-nums text-muted">fit {sp.weight.toFixed(2)}</div>
                  <div className="font-mono text-xs tabular-nums text-muted">
                    {sp.wins}-{sp.losses}
                  </div>
                  <div className={"font-mono text-xs tabular-nums " + (sp.pnl >= 0 ? "text-up" : "text-down")}>
                    {sp.taken ? money(sp.pnl) : "—"}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        <p className="px-4 pb-6 text-xs text-muted">
          Fit is that spider's own memory. A winning close raises it, a losing close cuts it, and it stays between 0.42 and 1.7.
          The controller still places the only order. A stood-down spider stays off the ballot. Passwords are not stored in this book.
          {desk.feed === "live" ? " Prices are from the linker." : " This tape is a rehearsal until a venue links."}
        </p>
      </section>
      </>
      )}
    </main>
  );
}

function pictureOf(desk: DeskState): string | null {
  const pos = desk.positions.find((p) => p.symbol === desk.focus);
  if (pos) {
    const side = pos.dir > 0 ? "Buy" : "Sell";
    return `${spiderName(desk, pos.spiderId)} · ${side} · ${pos.note}`;
  }
  if (desk.ballot && desk.ballot.symbol === desk.focus && desk.ballot.rows.length) {
    const row = desk.ballot.rows.find((r) => r.status === "taken" || r.status === "veto") ?? desk.ballot.rows[0];
    const sp = desk.spiders.find((s) => s.id === row.spiderId);
    const side = row.dir > 0 ? "Buy" : row.dir < 0 ? "Sell" : "Veto";
    return `${sp?.name ?? row.spiderId} · ${side} · ${sp?.rule ?? row.why}`;
  }
  return null;
}

function MeshBoard({ desk, terminal }: { desk: DeskState; terminal: LinkMesh[] }) {
  return (
    <section className="mx-auto grid max-w-3xl gap-4 px-4 py-4">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">Swarm talk</h2>
        <p className="mt-1 text-sm text-muted">
          Every line is filed with the EA. A spider may dissent from another spider. Neither can open a port or send an order.
        </p>
      </div>
      <MeshList title="On this book" lines={desk.mesh} empty="Quiet. The spiders have not filed a vote." />
      <MeshList
        title="From the terminal"
        lines={terminal.map((line, index) => ({
          id: `term-${line.at}-${index}`,
          at: line.at,
          from: line.from,
          to: line.to,
          kind: line.kind === "dissent" || line.kind === "leash" || line.kind === "relay" ? line.kind : "observe",
          text: line.text,
        }))}
        empty={terminal.length ? "" : "No terminal messages. The linker relays them when the EA is posting."}
      />
    </section>
  );
}

function MeshList({ title, lines, empty }: { title: string; lines: MeshLine[]; empty: string }) {
  return (
    <div>
      <h3 className="text-xs font-medium tracking-wide text-muted">{title}</h3>
      {lines.length === 0 ? (
        <p className="mt-2 text-sm text-muted">{empty}</p>
      ) : (
        <ul className="mt-2 grid gap-2">
          {lines.map((line) => (
            <li key={line.id} className="rounded-sm border border-line bg-surface px-3 py-2">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-sm">
                  {line.from} → {line.to}
                </span>
                <span
                  className={
                    "font-mono text-xs " +
                    (line.kind === "dissent" || line.kind === "leash" ? "text-down" : line.kind === "relay" ? "text-up" : "text-muted")
                  }
                >
                  {line.kind}
                </span>
              </div>
              <p className="text-sm text-muted">{line.text}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Metric({ label, value, tone = "flat" }: { label: string; value: string; tone?: "up" | "down" | "flat" }) {
  const color = tone === "up" ? "text-up" : tone === "down" ? "text-down" : "text-fg";
  return (
    <div className="min-w-20">
      <div className="text-xs text-muted">{label}</div>
      <div className={"font-mono text-sm tabular-nums " + color}>{value}</div>
    </div>
  );
}

function BallotLine({ desk, row }: { desk: DeskState; row: BallotRow }) {
  const tone =
    row.status === "taken" ? "text-up" : row.status === "veto" || row.status === "silenced" ? "text-down" : "text-muted";
  return (
    <li className="rounded-sm border border-line bg-surface px-2 py-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm">{spiderName(desk, row.spiderId)}</span>
        <span className={"font-mono text-xs " + tone}>{row.status}</span>
      </div>
      <p className="text-xs text-muted">
        {sideWord(row.dir)} · score {row.score.toFixed(0)} · {row.why}
      </p>
    </li>
  );
}

function PositionCard({ desk, position }: { desk: DeskState; position: Position }) {
  const mid = desk.books[position.symbol].price;
  const spread = desk.books[position.symbol].spread;
  const mark = position.dir === 1 ? mid - spread / 2 : mid + spread / 2;
  const pnl = (mark - position.entry) * position.dir * position.units;
  return (
    <li className="grid gap-3 rounded-md border border-line bg-surface p-3 sm:grid-cols-[5.5rem_minmax(0,1fr)]">
      <MiniBars bars={position.context} dir={position.dir} />
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-sm font-medium">
            {position.dir === 1 ? "Long" : "Short"} {position.symbol}
          </span>
          <span className={"font-mono text-sm tabular-nums " + (pnl >= 0 ? "text-up" : "text-down")}>{money(pnl)}</span>
        </div>
        <p className="mt-1 text-xs text-muted">
          {spiderName(desk, position.spiderId)} · {position.tf} · scratch {money(position.riskUsd)}
        </p>
        <p className="mt-1 font-mono text-xs tabular-nums text-muted">
          Pattern starts {px(position.symbol, position.origin)} · in {px(position.symbol, position.entry)} · stop{" "}
          {px(position.symbol, position.sl)} · target {px(position.symbol, position.tp)}
        </p>
        <p className="mt-1 text-xs text-muted">{position.note}</p>
      </div>
    </li>
  );
}

function MiniBars({ bars, dir }: { bars: Bar[]; dir: number }) {
  return (
    <svg viewBox="0 0 88 56" className="h-14 w-full rounded-sm bg-bg" role="img" aria-label="Pattern the controller used">
      <CandleGlyph bars={bars} width={88} height={56} pad={4} />
      <text x="6" y="12" className="fill-subtle" fontSize="8">
        {dir > 0 ? "LONG" : "SHORT"}
      </text>
    </svg>
  );
}

function CandleChart({
  bars,
  symbol,
  positions,
}: {
  bars: Bar[];
  symbol: SymbolId;
  positions: Position[];
}) {
  if (bars.length < 2) {
    return <p className="text-sm text-muted">Waiting for bars.</p>;
  }
  const width = 720;
  const height = 320;
  const padL = 8;
  const padR = 68;
  const padT = 12;
  const padB = 16;
  const mine = positions.filter((p) => p.symbol === symbol);
  let lo = Infinity;
  let hi = -Infinity;
  for (const b of bars) {
    lo = Math.min(lo, b.l);
    hi = Math.max(hi, b.h);
  }
  for (const p of mine) {
    lo = Math.min(lo, p.sl, p.tp, p.entry, p.origin);
    hi = Math.max(hi, p.sl, p.tp, p.entry, p.origin);
  }
  const span = hi - lo || 1;
  lo -= span * 0.08;
  hi += span * 0.08;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const y = (v: number) => padT + ((hi - v) / (hi - lo)) * plotH;
  const guides = [hi, (hi + lo) / 2, lo];

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-80 w-full rounded-md border border-line bg-surface lg:h-96">
      {guides.map((g) => (
        <g key={g}>
          <line x1={padL} x2={width - padR} y1={y(g)} y2={y(g)} className="stroke-line" strokeWidth="1" />
          <text x={width - padR + 6} y={y(g) + 3} className="fill-subtle" fontSize="10">
            {px(symbol, g)}
          </text>
        </g>
      ))}
      {mine.map((p) => (
        <g key={p.id}>
          <line x1={padL} x2={width - padR} y1={y(p.sl)} y2={y(p.sl)} className="stroke-down" strokeDasharray="4 3" />
          <line x1={padL} x2={width - padR} y1={y(p.tp)} y2={y(p.tp)} className="stroke-up" strokeDasharray="4 3" />
          <line x1={padL} x2={width - padR} y1={y(p.entry)} y2={y(p.entry)} className="stroke-muted" strokeDasharray="2 3" />
          <line x1={padL} x2={width - padR} y1={y(p.origin)} y2={y(p.origin)} className="stroke-line" strokeDasharray="1 4" />
        </g>
      ))}
      <CandleGlyph bars={bars} width={plotW} height={plotH} pad={0} originX={padL} originY={padT} lo={lo} hi={hi} />
    </svg>
  );
}

function CandleGlyph({
  bars,
  width,
  height,
  pad,
  originX = 0,
  originY = 0,
  lo,
  hi,
}: {
  bars: Bar[];
  width: number;
  height: number;
  pad: number;
  originX?: number;
  originY?: number;
  lo?: number;
  hi?: number;
}) {
  let min = lo ?? Infinity;
  let max = hi ?? -Infinity;
  if (lo === undefined || hi === undefined) {
    for (const b of bars) {
      min = Math.min(min, b.l);
      max = Math.max(max, b.h);
    }
    const span = max - min || 1;
    min -= span * 0.15;
    max += span * 0.28;
  }
  const innerW = width - pad * 2;
  const innerH = height - pad * 2;
  const slot = innerW / Math.max(bars.length, 1);
  const y = (v: number) => originY + pad + ((max - v) / (max - min || 1)) * innerH;
  return (
    <g>
      {bars.map((b, i) => {
        const x = originX + pad + i * slot + slot / 2;
        const bull = b.c >= b.o;
        const top = y(Math.max(b.o, b.c));
        const bot = y(Math.min(b.o, b.c));
        const body = Math.max(1, bot - top);
        const cw = Math.max(1.5, slot * 0.58);
        return (
          <g key={b.t + "-" + i}>
            <line
              x1={x}
              x2={x}
              y1={y(b.h)}
              y2={y(b.l)}
              className={bull ? "stroke-up" : "stroke-down"}
              strokeWidth="1"
            />
            <rect
              x={x - cw / 2}
              y={top}
              width={cw}
              height={body}
              className={bull ? "fill-up" : "fill-down"}
            />
          </g>
        );
      })}
    </g>
  );
}
