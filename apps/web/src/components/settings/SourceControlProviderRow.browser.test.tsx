import {
  DEFAULT_SERVER_SETTINGS,
  EnvironmentId,
  type ServerSettings,
  type SourceControlProviderDiscoveryItem,
  SourceControlProviderKind,
} from "@ntpo/contracts";
import * as Option from "effect/Option";
import { userEvent } from "vite-plus/test/browser";
import { expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";

const state = vi.hoisted(() => ({
  settings: null as ServerSettings | null,
  update: vi.fn(),
}));
vi.mock("../../hooks/useSettings", async (original) => ({
  ...(await original<typeof import("../../hooks/useSettings")>()),
  useEnvironmentSettings: (_id: string, select: (settings: ServerSettings | null) => unknown) =>
    select(state.settings),
}));
vi.mock("../../state/use-atom-command", () => ({ useAtomCommand: () => state.update }));
vi.mock("./SecretReferencePicker", () => ({ SecretReferencePicker: () => null }));

import { SourceControlProviderRow } from "./SourceControlProviderRow";

const item: SourceControlProviderDiscoveryItem = {
  kind: SourceControlProviderKind.make("github"),
  label: "GitHub",
  executable: "gh",
  status: "available",
  version: Option.some("gh version 2.108.0"),
  installHint: "Install gh",
  detail: Option.none(),
  auth: {
    status: "authenticated",
    account: Option.some("me"),
    host: Option.some("github.com"),
    detail: Option.none(),
    accounts: [{ host: "github.com", account: "me", authenticated: true, active: true }],
  },
};

function setup(tokens: Record<string, string>) {
  state.update.mockReset().mockResolvedValue({ _tag: "Success" });
  state.settings = {
    ...DEFAULT_SERVER_SETTINGS,
    sourceControlHosts: { [item.kind]: { tokens } },
  };
  return (
    <SourceControlProviderRow
      environmentId={EnvironmentId.make("env")}
      item={item}
      offered={{ checked: true, disabled: false, onChange: () => {} }}
      onSaved={() => {}}
    />
  );
}

it("shows one line until it is opened", async () => {
  // The row does not navigate in this test.
  await using screen = await render(setup({}), { router: false });
  await expect.element(screen.getByText("GitHub CLI login")).toBeVisible();
  await expect.element(screen.getByText("Connected")).toBeVisible();
  await expect
    .element(screen.getByRole("radio", { name: /Enter a token/ }))
    .not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "GitHub", exact: true }));
  await expect.element(screen.getByRole("radio", { name: /GitHub CLI login/ })).toBeChecked();
});

it("keeps a saved token until the person removes it", async () => {
  // The row does not navigate in this test.
  await using screen = await render(setup({ "github.com": "saved" }), { router: false });
  await userEvent.click(screen.getByRole("button", { name: "GitHub", exact: true }));
  await expect.element(screen.getByRole("radio", { name: /Enter a token/ })).toBeChecked();
  await userEvent.click(screen.getByText("GitHub CLI login"));
  await expect.element(screen.getByText(/The saved token is used first/)).toBeVisible();
  expect(state.update).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Remove token" }));
  await vi.waitFor(() => expect(state.update).toHaveBeenCalledOnce());
});
