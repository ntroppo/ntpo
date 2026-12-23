import { ChannelGatewayError, EnvironmentAuthorizationError, EnvironmentId } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";

const state = vi.hoisted(() => ({
  supported: true,
  phase: "connected",
  data: null as unknown,
  failure: null as unknown,
  listeners: new Set<() => void>(),
  pending: false,
  refresh: vi.fn(),
  requested: vi.fn(),
}));
vi.mock("~/state/environments", () => ({
  useEnvironment: () => ({ connection: { phase: state.phase } }),
}));
vi.mock("~/state/entities", () => ({
  useServerConfigs: () =>
    new Map(
      ["env", "other"].map((id) => [
        id,
        { environment: { capabilities: { ntpoBotLibrary: state.supported } } },
      ]),
    ),
}));
vi.mock("~/state/channels", () => ({
  channelEnvironment: {
    listBotArtifacts: (target: unknown) => {
      state.requested(target);
      return "artifacts";
    },
  },
}));
vi.mock("~/state/query", async () => {
  const { useSyncExternalStore } = await import("react");
  const subscribe = (listener: () => void) => {
    state.listeners.add(listener);
    return () => {
      state.listeners.delete(listener);
    };
  };
  return {
    useEnvironmentQuery: (atom: unknown) => {
      const data = useSyncExternalStore(subscribe, () => state.data);
      return {
        data: atom === null ? null : data,
        failure: atom === null ? null : state.failure,
        error: state.failure === null ? null : "failed",
        isPending: state.pending,
        isSuccess: state.data !== null,
        refresh: state.refresh,
      };
    },
  };
});
import { BotProfile } from "@ntpo/contracts";
import * as Schema from "effect/Schema";
import { NtpoBotMemberContext } from "./ntpoBotMemberContext";
import { NtpoBotLibrary } from "./NtpoBotLibrary";

const decodeProfile = Schema.decodeSync(BotProfile);
const environmentId = EnvironmentId.make("env");
const listing = (names: string[], truncated = false) => ({
  artifacts: names.map((relativePath, index) => ({
    relativePath,
    size: 1536,
    modifiedAt: `2026-11-0${7 - index}T10:00:00.000Z`,
  })),
  truncated,
});
function setup(options: { data?: unknown; failure?: unknown; supported?: boolean } = {}) {
  state.phase = "connected";
  state.supported = options.supported ?? true;
  state.data =
    options.data === undefined
      ? listing(["notes/report.txt", "chart.png", "deck.pdf"])
      : options.data;
  state.failure = options.failure ?? null;
  state.pending = false;
  state.refresh.mockReset();
  state.requested.mockReset();
}

it("an older server is not asked for files", async () => {
  setup({ supported: false });
  await using screen = await render(
    <NtpoBotLibrary environmentId={environmentId} onOpen={() => {}} />,
  );
  await expect.element(screen.getByText("Files need a newer ntpo server.")).toBeVisible();
  expect(state.requested).not.toHaveBeenCalled();
});

it("says when ntpo bot has saved nothing yet", async () => {
  setup({ data: listing([]) });
  await using screen = await render(
    <NtpoBotLibrary environmentId={environmentId} onOpen={() => {}} />,
  );
  await expect.element(screen.getByText("No files yet")).toBeVisible();
});

it("lists files newest first under their day with folder and size, and says when the list is cut short", async () => {
  setup({ data: listing(["notes/report.txt", "chart.png"], true) });
  await using screen = await render(
    <NtpoBotLibrary environmentId={environmentId} onOpen={() => {}} />,
  );
  const days = [...screen.container.querySelectorAll("section")].map((day) =>
    day.getAttribute("aria-label"),
  );
  expect(days).toHaveLength(2);
  const rows = [...screen.container.querySelectorAll("li")].map((row) => row.textContent ?? "");
  expect(rows[0]).toContain("report.txt");
  expect(rows[0]).toContain("notes");
  expect(rows[0]).toContain("1.5 KB");
  expect(rows[1]).toContain("chart.png");
  await expect.element(screen.getByText("Showing the newest files only.")).toBeVisible();
  expect(state.refresh).toHaveBeenCalledTimes(1);
});

it.each([
  {
    name: "missing filesystem read",
    failure: new EnvironmentAuthorizationError({ message: "no", requiredScope: "filesystem:read" }),
    copy: "This device can't read ntpo bot's files.",
    retry: false,
  },
  {
    name: "not ntpo bot's home",
    failure: new ChannelGatewayError({ reason: "not_home" }),
    copy: "ntpo bot's files are on its home computer.",
    retry: false,
  },
  {
    name: "other failure",
    failure: new Error("socket"),
    copy: "Couldn't load ntpo bot's files.",
    retry: true,
  },
])("shows why files cannot load: $name", async ({ failure, copy, retry }) => {
  setup({ data: null, failure });
  await using screen = await render(
    <NtpoBotLibrary environmentId={environmentId} onOpen={() => {}} />,
  );
  await expect.element(screen.getByText(copy)).toBeVisible();
  const again = screen.getByRole("button", { name: "Try again" });
  if (!retry) {
    expect(again.query()).toBeNull();
    return;
  }
  state.refresh.mockClear();
  state.refresh.mockImplementationOnce(() => {
    state.failure = null;
    state.data = listing(["recovered.txt"]);
    for (const listener of state.listeners) listener();
  });
  await userEvent.click(again);
  expect(state.refresh).toHaveBeenCalledTimes(1);
  await expect.element(screen.getByText("recovered.txt")).toBeVisible();
});

it("a row asks the chat to open its file and marks the open one", async () => {
  setup();
  const onOpen = vi.fn();
  await using screen = await render(
    <NtpoBotLibrary environmentId={environmentId} openPath="chart.png" onOpen={onOpen} />,
  );
  await userEvent.click(screen.getByRole("button", { name: /report\.txt/ }));
  expect(onOpen).toHaveBeenCalledWith(
    expect.objectContaining({ relativePath: "notes/report.txt" }),
  );
  await expect
    .element(screen.getByRole("button", { name: /chart\.png/ }))
    .toHaveAttribute("aria-current", "true");
});

it("explains when files are offline without offering retry", async () => {
  setup({ data: null, failure: new Error("socket") });
  state.phase = "offline";
  await using screen = await render(
    <NtpoBotLibrary environmentId={environmentId} onOpen={() => {}} />,
  );
  await expect
    .element(screen.getByText("Files are unavailable while ntpo bot's computer is offline."))
    .toBeVisible();
  expect(screen.getByRole("button", { name: "Try again" }).query()).toBeNull();
});

it("refreshes external changes on reopen and reads again for each bot and environment", async () => {
  setup();
  const profile = decodeProfile({
    botId: "lab",
    role: "member",
    name: "Lab",
    avatar: null,
    purpose: "",
    defaultModelSelection: null,
    defaultProjectId: null,
    environmentId: "env",
    sessionThreadId: "lab-thread",
    createdAt: "2026-11-07T00:00:00.000Z",
    updatedAt: "2026-11-07T00:00:00.000Z",
  });
  const view = (env = environmentId, member: BotProfile | null = null) => (
    <NtpoBotMemberContext value={member}>
      <NtpoBotLibrary environmentId={env} onOpen={() => {}} />
    </NtpoBotMemberContext>
  );
  await using screen = await render(view());
  expect(state.refresh).toHaveBeenCalledTimes(1);
  await screen.rerender(<div />);
  const published = listing(["external.md"]);
  state.refresh.mockImplementation(() => {
    state.data = published;
    for (const listener of state.listeners) listener();
  });
  await screen.rerender(view());
  await expect.element(screen.getByText("external.md")).toBeVisible();
  expect(state.refresh).toHaveBeenCalledTimes(2);
  await screen.rerender(view(environmentId, profile));
  expect(state.refresh).toHaveBeenCalledTimes(3);
  await screen.rerender(view(EnvironmentId.make("other"), profile));
  expect(state.refresh).toHaveBeenCalledTimes(4);
  expect(state.requested).toHaveBeenCalledWith({ environmentId: "other", input: {} });
});
