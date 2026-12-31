import { RegistryContext } from "@effect/atom-react";
import {
  PRIMARY_LOCAL_ENVIRONMENT_ID,
  SshHostProbeError,
  type SshPreflightStep,
} from "@ntpo/contracts";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import * as Cause from "effect/Cause";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import "~/index.css";
import { captureBoard } from "~/research/shell/researchBoard.testkit";
import { registeredAliasesKey } from "~/state/registeredSshHosts";
import { render, stubGlobal } from "../../../test/render";
import { RegisterDevices } from "./RegisterDevices";

const state = vi.hoisted(() => ({
  allowed: true,
  probe: vi.fn(),
  trust: vi.fn(),
  preflight: vi.fn(),
}));
vi.mock("~/state/environments", async (original) => ({
  ...(await original<typeof import("~/state/environments")>()),
  usePrimaryEnvironment: () => ({
    environmentId: "local",
    entry: { target: { _tag: "PrimaryConnectionTarget", httpBaseUrl: "http://127.0.0.1:3773" } },
  }),
}));
vi.mock("~/state/use-atom-command", () => ({ useAtomCommand: (command: unknown) => command }));
vi.mock("~/state/server", async (original) => {
  const { Atom } = await import("effect/reactivity");
  return {
    ...(await original<typeof import("~/state/server")>()),
    serverEnvironment: {
      probeSshHost: state.probe,
      preflightSshHost: state.preflight,
      trustSshHost: Object.assign(state.trust, {
        permissionAtom: () => Atom.make(() => state.allowed),
      }),
    },
  };
});

function setup() {
  state.allowed = true;
  localStorage.removeItem(registeredAliasesKey);
  state.probe.mockReset().mockResolvedValue(
    AsyncResult.success({
      probeId: "probe-1",
      host: "lab",
      human: { location: "", fingerprint: "SHA256:abc (ssh-ed25519)" },
      includeRequired: true,
    }),
  );
  state.trust
    .mockReset()
    .mockResolvedValue(AsyncResult.success({ kind: "ok", status: { host: "lab" } }));
  state.preflight.mockReset().mockResolvedValue(AsyncResult.success({ steps: [] }));
}
const readTmux = vi.fn(async () => ({ kind: "list", panes: [] }));
const bridge = () =>
  stubGlobal("desktopBridge", {
    readTmux,
    getLocalEnvironmentBootstraps: () => [
      {
        id: PRIMARY_LOCAL_ENVIRONMENT_ID,
        label: "Local",
        runningDistro: null,
        httpBaseUrl: "http://127.0.0.1:3773",
        wsBaseUrl: "ws://127.0.0.1:3773",
        bootstrapToken: "test-token",
      },
    ],
    discoverSshHosts: async () => [{ alias: "gpu-east", source: "ssh-config" }],
  });
const open = async () => {
  await using stack = new AsyncDisposableStack();
  const screen = stack.use(
    await render(
      <RegistryContext value={AtomRegistry.make()}>
        <RegisterDevices ko saved={[]} />
      </RegistryContext>,
    ),
  );
  await screen.getByRole("button", { name: "기기 추가" }).click();
  await expect.element(page.getByRole("checkbox", { name: "gpu-east" })).toBeVisible();
  const owned = stack.move();
  return { [Symbol.asyncDispose]: () => owned.disposeAsync() };
};
const darkTheme = (): Disposable => {
  document.documentElement.classList.add("dark");
  return { [Symbol.dispose]: () => document.documentElement.classList.remove("dark") };
};
const registered = () => localStorage.getItem(registeredAliasesKey);

it("adds a typed server after its fingerprint is confirmed, and registers it", async () => {
  setup();
  using _bridge = bridge();
  await using _screen = await open();
  await page.viewport(900, 640);
  using _theme = darkTheme();
  await captureBoard("add-device");
  await page.getByRole("button", { name: "새 서버 추가" }).click();
  await page.getByLabelText("주소").fill("ssh://deploy@10.0.0.7:2222");
  await page.getByLabelText("이름 (선택)").fill("lab");
  await page.getByLabelText("개인 키 파일 (선택)").fill("~/.ssh/lab");
  await captureBoard("new-server");
  await page.getByRole("button", { name: "서버 확인" }).click();
  await expect.element(page.getByText("SHA256:abc (ssh-ed25519)")).toBeVisible();
  expect(state.probe).toHaveBeenCalledExactlyOnceWith({
    environmentId: "local",
    input: {
      address: "10.0.0.7",
      user: "deploy",
      port: 2222,
      alias: "lab",
      identityFile: "~/.ssh/lab",
    },
  });
  expect(state.trust).not.toHaveBeenCalled();
  expect(registered()).toBeNull();
  await captureBoard("new-server-review");
  await page.getByRole("button", { name: "서버 추가" }).click();
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  expect(state.trust).toHaveBeenCalledExactlyOnceWith({
    environmentId: "local",
    input: { probeId: "probe-1", accepted: true },
  });
  expect(registered()).toBe(JSON.stringify(["lab"]));
  expect(readTmux).toHaveBeenCalledWith({ alias: "lab" });
});

it("keeps what was typed when the server cannot be reached or is already configured", async () => {
  setup();
  using _bridge = bridge();
  await using _screen = await open();
  await page.viewport(390, 760);
  await page.getByRole("button", { name: "새 서버 추가" }).click();
  await page.getByLabelText("주소").fill("gpu-east");
  await page.getByRole("button", { name: "서버 확인" }).click();
  await expect.element(page.getByRole("alert")).toMatchTextContent(/이미 SSH 설정에 있는 기기예요/);
  expect(state.probe).not.toHaveBeenCalled();
  state.probe.mockResolvedValue(
    AsyncResult.failure(
      Cause.fail(
        new SshHostProbeError({ host: "x", reason: "connection_refused", message: "refused" }),
      ),
    ),
  );
  await page.getByLabelText("주소").fill("10.0.0.7");
  await page.getByRole("button", { name: "서버 확인" }).click();
  await expect.element(page.getByRole("alert")).toMatchTextContent(/22번 포트 연결을 거절했어요/);
  await expect.element(page.getByLabelText("주소")).toHaveValue("10.0.0.7");
  await captureBoard("new-server-error-narrow");
  expect(registered()).toBeNull();
});

it("shows how to set up the key when the added server refuses key sign-in", async () => {
  setup();
  using _bridge = bridge();
  const step = {
    id: "key_auth",
    state: "failed",
    summary: "Denied",
    fix: { actor: "human", instruction: "Add your key.", command: "ssh-copy-id lab" },
  } as unknown as SshPreflightStep;
  state.preflight.mockResolvedValueOnce(AsyncResult.success({ steps: [step] }));
  await using _screen = await open();
  await page.getByRole("button", { name: "새 서버 추가" }).click();
  await page.getByLabelText("주소").fill("10.0.0.7");
  await page.getByRole("button", { name: "서버 확인" }).click();
  await page.getByRole("button", { name: "서버 추가" }).click();
  await expect.element(page.getByText("ssh-copy-id lab")).toBeVisible();
  await captureBoard("new-server-key");
  await page.getByRole("button", { name: "다시 확인" }).click();
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  expect(registered()).toBe(JSON.stringify(["lab"]));
});

it("offers no new server without permission to change SSH hosts", async () => {
  setup();
  state.allowed = false;
  using _bridge = bridge();
  await using _screen = await open();
  await expect.element(page.getByRole("button", { name: "새 서버 추가" })).not.toBeInTheDocument();
});
