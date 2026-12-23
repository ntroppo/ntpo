import "~/index.css";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { SetupFooter } from "./SetupFooter";

const plan = {
  document: true,
  ko: true,
  targets: ["연구 장비"],
  samples: "3",
  budgetUnit: "cpu_ms" as const,
  parsedBudget: 60_000,
  parsedExpiry: 45,
  issue: null,
  incomplete: false,
  submitLabel: "이 설계로 계획 만들기",
  blocked: false,
};

it("keeps the target and approval notice visible while inspecting limits without submitting", async () => {
  await page.viewport(320, 740);
  const submit = vi.fn();
  await using screen = await render(
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <SetupFooter {...plan} />
    </form>,
  );
  const limits = screen.getByText("실행 한도 상세");
  const create = screen.getByRole("button", { name: plan.submitLabel });
  await expect.element(screen.getByText("연구 장비", { exact: true })).toBeVisible();
  await expect.element(create).toBeEnabled();
  await expect.element(screen.getByText("60초")).not.toBeVisible();
  (limits.element().closest("summary") as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(screen.getByText("CPU 시간 한도")).toBeVisible();
  await expect.element(screen.getByText("60초")).toBeVisible();
  await expect.element(screen.getByText("45분")).toBeVisible();
  await userEvent.keyboard(" ");
  await expect.element(screen.getByText("45분")).not.toBeVisible();
  expect(submit).not.toHaveBeenCalled();
  await userEvent.keyboard("{Tab}");
  await expect.element(create).toHaveFocus();
});

it.each([
  ["cpu_ms", 60_001, "60,001 ms"],
  ["usd_micros", 1, "0.000001 USD"],
  ["eur_micros", 1_234_567, "1.234567 EUR"],
] as const)(
  "retains the exact %s limit in plan details",
  async (budgetUnit, parsedBudget, value) => {
    await using screen = await render(
      <SetupFooter {...plan} ko={false} budgetUnit={budgetUnit} parsedBudget={parsedBudget} />,
    );
    await screen.getByText("Run limits").click();
    await expect.element(screen.getByText(value, { exact: true })).toBeVisible();
    await expect.element(screen.getByText("45 min")).toBeVisible();
  },
);

it("keeps a validation error and the blocked action visible without showing invalid amounts", async () => {
  await using screen = await render(
    <SetupFooter {...plan} issue="예산 한도를 확인해 주세요." parsedBudget={NaN} blocked />,
  );
  await expect.element(screen.getByRole("alert")).toHaveTextContent("예산 한도를 확인해 주세요.");
  await expect.element(screen.getByText("연구 장비")).toBeVisible();
  await expect.element(screen.getByRole("button", { name: plan.submitLabel })).toBeDisabled();
  expect(screen.getByText(/NaN/).query()).toBeNull();
});
