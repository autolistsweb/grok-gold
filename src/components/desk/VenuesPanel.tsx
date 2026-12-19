import type { Environment, ExtraDraft, LinkStatus, VenueDraft } from "@/lib/swarm/link";

const PRESETS = ["OANDA", "cTrader", "IBKR"];

export function VenuesPanel({
  draft,
  setDraft,
  status,
  notice,
  onSave,
}: {
  draft: VenueDraft;
  setDraft: (next: VenueDraft) => void;
  status: LinkStatus | null;
  notice: string;
  onSave: (launch?: "mt4" | "mt5") => void;
}) {
  return (
    <section className="mx-auto grid max-w-3xl gap-4 px-4 py-4">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">Platform logins</h2>
        <p className="mt-1 text-sm text-muted">
          The EA signs in from this computer. Spiders receive prices only after the EA has them. Passwords are posted to the
          loopback linker and stored in the install data folder. They are not kept in the saved book.
        </p>
      </div>

      <div className="rounded-md border border-line bg-surface p-3">
        <h3 className="text-sm font-medium">Where the EA may send</h3>
        <div className="mt-2 flex flex-wrap gap-2">
          {(
            [
              ["paper", "Paper only"],
              ["mt4", "MetaTrader 4"],
              ["ig", "IG"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setDraft({ ...draft, execution: id })}
              className={
                "h-11 rounded-sm border px-3 text-sm " +
                (draft.execution === id ? "border-accent bg-accent text-accent-fg" : "border-line bg-bg")
              }
            >
              {label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted">
          Paper never leaves this desk. MetaTrader and IG still need Send switched on, and the EA checks the law again before an order.
        </p>
      </div>

      <article className="rounded-md border border-line bg-surface p-3">
        <header className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-sm font-medium">IG</h3>
          <StatusText status={status} id="ig" />
        </header>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <EnvField
            value={draft.ig.environment}
            onChange={(environment) => setDraft({ ...draft, ig: { ...draft.ig, environment } })}
          />
          <Field label="Username" value={draft.ig.identifier} autoComplete="username" onChange={(identifier) => setDraft({ ...draft, ig: { ...draft.ig, identifier } })} />
          <Field label="API key" value={draft.ig.apiKey} secret onChange={(apiKey) => setDraft({ ...draft, ig: { ...draft.ig, apiKey } })} />
          <Field label="Password" value={draft.ig.password} secret autoComplete="current-password" onChange={(password) => setDraft({ ...draft, ig: { ...draft.ig, password } })} />
        </div>
        <SendRow
          on={draft.ig.trade}
          live={draft.ig.environment === "live"}
          onChange={(trade) => setDraft({ ...draft, ig: { ...draft.ig, trade } })}
        />
      </article>

      <TerminalCard
        title="MetaTrader 4"
        which="mt4"
        row={draft.mt4}
        status={status}
        onChange={(mt4) => setDraft({ ...draft, mt4 })}
        onLaunch={() => onSave("mt4")}
      />
      <TerminalCard
        title="MetaTrader 5"
        which="mt5"
        row={draft.mt5}
        status={status}
        onChange={(mt5) => setDraft({ ...draft, mt5 })}
        onLaunch={() => onSave("mt5")}
      />

      <article className="rounded-md border border-line bg-surface p-3">
        <h3 className="text-sm font-medium">Other platforms</h3>
        <p className="mt-1 text-xs text-muted">
          Stored for the EA on this machine. This linker signs in to IG and reads MetaTrader quote files. Other logins stay sealed until a route exists.
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {PRESETS.map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => {
                const row: ExtraDraft = { name, environment: "demo", login: "", password: "", server: "" };
                setDraft({ ...draft, extra: [...draft.extra, row].slice(0, 8) });
              }}
              className="h-11 rounded-sm border border-line bg-bg px-3 text-sm"
            >
              Add {name}
            </button>
          ))}
        </div>
        <div className="mt-3 grid gap-3">
          {draft.extra.map((row, index) => (
            <div key={`${row.name}-${index}`} className="grid gap-3 rounded-sm border border-line p-3 sm:grid-cols-2">
              <Field label="Platform" value={row.name} onChange={(name) => updateExtra(draft, setDraft, index, { name })} />
              <EnvField value={row.environment} onChange={(environment) => updateExtra(draft, setDraft, index, { environment })} />
              <Field label="Login" value={row.login} autoComplete="username" onChange={(login) => updateExtra(draft, setDraft, index, { login })} />
              <Field label="Password" value={row.password} secret onChange={(password) => updateExtra(draft, setDraft, index, { password })} />
              <Field label="Server or host" value={row.server} onChange={(server) => updateExtra(draft, setDraft, index, { server })} />
              <button
                type="button"
                onClick={() => setDraft({ ...draft, extra: draft.extra.filter((_, i) => i !== index) })}
                className="h-11 rounded-sm border border-line px-3 text-sm"
              >
                Remove
              </button>
              {status?.venues.extra[index]?.stored && <p className="text-xs text-muted">Password stored on this computer.</p>}
            </div>
          ))}
        </div>
      </article>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => onSave()} className="h-11 rounded-sm bg-accent px-3 text-sm font-medium text-accent-fg">
          Save logins to this computer
        </button>
        {notice && <p className="text-sm text-muted">{notice}</p>}
      </div>
    </section>
  );
}

function TerminalCard({
  title,
  which,
  row,
  status,
  onChange,
  onLaunch,
}: {
  title: string;
  which: "mt4" | "mt5";
  row: VenueDraft["mt4"];
  status: LinkStatus | null;
  onChange: (row: VenueDraft["mt4"]) => void;
  onLaunch: () => void;
}) {
  return (
    <article className="rounded-md border border-line bg-surface p-3">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-medium">{title}</h3>
        <StatusText status={status} id={which} />
      </header>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <EnvField value={row.environment} onChange={(environment) => onChange({ ...row, environment })} />
        <Field label="Login" value={row.login} autoComplete="username" onChange={(login) => onChange({ ...row, login })} />
        <Field label="Password" value={row.password} secret autoComplete="current-password" onChange={(password) => onChange({ ...row, password })} />
        <Field label="Server" value={row.server} onChange={(server) => onChange({ ...row, server })} />
      </div>
      <SendRow on={row.trade} live={row.environment === "live"} onChange={(trade) => onChange({ ...row, trade })} />
      <button type="button" onClick={onLaunch} className="mt-3 h-11 rounded-sm border border-line bg-bg px-3 text-sm">
        Sign this terminal in
      </button>
    </article>
  );
}

function StatusText({ status, id }: { status: LinkStatus | null; id: "ig" | "mt4" | "mt5" }) {
  if (!status) return <span className="text-xs text-muted">Linker not running</span>;
  const row = status.venues[id];
  const label = row.error ? row.error : pretty(row.state);
  return <span className="text-xs text-muted">{label}{row.account ? ` · ${row.account}` : ""}</span>;
}

function pretty(state: string) {
  if (state === "signed-in") return "Signed in";
  if (state === "live") return "Live prices";
  if (state === "linked") return "Terminal linked";
  if (state === "terminal-found") return "Terminal found";
  if (state === "saved") return "Login stored";
  if (state === "rejected") return "Login refused";
  if (state === "empty") return "No login yet";
  return state;
}

function EnvField({ value, onChange }: { value: Environment; onChange: (value: Environment) => void }) {
  return (
    <label className="grid gap-1 text-xs text-muted">
      Account
      <select
        value={value}
        onChange={(event) => onChange(event.target.value === "live" ? "live" : "demo")}
        className="h-11 rounded-sm border border-line bg-bg px-3 text-sm text-fg"
      >
        <option value="demo">Demo</option>
        <option value="live">Live</option>
      </select>
    </label>
  );
}

function Field({
  label,
  value,
  onChange,
  secret,
  autoComplete,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  secret?: boolean;
  autoComplete?: string;
}) {
  return (
    <label className="grid gap-1 text-xs text-muted">
      {label}
      <input
        type={secret ? "password" : "text"}
        value={value}
        autoComplete={autoComplete}
        onChange={(event) => onChange(event.target.value)}
        className="h-11 rounded-sm border border-line bg-bg px-3 text-sm text-fg"
      />
    </label>
  );
}

function SendRow({ on, live, onChange }: { on: boolean; live: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-3">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        onClick={() => onChange(!on)}
        className="grid h-11 w-14 place-items-center"
      >
        <span className={"relative h-7 w-12 rounded-full border " + (on ? "border-accent bg-surface-2" : "border-line bg-bg")}>
          <span className={"absolute top-0.5 size-5 rounded-full " + (on ? "right-0.5 bg-accent" : "left-0.5 bg-subtle")} />
        </span>
      </button>
      <span className="text-sm">EA may send</span>
      {on && live && <span className="text-xs text-warn">Live account. Orders can be real.</span>}
    </div>
  );
}

function updateExtra(
  draft: VenueDraft,
  setDraft: (next: VenueDraft) => void,
  index: number,
  patch: Partial<VenueDraft["extra"][number]>,
) {
  setDraft({
    ...draft,
    extra: draft.extra.map((row, i) => (i === index ? { ...row, ...patch } : row)),
  });
}
