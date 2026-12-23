import { resolveNtpoBotAvailability } from "@ntpo/client-runtime/ntpoBot";
import type { NtpoBotRow } from "@ntpo/client-runtime/ntpoBot";
import { EnvironmentId, type BotProfile } from "@ntpo/contracts";
import { type ReactNode, useSyncExternalStore } from "react";
import { expect, it, vi } from "vite-plus/test";

import { act, render } from "../../../test/render";

import "~/index.css";

vi.unmock("./useNtpoBotComputerReadable");

const STUDIO = EnvironmentId.make("env-studio");
const LAPTOP = EnvironmentId.make("env-laptop");
const SENTENCE = "ntpo on Mac Studio did not accept this device";
const PAIR_AGAIN = "Pair this device with Mac Studio again to send messages.";
const RELOAD_STEP = "Reload this page, then pair this browser again.";

interface Connection {
  readonly phase: string;
  readonly failure: {
    readonly kind?: string;
    readonly reason: string;
    readonly sessionEnded?: true;
  } | null;
}

const state = vi.hoisted(() => ({
  presentations: [] as ReadonlyArray<unknown>,
  primaryId: null as string | null,
  listeners: new Set<() => void>(),
  version: 0,
}));

function useTick() {
  useSyncExternalStore(
    (listener) => {
      state.listeners.add(listener);
      return () => state.listeners.delete(listener);
    },
    () => state.version,
  );
}
async function change(apply: () => void) {
  apply();
  await act(() => {
    state.version += 1;
    for (const listener of state.listeners) listener();
  });
}
const byId = (environmentId: string | null) =>
  state.presentations.find(
    (entry) => (entry as { environmentId: string }).environmentId === environmentId,
  ) ?? null;

vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  useEnvironments: (() => {
    useTick();
    return { isReady: true, environments: state.presentations };
  }) as never,
  useEnvironment: ((environmentId: string | null) => {
    useTick();
    return byId(environmentId);
  }) as never,
  readEnvironment: ((environmentId: string) => byId(environmentId)) as never,
  readPrimaryEnvironmentId: (() => state.primaryId) as never,
  usePrimaryEnvironmentId: (() => {
    useTick();
    return state.primaryId;
  }) as never,
}));
vi.mock("../WorkspacePageHeader", () => ({
  WorkspacePageHeader: ({ children }: { children: ReactNode }) => <header>{children}</header>,
}));
vi.mock("./NtpoBotModelPicker", () => ({ NtpoBotModelPicker: () => null }));
vi.mock("./NtpoBotAvatar", () => ({
  NtpoBotAvatar: () => null,
  NtpoBotMainAvatar: () => null,
  NtpoBotSessionAvatar: () => null,
}));

import { NtpoBotChatView } from "./NtpoBotChatView";
import { useNtpoBotEnvironments } from "./ntpoBotHooks";
import { NtpoBotMainProfileContext } from "./ntpoBotMemberContext";

const MAIN = { botId: "bot-main", role: "main", name: "Ntpoie" } as unknown as BotProfile;
const CLAIM = { environmentId: STUDIO, claimedAt: 1_000, claimId: "claim-studio" };

const connected: Connection = { phase: "connected", failure: null };
const dropped: Connection = { phase: "reconnecting", failure: { reason: "transport" } };
const blocked: Connection = { phase: "error", failure: { reason: "authentication" } };
const sessionEnded: Connection = {
  phase: "error",
  failure: { kind: "blocked", reason: "authentication", sessionEnded: true },
};
const EARLIER: NtpoBotRow = {
  kind: "bot",
  id: "bot-1",
  text: "The deploy finished",
  createdAt: "2026-10-12T09:40:00Z",
  tone: "reply",
  proactive: false,
  replyTo: null,
  options: [],
  firstInGroup: true,
  groupPosition: "single",
};

function presentation(
  environmentId: EnvironmentId,
  label: string,
  connection: Connection,
  claim: typeof CLAIM | null,
) {
  return {
    environmentId,
    label,
    connection,
    serverConfig: {
      environment: { label, capabilities: { channelLedger: true, ntpoBotHome: true } },
      settings: { ntpoBotHome: claim },
    },
  };
}

interface Scenario {
  readonly presentations: ReadonlyArray<unknown>;
  readonly primaryId: EnvironmentId;
}

function setup(scenario: Scenario) {
  state.presentations = scenario.presentations;
  state.primaryId = scenario.primaryId;
  state.listeners.clear();
  state.version = 0;
}

function Harness({ rows = [] }: { readonly rows?: ReadonlyArray<NtpoBotRow> }) {
  const environments = useNtpoBotEnvironments();
  const availability = resolveNtpoBotAvailability({
    environments,
    botRef: null,
    ensure: { state: "idle" },
  });
  return (
    <NtpoBotMainProfileContext value={MAIN}>
      <NtpoBotChatView
        availability={availability}
        canOperate
        rows={rows}
        onSend={() => {}}
        onRetryInput={() => {}}
        legacyAgentRoute={null}
        homeMove={{ label: "MacBook", busy: false, onMove: () => {} }}
      />
    </NtpoBotMainProfileContext>
  );
}

const refusals: ReadonlyArray<[string, Scenario, boolean]> = [
  [
    "this tab's own server said its session is gone",
    {
      presentations: [presentation(STUDIO, "Mac Studio", blocked, CLAIM)],
      primaryId: STUDIO,
    },
    true,
  ],
  [
    "a bearer home blocked this device",
    {
      presentations: [
        presentation(LAPTOP, "MacBook", connected, CLAIM),
        presentation(STUDIO, "Mac Studio", blocked, CLAIM),
      ],
      primaryId: LAPTOP,
    },
    true,
  ],
  [
    "an unclaimed primary that refused this device",
    {
      presentations: [presentation(STUDIO, "Mac Studio", blocked, null)],
      primaryId: STUDIO,
    },
    false,
  ],
];

it.each(refusals)(
  "the bot chat says ntpo on Mac Studio did not accept this device (%s) in its banner and empty-chat notice, Not accepted in its header, never offline, and keeps the move (#3550, access)",
  async (_refusal, scenario, claimed) => {
    setup(scenario);
    await using screen = await render(<Harness />);
    const banner = screen.getByRole("status").filter({ hasText: SENTENCE });
    await expect.element(banner).toHaveTextContent(SENTENCE);

    expect(screen.getByText(SENTENCE, { exact: true }).elements()).toHaveLength(2);
    await expect.element(screen.getByText(PAIR_AGAIN, { exact: true })).toBeVisible();
    await expect.element(screen.getByText("Not accepted", { exact: true })).toBeVisible();
    if (claimed)
      await expect
        .element(screen.getByRole("button", { name: "Move Ntpoie to MacBook" }))
        .toBeVisible();
    const text = screen.container.textContent ?? "";
    expect(text).not.toContain("isn't connected");
    expect(text).not.toContain("is offline");
    expect(screen.getByText("Offline", { exact: true }).elements()).toHaveLength(0);

    await change(() => {
      state.presentations = state.presentations.map((entry) =>
        (entry as { environmentId: string }).environmentId === STUDIO
          ? { ...(entry as object), connection: connected }
          : entry,
      );
    });
    await expect
      .element(screen.getByRole("status").filter({ hasText: "Connecting to Ntpoie…" }))
      .toBeVisible();
    await expect.element(screen.getByText("Connecting…", { exact: true })).toBeVisible();
    expect(screen.getByText(SENTENCE, { exact: true }).elements()).toHaveLength(0);
  },
);

const notRefused: ReadonlyArray<[string, Scenario, string]> = [
  [
    "a dropped socket the server has not refused",
    {
      presentations: [presentation(STUDIO, "Mac Studio", dropped, CLAIM)],
      primaryId: STUDIO,
    },
    "Ntpoie runs on Mac Studio, which isn't connected.",
  ],
  [
    "a home removed from this app while another computer refuses this device",
    {
      presentations: [presentation(LAPTOP, "MacBook", blocked, CLAIM)],
      primaryId: LAPTOP,
    },
    "Ntpoie's home (env-stud) isn't a computer this app knows.",
  ],
];

it.each(notRefused)(
  "an unreachable or removed home is never called a refusal (%s) (#3550, guard)",
  async (_state, scenario, line) => {
    setup(scenario);
    await using screen = await render(<Harness />);
    await expect
      .element(screen.getByRole("status").filter({ hasText: line }))
      .toHaveTextContent(line);
    await expect.element(screen.getByText("Offline", { exact: true })).toBeVisible();
    expect(screen.container.textContent ?? "").not.toContain("did not accept");
  },
);

const histories: ReadonlyArray<[string, ReadonlyArray<NtpoBotRow>]> = [
  ["an empty chat", []],
  ["a chat with history", [EARLIER]],
];

it.each(histories)(
  "a browser whose own server ended its session reads how to get back in ntpo bot's chat (%s), and is never told only to pair again (#3473, access)",
  async (_history, rows) => {
    setup({
      presentations: [presentation(STUDIO, "Mac Studio", sessionEnded, CLAIM)],
      primaryId: STUDIO,
    });
    await using screen = await render(<Harness rows={rows} />);
    const banner = screen.getByRole("status").filter({ hasText: SENTENCE });
    await expect.element(banner.getByText(RELOAD_STEP, { exact: true })).toBeVisible();

    expect(screen.getByText(RELOAD_STEP, { exact: true }).elements()).toHaveLength(
      rows.length === 0 ? 2 : 1,
    );
    expect(screen.container.textContent ?? "").not.toContain(PAIR_AGAIN);
  },
);

it.each(histories)(
  "a home that refused this device's bearer keeps the pairing notice and shows no reload step (%s) (#3473, guard)",
  async (_history, rows) => {
    setup({
      presentations: [
        presentation(LAPTOP, "MacBook", connected, CLAIM),
        presentation(STUDIO, "Mac Studio", blocked, CLAIM),
      ],
      primaryId: LAPTOP,
    });
    await using screen = await render(<Harness rows={rows} />);
    await expect.element(screen.getByRole("status").filter({ hasText: SENTENCE })).toBeVisible();
    if (rows.length === 0)
      await expect.element(screen.getByText(PAIR_AGAIN, { exact: true })).toBeVisible();
    expect(screen.container.textContent ?? "").not.toContain(RELOAD_STEP);
  },
);
