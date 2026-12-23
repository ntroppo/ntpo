import type { ServerProvider } from "@ntpo/contracts";

import { freshWindows, isWindowExhausted, type VerdictWindow } from "./quotaVerdict.ts";
import {
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
  formatDuration,
  limitAccountKeys,
  limitsNotice,
  providersWithLimits,
  sourceAccountName,
  type LimitAccount,
  type LimitOrigin,
  type LimitPool,
  type LimitPoolWindow,
  type LimitPresentations,
} from "./usageLimits.ts";

/** Usage › Limits as people read it: per provider, accounts grouped by where ntpo learned of them. */
export type LimitRowStatus = "ready" | "blocked" | "unknown" | "paused" | "reauth";

export interface LimitBoardRow {
  readonly key: string;
  readonly driver: ServerProvider["driver"];
  readonly name: string | null;
  readonly email: string | undefined;
  readonly plan: string | undefined;
  /** Null for an account that reports no reading, which never joins pooled math. */
  readonly account: LimitAccount | null;
  readonly status: LimitRowStatus;
  /** When every exhausted window has reset; null when a reset time is unknown. */
  readonly releaseAt: number | null;
  readonly note: string | undefined;
  readonly alsoVia: readonly string[];
  /** Counts toward the provider's verdict. */
  readonly active: boolean;
}

export interface LimitBoardGroup {
  readonly key: string;
  readonly kind: LimitOrigin["kind"];
  readonly title: string;
  readonly detail: string | undefined;
  readonly pool: LimitPool | undefined;
  readonly windows: readonly LimitPoolWindow[];
  readonly rows: readonly LimitBoardRow[];
}

export interface LimitBoardSection {
  readonly driver: ServerProvider["driver"];
  readonly verdict: { readonly tone: "ready" | "blocked" | "unknown"; readonly text: string };
  readonly groups: readonly LimitBoardGroup[];
}

const ORIGIN_RANK: Record<LimitOrigin["kind"], number> = { login: 0, proxy: 1 };
const STATUS_RANK: Record<LimitRowStatus, number> = {
  ready: 0,
  blocked: 1,
  unknown: 2,
  paused: 3,
  reauth: 4,
};

function originName(origin: LimitOrigin): string {
  return origin.kind === "login" ? "a direct login" : origin.label;
}

function primaryOrigin(origins: readonly LimitOrigin[]): LimitOrigin {
  return (
    [...origins].sort((left, right) => ORIGIN_RANK[left.kind] - ORIGIN_RANK[right.kind])[0] ?? {
      kind: "login",
    }
  );
}

function groupKey(origin: LimitOrigin, environments: string[]) {
  if (origin.kind === "proxy") return `proxy:${origin.label}`;
  return `login:${[...environments].sort().join("\u0000")}`;
}

/** One time policy for every verdict: stale and passed readings drop out; exhaustion wins. */
function limitRowStatus(
  account: Pick<LimitAccount, "limits" | "state" | "observedAt">,
  now: number,
): Pick<LimitBoardRow, "status" | "releaseAt" | "note"> {
  if (account.state === "paused") return { status: "paused", releaseAt: null, note: undefined };
  if (account.state === "reauth") return { status: "reauth", releaseAt: null, note: undefined };
  const readings = freshWindows<VerdictWindow>(
    [...account.limits.windows, ...(account.limits.availability ?? [])],
    account.limits.checkedAt,
    now,
  );
  const gates = readings.filter((window) => window.scopeModel === undefined);
  const spent = gates.filter((window) => isWindowExhausted(window, now));
  const scoped = readings
    .filter((window) => window.scopeModel !== undefined && isWindowExhausted(window, now))
    .map((window) => (window.scopeModel ?? "").replace(/^family:/, ""));
  const note = scoped.length > 0 ? `${scoped.join(", ")} blocked` : undefined;
  if (spent.length > 0) {
    const resets = spent.map((window) =>
      window.resetsAt === undefined ? Number.NaN : Date.parse(window.resetsAt),
    );
    const known = resets.every(Number.isFinite);
    return { status: "blocked", releaseAt: known ? Math.max(...resets) : null, note };
  }
  const observed = Date.parse(account.observedAt ?? account.limits.checkedAt);
  if (account.state === "exhausted" && now - observed <= STATE_MAX_AGE_MS)
    return { status: "blocked", releaseAt: null, note };
  if (gates.length === 0)
    return { status: "unknown", releaseAt: null, note: note ?? "No current reading" };
  return { status: "ready", releaseAt: null, note };
}

/** Matches quotaVerdict's freshness window for readings. */
const STATE_MAX_AGE_MS = 5 * 60 * 1000;

/** The tightest quota left among the readings that decide the status. */
function headroom(row: LimitBoardRow, now: number) {
  const limits = row.account?.limits;
  if (limits === undefined) return 0;
  return Math.min(
    ...freshWindows(limits.windows, limits.checkedAt, now)
      .filter((window) => window.scopeModel === undefined)
      .map((window) => 100 - window.usedPercent),
  );
}

const compareRows = (now: number) => (left: LimitBoardRow, right: LimitBoardRow) =>
  STATUS_RANK[left.status] - STATUS_RANK[right.status] ||
  (left.status === "ready" ? headroom(right, now) - headroom(left, now) : 0) ||
  (left.status === "blocked"
    ? (left.releaseAt ?? Number.POSITIVE_INFINITY) - (right.releaseAt ?? Number.POSITIVE_INFINITY)
    : 0) ||
  (left.name ?? left.email ?? left.key).localeCompare(right.name ?? right.email ?? right.key);

function limitVerdict(rows: readonly LimitBoardRow[], now: number) {
  const active = rows.filter((row) => row.active);
  const count = (status: LimitRowStatus) => active.filter((row) => row.status === status).length;
  const excluded = rows.filter((row) => row.status === "paused" || row.status === "reauth").length;
  const suffix = excluded > 0 ? ` · ${excluded} paused or signed out` : "";
  const ready = count("ready");
  const blocked = count("blocked");
  const unknown = count("unknown");
  if (active.length === 0) return { tone: "unknown" as const, text: `No active accounts${suffix}` };
  if (ready > 0)
    return { tone: "ready" as const, text: `${ready} of ${active.length} ready${suffix}` };
  const releases = active.flatMap((row) =>
    row.status === "blocked" && row.releaseAt !== null ? [row.releaseAt] : [],
  );
  const parts =
    blocked === active.length
      ? ["All active accounts blocked"]
      : [blocked > 0 ? `${blocked} blocked` : "", unknown > 0 ? `${unknown} no reading` : ""];
  const next =
    releases.length > 0
      ? ` · next frees in ${formatDuration(Math.min(...releases) - now)}`
      : blocked > 0
        ? " · release time unknown"
        : "";
  return {
    tone: blocked > 0 ? ("blocked" as const) : ("unknown" as const),
    text: parts.filter(Boolean).join(" · ") + next + suffix,
  };
}

interface Pending {
  readonly origin: LimitOrigin;
  readonly environments: string[];
  readonly row: LimitBoardRow;
}

function readingRow(account: LimitAccount, now: number): Pending {
  const origins = account.origins ?? [{ kind: "login" as const }];
  const origin = primaryOrigin(origins);
  return {
    origin,
    environments: account.environments.map((environment) => environment.label),
    row: {
      key: account.key,
      driver: account.driver,
      name: account.displayName,
      email: account.email,
      plan: account.plan,
      account,
      ...limitRowStatus(account, now),
      alsoVia: origins.filter((other) => other !== origin).map(originName),
      active: account.aggregated !== false,
    },
  };
}

function noReadingRow(
  base: Omit<LimitBoardRow, "account" | "status" | "releaseAt" | "alsoVia" | "active" | "note">,
  report: { readonly state?: LimitAccount["state"]; readonly observedAt?: string | undefined },
  note: string,
  now: number,
): LimitBoardRow {
  const { state, observedAt } = report;
  const exhausted =
    state === "exhausted" &&
    observedAt !== undefined &&
    now - Date.parse(observedAt) <= STATE_MAX_AGE_MS;
  const status =
    state === "paused"
      ? "paused"
      : state === "reauth"
        ? "reauth"
        : exhausted
          ? "blocked"
          : "unknown";
  return {
    ...base,
    account: null,
    status,
    releaseAt: null,
    note: status === "unknown" ? note : undefined,
    alsoVia: [],
    active: status === "unknown" || status === "blocked",
  };
}

function withoutReadings(presentations: LimitPresentations, now: number) {
  const pending: Pending[] = [];
  // Same identity as collectLimitAccounts: an account with a reading anywhere, or one already
  // listed without one, is not listed again.
  const resolveKey = limitAccountKeys(presentations);
  const known = new Set<string>();
  for (const presentation of presentations.values()) {
    for (const provider of providersWithLimits(presentation.serverConfig?.providers ?? [])) {
      const limits = provider.usageLimits;
      if (limits === undefined || limitsNotice(limits) !== null) continue;
      const key = resolveKey({ ...provider.auth, driver: provider.driver, usageLimits: limits });
      if (key !== null) known.add(key);
    }
    for (const source of presentation.serverConfig?.usageLimitSources ?? []) {
      for (const account of source.accounts) {
        const key = limitsNotice(account.usageLimits) === null ? resolveKey(account) : null;
        if (key !== null) known.add(key);
      }
    }
  }
  const fresh = (key: string | null) => {
    if (key === null) return true;
    if (known.has(key)) return false;
    known.add(key);
    return true;
  };
  const login = (
    environmentLabel: string,
    provider: ServerProvider,
    limits: NonNullable<ServerProvider["usageLimits"]>,
    key: string,
    note: string,
  ) => {
    if (!fresh(resolveKey({ ...provider.auth, driver: provider.driver, usageLimits: limits })))
      return;
    pending.push({
      origin: { kind: "login" },
      environments: [environmentLabel],
      row: noReadingRow(
        {
          key,
          driver: provider.driver,
          name: provider.displayName?.trim() || null,
          email: provider.auth.email,
          plan: provider.auth.label,
        },
        {},
        note,
        now,
      ),
    });
  };
  for (const [environmentId, presentation] of presentations) {
    const label = presentation.entry.target.label;
    for (const provider of providersWithLimits(presentation.serverConfig?.providers ?? [])) {
      const limits = provider.usageLimits;
      if (limits === undefined || limits.unavailable?.reason === "unsupported") continue;
      const notice = limitsNotice(limits);
      if (notice !== null)
        login(label, provider, limits, `${environmentId}:${provider.instanceId}`, notice);
    }
    for (const source of presentation.serverConfig?.usageLimitSources ?? []) {
      for (const account of source.accounts) {
        const notice = limitsNotice(account.usageLimits);
        if (notice === null || !fresh(resolveKey(account))) continue;
        pending.push({
          origin: { kind: "proxy", label: source.label },
          environments: [],
          row: noReadingRow(
            {
              key: `${source.id}:${account.id}`,
              driver: account.driver,
              name: sourceAccountName(account),
              email: account.email,
              plan: account.plan,
            },
            account,
            notice,
            now,
          ),
        });
      }
    }
  }
  return pending;
}

function sourceNotices(presentations: LimitPresentations): string[] {
  const notices = new Set<string>();
  for (const presentation of presentations.values()) {
    const prefix = presentations.size > 1 ? `${presentation.entry.target.label} · ` : "";
    for (const source of presentation.serverConfig?.usageLimitSources ?? []) {
      if (source.error) notices.add(`${prefix}${source.label}: ${source.error}`);
      else if (source.accounts.length === 0)
        notices.add(`${prefix}${source.label}: No accounts reported.`);
    }
  }
  return [...notices];
}

/** The whole Limits view; notices are only what no group or row already shows. */
export function limitBoard(presentations: LimitPresentations, now: number) {
  const accounts = collectLimitAccounts(presentations);
  const pending = withoutReadings(presentations, now);
  const all = [...accounts.map((account) => readingRow(account, now)), ...pending];
  const drivers = [...new Set(all.map((entry) => entry.row.driver))];
  const sections = drivers.map((driver): LimitBoardSection => {
    const groups = new Map<
      string,
      { origin: LimitOrigin; environments: string[]; rows: LimitBoardRow[] }
    >();
    for (const entry of all.filter((candidate) => candidate.row.driver === driver)) {
      const key = groupKey(entry.origin, entry.environments);
      const group = groups.get(key) ?? {
        origin: entry.origin,
        environments: entry.environments,
        rows: [],
      };
      group.rows.push(entry.row);
      groups.set(key, group);
    }
    const built = [...groups].map(([key, group]): LimitBoardGroup => {
      const pool = collectLimitPools(
        group.rows.flatMap((row) => (row.account ? [row.account] : [])),
        now,
      )[0];
      const { origin } = group;
      return {
        key,
        kind: origin.kind,
        title:
          origin.kind === "proxy"
            ? origin.label
            : group.environments.length > 0
              ? `Signed in on ${group.environments.join(", ")}`
              : "Signed in",
        detail: origin.kind === "proxy" ? "CLI Proxy" : undefined,
        pool,
        windows: pool ? displayLimitWindows(pool) : [],
        rows: [...group.rows].sort(compareRows(now)),
      };
    });
    const ordered = [...built].sort(
      (left, right) =>
        ORIGIN_RANK[left.kind] - ORIGIN_RANK[right.kind] || left.title.localeCompare(right.title),
    );
    const rows = ordered.flatMap((group) => group.rows);
    return { driver, verdict: limitVerdict(rows, now), groups: ordered };
  });
  return { sections, notices: sourceNotices(presentations) };
}
