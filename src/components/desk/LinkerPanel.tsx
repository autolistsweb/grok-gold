import { Download } from "lucide-react";
import { PATH_TOKENS, ROUTES, type LinkStatus } from "@/lib/swarm/link";

export function LinkerPanel({ status }: { status: LinkStatus | null }) {
  return (
    <section className="mx-auto grid max-w-3xl gap-4 px-4 py-4">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">Install and routes</h2>
        <p className="mt-1 text-sm text-muted">
          Run the linker on the computer where MetaTrader is installed. It searches for MetaQuotes from the install folder,
          writes the link next to itself, and binds the routes on loopback. Source does not contain a fixed folder.
        </p>
      </div>

      <div className="rounded-md border border-line bg-surface p-3">
        <h3 className="text-sm font-medium">{status ? "Linker is on this computer" : "Linker is not reachable"}</h3>
        <dl className="mt-3 grid gap-2 text-sm">
          <Row k="MetaTrader 4" v={status?.metaquotes.mt4.found ? `Linked \u00b7 ${status.metaquotes.mt4.id}` : "Not found yet"} />
          <Row k="MetaTrader 5" v={status?.metaquotes.mt5.found ? `Linked \u00b7 ${status.metaquotes.mt5.id}` : "Not found yet"} />
          <Row k="Firewall" v={status ? status.firewall.detail : "Waiting for the linker."} />
          <Row k="Terminal allow-list" v={status ? status.webRequest.detail : "The linker edits this when it finds a terminal."} />
          <Row k="Command port" v={status?.ports.ea ? "Bound on loopback" : "Not bound"} />
          <Row k="MetaTrader port" v={status?.ports.mt4 ? "Bound on loopback" : "Not bound"} />
        </dl>
      </div>

      <div className="rounded-md border border-line bg-surface p-3">
        <h3 className="text-sm font-medium">Paths</h3>
        <ul className="mt-2 grid gap-2">
          {PATH_TOKENS.map((row) => (
            <li key={row.token} className="text-sm">
              <span className="font-mono text-xs">{row.token}</span>
              <span className="text-muted"> \u00b7 {row.note}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="rounded-md border border-line bg-surface p-3">
        <h3 className="text-sm font-medium">Routes the linker opens</h3>
        <p className="mt-1 text-xs text-muted">Spiders do not listen. They dial the EA. The EA is the only process that binds.</p>
        <ul className="mt-3 grid gap-2">
          {ROUTES.map((route) => (
            <li key={`${route.port}${route.path}${route.who}`} className="border-b border-line pb-2 text-sm">
              <span className="font-mono text-xs">
                {route.method} :{route.port}
                {route.path}
              </span>
              <span className="text-muted"> \u00b7 {route.who}. {route.note}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="flex flex-wrap gap-2">
        <a href="/bridge/hive-link.mjs" download className="inline-flex h-11 items-center gap-2 rounded-sm border border-line bg-surface px-3 text-sm">
          <Download className="size-4" aria-hidden="true" />
          Linker
        </a>
        <a href="/bridge/install-hive.ps1" download className="inline-flex h-11 items-center gap-2 rounded-sm border border-line bg-surface px-3 text-sm">
          <Download className="size-4" aria-hidden="true" />
          Windows install
        </a>
        <a href="/bridge/install-hive.sh" download className="inline-flex h-11 items-center gap-2 rounded-sm border border-line bg-surface px-3 text-sm">
          <Download className="size-4" aria-hidden="true" />
          Shell install
        </a>
        <a href="/ea/SwarmController.mq4" download className="inline-flex h-11 items-center gap-2 rounded-sm border border-line bg-surface px-3 text-sm">
          <Download className="size-4" aria-hidden="true" />
          EA source
        </a>
      </div>
      <p className="text-xs text-muted">
        Put the three linker files in one folder and start the install script. Drop the EA into the Experts folder the linker finds,
        then compile it. Allow WebRequest for the MetaTrader port if the terminal was open during the search.
      </p>
    </section>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="grid gap-1 border-b border-line pb-2 sm:grid-cols-[9rem_minmax(0,1fr)]">
      <dt className="text-muted">{k}</dt>
      <dd>{v}</dd>
    </div>
  );
}
