import { EnvironmentId } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { researchLocaleScope } from "~/research/harness.testkit";
import { render } from "../../test/render";
import "../index.css";
import { CreationComputer } from "./CreationComputer";

it("shows registered SSH hosts alongside a single local machine and triggers SSH connect", async () => {
  using _locale = researchLocaleScope("ko");
  const localId = EnvironmentId.make("local-machine");
  const onChange = vi.fn();
  const onConnectSsh = vi.fn();
  await using screen = await render(
    <CreationComputer
      machines={[{ value: localId, label: "0-p18" }]}
      sshHosts={["gpu-lab-01", "gpu-lab-02"]}
      value={localId}
      disabled={false}
      onChange={onChange}
      onConnectSsh={onConnectSsh}
    />,
  );
  const trigger = screen.getByRole("combobox", { name: "컴퓨터" });
  await expect.element(trigger).toBeVisible();
  await trigger.click();
  await page.getByRole("option", { name: "SSH · gpu-lab-01 (연결)" }).click();
  expect(onConnectSsh).toHaveBeenCalledExactlyOnceWith("gpu-lab-01");
  expect(onChange).not.toHaveBeenCalled();
});

it("shows connecting status and disables picker while connecting an SSH host", async () => {
  using _locale = researchLocaleScope("ko");
  const localId = EnvironmentId.make("local-machine");
  await using screen = await render(
    <CreationComputer
      machines={[{ value: localId, label: "0-p18" }]}
      sshHosts={["gpu-lab-01"]}
      connectingSshAlias="gpu-lab-01"
      value={localId}
      disabled={false}
      onChange={vi.fn()}
      onConnectSsh={vi.fn()}
    />,
  );
  await expect
    .element(screen.getByRole("status"))
    .toHaveTextContent("gpu-lab-01에 연결하는 중…");
  await expect.element(screen.getByRole("combobox", { name: "컴퓨터" })).toBeDisabled();
});
