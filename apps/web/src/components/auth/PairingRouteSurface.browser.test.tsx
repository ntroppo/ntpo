import { GTProvider } from "gt-react";
import korean from "../../i18n/translations/ko.json";
import { AsyncResult } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";

import { DesktopReconnect } from "./DesktopReconnect";
import { markDesktopRetry, clearDesktopRetry } from "../../environments/primary/desktopAuth";
import { render } from "../../../test/render";

const state = vi.hoisted(() => ({ connect: vi.fn() }));

vi.mock("../../connection/onboarding", () => ({ connectPairing: {} }));
vi.mock("../../state/use-atom-command", () => ({ useAtomCommand: () => state.connect }));
vi.mock("../../environments/primary", () => ({
  peekPairingTokenFromUrl: () => null,
  stripPairingTokenFromUrl: () => undefined,
  submitServerAuthCredential: () => Promise.resolve(),
}));
vi.mock("../../hostedPairing", () => ({
  isHostedStaticApp: () => false,
  readHostedPairingRequest: () => ({ host: "backend.example.com", token: "one-time", label: "" }),
}));

import {
  HostedPairingRouteSurface,
  PairingPendingSurface,
  PairingRouteSurface,
} from "./PairingRouteSurface";

function setup() {
  state.connect.mockReset();
  state.connect.mockResolvedValue(AsyncResult.success(undefined));
}

it("shows Korean pairing fields and explains desktop port reuse without re-pairing", async () => {
  setup();
  const authenticated = vi.fn();
  await using screen = await render(
    <GTProvider locale="ko" translations={{ ko: korean }}>
      <PairingRouteSurface
        auth={{
          policy: "desktop-managed-local",
          bootstrapMethods: ["desktop-bootstrap"],
          sessionMethods: ["browser-session-cookie"],
          sessionCookieName: "ntpo_session_3773",
          serverUpdateScope: "environment:maintain",
        }}
        onAuthenticated={authenticated}
      />
    </GTProvider>,
  );
  await expect.element(screen.getByRole("heading", { name: "이 환경과 페어링" })).toBeVisible();
  await expect.element(screen.getByRole("textbox", { name: "페어링 토큰" })).toBeVisible();
  await expect
    .element(screen.getByPlaceholder("일회용 토큰 또는 페어링 비밀 키를 붙여넣어 주세요"))
    .toBeVisible();
  await expect.element(screen.getByRole("button", { name: "계속" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "앱 새로고침" })).toBeVisible();
  await expect
    .element(
      screen.getByText(
        "ntpo는 기본적으로 저장된 포트를 다시 사용해요. 다른 프로세스가 그 포트를 사용 중이면 다른 포트로 시작해요. 같은 호스트의 새 주소에서도 브라우저 세션은 유지되므로 다시 페어링할 필요가 없어요.",
      ),
    )
    .toBeVisible();
  expect(authenticated).not.toHaveBeenCalled();
});

it("explains in English that a desktop port change preserves the browser session", async () => {
  setup();
  await using screen = await render(
    <GTProvider locale="en" translations={{ en: {} }}>
      <PairingRouteSurface
        auth={{
          policy: "desktop-managed-local",
          bootstrapMethods: ["desktop-bootstrap"],
          sessionMethods: ["browser-session-cookie"],
          sessionCookieName: "ntpo_session_aabbccddeeff",
          serverUpdateScope: "environment:maintain",
        }}
        onAuthenticated={vi.fn()}
      />
    </GTProvider>,
  );
  await expect
    .element(
      screen.getByText(
        "By default, ntpo reuses its saved backend port when available. If another process takes that port, ntpo uses a different port. At the new address on the same hostname, your browser session is preserved, so you do not need to pair again.",
      ),
    )
    .toBeVisible();
});

it("shows Korean while validating a pairing link", async () => {
  setup();
  await using screen = await render(
    <GTProvider locale="ko" translations={{ ko: korean }}>
      <PairingPendingSurface />
    </GTProvider>,
  );
  await expect
    .element(screen.getByRole("heading", { name: "이 환경과 페어링하는 중" }))
    .toBeVisible();
  await expect
    .element(screen.getByText("페어링 링크를 확인하고 세션을 준비하고 있어요."))
    .toBeVisible();
});

it("asks for hosted backend confirmation in Korean before sending the token", async () => {
  setup();
  await using screen = await render(
    <GTProvider locale="ko" translations={{ ko: korean }}>
      <HostedPairingRouteSurface />
    </GTProvider>,
  );
  await expect
    .element(screen.getByRole("heading", { name: "이 백엔드를 추가할까요?" }))
    .toBeVisible();
  expect(state.connect).not.toHaveBeenCalled();
  await screen.getByRole("button", { name: "백엔드 추가" }).click();
  await expect.element(screen.getByRole("heading", { name: "백엔드 페어링 완료" })).toBeVisible();
  await expect.element(screen.getByText("환경이 이 브라우저에 저장됐어요.")).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "앱 열기" })).toBeVisible();
});

it("sends a link's pairing token only after the user confirms the backend", async () => {
  setup();
  await using screen = await render(
    <GTProvider locale="en" translations={{ en: {} }}>
      <HostedPairingRouteSurface />
    </GTProvider>,
  );

  await expect.element(screen.getByText("https://backend.example.com")).toBeVisible();
  expect(state.connect).not.toHaveBeenCalled();

  await screen.getByRole("button", { name: "Add backend" }).click();
  await vi.waitFor(() =>
    expect(state.connect).toHaveBeenCalledExactlyOnceWith({
      host: "backend.example.com",
      pairingCode: "one-time",
    }),
  );
});

it("offers a single manual retry instead of looping or asking for a local secret after reconnect fails", async () => {
  setup();
  markDesktopRetry();
  try {
    await using screen = await render(
      <GTProvider locale="ko" translations={{ ko: korean }}>
        <DesktopReconnect />
      </GTProvider>,
    );
    await expect.element(screen.getByRole("button", { name: "다시 연결" })).toBeVisible();
    await expect.element(screen.getByRole("textbox")).not.toBeInTheDocument();
  } finally {
    clearDesktopRetry();
  }
});
