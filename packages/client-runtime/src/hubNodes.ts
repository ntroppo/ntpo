import {
  type EnvironmentId,
  type HubNode,
  type HubNodeMachineClass,
  type HubNodeRoute,
  type HubNodesRemoveInput,
} from "@ntpo/contracts";

export function hubNodeStatusLabel(status: HubNode["status"]): string {
  return { online: "Online", offline: "Offline", unknown: "Not checked" }[status];
}

export function hubNodeLastSeenLabel(
  lastSeenAt: string | null,
  now: number,
  text?: { locale: string; now: () => string; ago: (age: string) => string },
): string | null {
  if (lastSeenAt === null) return null;
  const relative = relativeAge(lastSeenAt, now, text?.locale);
  if (relative === null) return null;
  if (relative === "now") return text?.now() ?? "last seen just now";
  return text?.ago(relative) ?? `last seen ${relative} ago`;
}

function relativeAge(since: string, now: number, locale?: string): string | null {
  const elapsed = Math.max(0, now - Date.parse(since));
  if (!Number.isFinite(elapsed)) return null;
  const minutes = Math.floor(elapsed / 60_000);
  if (locale && !/^en(?:-|$)/i.test(locale) && minutes > 0) {
    const unit = minutes < 60 ? "minute" : minutes < 1440 ? "hour" : "day";
    const count =
      minutes < 60
        ? minutes
        : minutes < 1440
          ? Math.floor(minutes / 60)
          : Math.floor(minutes / 1440);
    return new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "short" }).format(
      count,
    );
  }
  return minutes < 1
    ? "now"
    : minutes < 60
      ? `${minutes}m`
      : minutes < 1440
        ? `${Math.floor(minutes / 60)}h`
        : `${Math.floor(minutes / 1440)}d`;
}

const STATE_WORDS: Readonly<Record<string, string>> = {
  invited: "invited to Pen",
  admitted: "admitted to Pen",
  left_pen: "left Pen",
  unknown: "in an unknown state",
  pending_release: "waiting to be released",
  purged: "removed",
};
const CONFLICT_WORDS: Readonly<Record<string, string>> = {
  sshd_pin_shared: "another record has the same SSH host key",
  environment_shared: "another record reaches the same ntpo",
  install_shared: "another record names the same ntpo install",
  link_shared: "another record holds the same link",
  several_records: "several records match this device",
  other_route: "the hub reaches it by another route than its Pen alias",
  environment_changed: "it runs another ntpo than its record names",
  host_key_changed: "it presented another SSH host key",
};
const inWords = (words: Readonly<Record<string, string>>, value: string) =>
  words[value] ?? value.replaceAll("_", " ");

export function hubNodeClassView(
  machineClass: HubNodeMachineClass | undefined,
  now: number,
  messages?: {
    readonly locale: string;
    readonly word: (word: string) => string;
    readonly attached: (person: boolean) => string;
    readonly newly: (state: string) => string;
    readonly since: (state: string, age: string) => string;
    readonly conflict: (reason: string) => string;
  },
):
  | {
      readonly badges: ReadonlyArray<{
        readonly label: string;
        readonly tone: "info" | "warning" | "secondary";
      }>;
      readonly detail: string;
    }
  | undefined {
  if (machineClass === undefined) return undefined;
  const word = messages?.word ?? ((value: string) => value);
  const age = relativeAge(machineClass.stateSince, now, messages?.locale);
  const state = word(inWords(STATE_WORDS, machineClass.state));
  const reason = machineClass.conflicts
    .map((code) => word(inWords(CONFLICT_WORDS, code)))
    .join("; ");
  const person = machineClass.provisioner.kind === "person";
  return {
    badges: [
      machineClass.class === "disposable"
        ? { label: word("Disposable"), tone: "info" }
        : { label: word("Conflict"), tone: "warning" },
      ...(machineClass.penMember
        ? [{ label: word("Still in Pen"), tone: "secondary" as const }]
        : []),
    ],
    detail: [
      messages?.attached(person) ?? "Attached by " + (person ? "a person" : "an agent thread"),
      age === null
        ? state
        : age === "now"
          ? (messages?.newly(state) ?? `${state} just now`)
          : (messages?.since(state, age) ?? `${state} for ${age}`),
      machineClass.class !== "disposable" && reason !== ""
        ? (messages?.conflict(reason) ?? `Conflict: ${reason}`)
        : null,
    ]
      .filter((part) => part !== null)
      .join(" · "),
  };
}

const disposableRefusal = (label: string) =>
  `${label} is a disposable machine: ntpo reaches it only through its own Pen route, so no other route may name it. Detach it in Settings → Hub on web or desktop first.`;

export function disposableRouteRefusal(
  nodes: ReadonlyArray<Pick<HubNode, "environmentId" | "label" | "machineClass">>,
  environmentId: EnvironmentId,
): string | undefined {
  const node = nodes.find(
    (entry) => entry.environmentId === environmentId && entry.machineClass !== undefined,
  );
  return node === undefined ? undefined : disposableRefusal(node.label);
}
export function hubNodeRouteLabel(route: HubNodeRoute): string {
  switch (route.target.kind) {
    case "ssh":
      return `SSH ${route.target.alias}`;
    case "linked":
      return `ntpo ${route.target.name}`;
    case "cloud":
      return `Cloud ${route.target.alias}`;
  }
}

export function canRemoveHubNode(node: Pick<HubNode, "routes">): boolean {
  return node.routes.some((route) => route.target.kind !== "cloud");
}

export function hubNodeRemovalInput(node: HubNode): HubNodesRemoveInput {
  const route = node.routes.some((route) => route.target.kind === "cloud")
    ? node.routes.find((route) => route.target.kind !== "cloud")
    : undefined;
  return { nodeId: node.nodeId, ...(route ? { routeId: route.routeId } : {}) };
}

function hasUnknownRequestTag(error: unknown, tag: RegExp): boolean {
  const pending: unknown[] = [error];
  const visited = new Set<unknown>();
  while (pending.length > 0 && visited.size < 40) {
    const value = pending.pop();
    if (value === null || value === undefined || visited.has(value)) continue;
    visited.add(value);
    if (typeof value === "string") {
      if (tag.test(value)) return true;
    } else if (typeof value === "object") {
      for (const key of ["message", "reason", "cause", "defect", "error", "reasons"]) {
        if (key in value) pending.push(Reflect.get(value, key));
      }
      if (Array.isArray(value)) pending.push(...value);
    }
  }
  return false;
}

export function isUnknownRequestTagError(error: unknown, method: string): boolean {
  const escaped = method.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  return hasUnknownRequestTag(error, new RegExp(`^Unknown request tag: ${escaped}$`, "u"));
}

export function isHubNodesUnsupportedError(error: unknown): boolean {
  return hasUnknownRequestTag(error, /^Unknown request tag: hub\.nodes\.[a-z]+$/iu);
}
