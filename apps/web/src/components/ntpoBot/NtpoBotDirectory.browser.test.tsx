import { botRosterGroups } from "@ntpo/client-runtime/ntpoBot";
import { BotProfile, EnvironmentId } from "@ntpo/contracts";
import * as Schema from "effect/Schema";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { researchLocaleScope } from "~/research/harness.testkit";
import "~/index.css";

import { NtpoBotDirectory } from "./NtpoBotDirectory";

const server = vi.hoisted(() => ({
  list: vi.fn((request: { environmentId: string }) => request.environmentId),
  machines: [
    ["desk", "연구실 PC", "m1"],
    ["lab", "분석 서버", "m2"],
    ["gpu", "GPU 노드", "m2"],
  ],
  readable: true,
}));
vi.mock("~/state/environments", async (original) => ({
  ...(await original<typeof import("~/state/environments")>()),
  useEnvironments: () => ({
    environments: server.machines.map(([environmentId, label, machineId]) => ({
      environmentId,
      label,
      connection: { phase: "connected" },
      serverConfig: { environment: { machineId, capabilities: { ntpoBotProfiles: true } } },
    })),
  }),
}));
vi.mock("./useNtpoBotComputerReadable", async (original) => ({
  ...(await original<typeof import("./useNtpoBotComputerReadable")>()),
  useNtpoBotComputerReadable: () => server.readable,
}));
vi.mock("../ui/sidebar", async (original) => ({
  ...(await original<typeof import("../ui/sidebar")>()),
  useSidebar: () => ({ isMobile: false }),
}));
vi.mock("./NtpoBotMemberRows", () => ({
  NtpoBotMemberRoster: ({ groups }: { groups: { members: BotProfile[] } }) => (
    <div>
      {groups.members.map((bot) => (
        <p key={bot.botId}>{bot.name}</p>
      ))}
    </div>
  ),
}));
vi.mock("~/state/channels", async (original) => ({
  ...(await original<typeof import("~/state/channels")>()),
  channelEnvironment: { listBots: server.list },
}));
vi.mock("~/state/query", async (original) => ({
  ...(await original<typeof import("~/state/query")>()),
  useEnvironmentQuery: (id: string | null) => ({
    error: null,
    data: id
      ? {
          bots: [
            profile("b1", "원격 " + id, "원격 분석", id),
            profile("b2", "다른 기기의 봇", "", "elsewhere"),
            { ...profile("b3", "숨긴 프로필", "", id), hidden: true },
          ],
        }
      : null,
  }),
}));

const decodeProfile = Schema.decodeSync(BotProfile);
function profile(botId: string, name: string, purpose: string, environmentId = "desk") {
  return decodeProfile({
    botId,
    environmentId,
    name,
    purpose,
    avatar: null,
    role: botId === "main" ? "main" : "member",
    defaultModelSelection: null,
    defaultProjectId: null,
    sessionThreadId: "thread-" + botId,
    createdAt: "2026-11-07T00:00:00.000Z",
    updatedAt: "2026-11-07T00:00:00.000Z",
  });
}
const home = EnvironmentId.make("desk");
const bots = [
  profile("main", "NTPO Bot", "기본 봇"),
  profile("b0", "모아", "논문 수집과 분류"),
  profile("b1", "루미", "실험 계획 검토"),
  profile("b2", "해리", "코드 리뷰"),
  profile("b3", "오후", "실험 기록 정리"),
  profile("b4", "토리", "데이터 분석"),
  profile("b5", "나루", "시각화"),
  profile("b6", "보리", "결과 비교"),
  profile("b8", "도담", "보고서 작성"),
];

function directory(list: BotProfile[], query = "") {
  return (
    <div className="w-64">
      <NtpoBotDirectory
        label="연구실 PC"
        mainName="NTPO Bot"
        environmentId={home}
        groups={botRosterGroups(list)}
        query={query}
        manage={false}
      >
        NTPO Bot
      </NtpoBotDirectory>
    </div>
  );
}
it("shows all members inline, filters by purpose and collapses the computer", async () => {
  using _locale = researchLocaleScope("ko");
  server.list.mockClear();
  await using screen = await render(directory(bots.slice(0, 2)));
  await screen.rerender(directory(bots));
  await expect.element(screen.getByText("모아")).toBeVisible();
  await expect.element(screen.getByText("도담")).toBeVisible();
  await screen.rerender(directory(bots, "보고서"));
  await expect.element(screen.getByText("모아")).not.toBeInTheDocument();
  await expect.element(screen.getByText("도담")).toBeVisible();
  await screen.getByRole("button", { name: /연구실 PC/ }).click();
  await expect.element(screen.getByText("도담")).not.toBeInTheDocument();
  expect(server.list).not.toHaveBeenCalled();
});
it("groups two environments on one computer and scopes read-only remote profiles", async () => {
  using _locale = researchLocaleScope("ko");
  await using screen = await render(directory(bots));
  expect(screen.getByRole("button").elements()).toHaveLength(2);
  await screen.getByRole("button", { name: /분석 서버/ }).click();
  await expect.element(screen.getByText("원격 lab")).toBeVisible();
  await expect.element(screen.getByText("원격 gpu")).toBeVisible();
  await expect.element(screen.getByText("숨긴 프로필")).not.toBeInTheDocument();
  await expect.element(screen.getByText("다른 기기의 봇")).not.toBeInTheDocument();
  await expect.element(screen.getByRole("link")).not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: "봇 관리" })).not.toBeInTheDocument();
});

it("does not request profiles after access is refused", async () => {
  using _locale = researchLocaleScope("ko");
  server.readable = false;
  server.list.mockClear();
  try {
    await using screen = await render(directory(bots));
    await screen.getByRole("button", { name: /분석 서버/ }).click();
    await expect.element(page.getByText(/기기 연결과 접근 권한/).first()).toBeVisible();
    expect(server.list).not.toHaveBeenCalled();
  } finally {
    server.readable = true;
  }
});
