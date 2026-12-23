import "~/index.css";
import { useState } from "react";
import { scopeThreadRef } from "@ntpo/client-runtime/environment";
import { EnvironmentId } from "@ntpo/contracts";
import { RegistryContext } from "@effect/atom-react";
import { AtomRegistry } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { act, render } from "../../../test/render";
import { createFakeResearch, THREAD_ID } from "../fixtures.testkit";
import { ResearchHarness, researchLocaleScope } from "../harness.testkit";
import { draftFailed } from "../localDraft";
import { initialSetup, setupKey } from "./setupDraft";
import { StudyDesignDocument } from "./StudyDesignDocument";

function Draft({ initial = initialSetup }: { initial?: typeof initialSetup }) {
  const [draft, setDraft] = useState(initial);
  return (
    <StudyDesignDocument
      thread={scopeThreadRef(EnvironmentId.make("draft"), THREAD_ID)}
      scope="draft"
      draft={draft}
      patch={(values) => setDraft((current) => ({ ...current, ...values }))}
      busy={false}
      clear={() => setDraft(initialSetup)}
      discuss={vi.fn()}
      review={<button type="button">계획 만들기</button>}
      proposal={null}
      notices={null}
    />
  );
}

it("keeps empty, identical and independently edited questions and hypotheses distinct", async () => {
  using _locale = researchLocaleScope("ko");
  await page.viewport(320, 760);
  await using screen = await render(<Draft />);
  const button = (name: string) => screen.getByRole("button", { name, exact: true });
  const question = screen.getByRole("textbox", { name: "연구 질문" });
  const hypothesis = screen.getByRole("textbox", { name: "가설" });
  const statement = "캐시가 응답 시간을 줄인다";

  await button("가설 수정").click();
  await userEvent.keyboard("{Enter}");
  await expect.element(hypothesis).toHaveFocus();
  await hypothesis.fill(statement);
  hypothesis
    .element()
    .dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true }),
    );
  await expect.element(hypothesis).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(button("가설 수정")).toHaveFocus();
  await button("연구 질문 수정").click();
  await expect.element(question).toHaveValue("");
  await question.fill(statement);
  await userEvent.keyboard("{Enter}");
  await expect.element(screen.getByText("연구 질문과 같음")).toBeVisible();

  await button("연구 질문 수정").click();
  await question.fill("얼마나 빨라질까?");
  await button("가설 수정").click();
  await expect.element(screen.getByRole("heading", { name: "얼마나 빨라질까?" })).toBeVisible();
  await expect.element(hypothesis).toHaveValue(statement);
  await hypothesis.fill("취소할 가설");
  await userEvent.keyboard("{Escape}");
  await expect.element(button("가설 수정")).toHaveFocus();
  await expect.element(screen.getByText(statement)).toBeVisible();

  await button("실험 계획 보기").click();
  await expect.element(button("계획 만들기")).toBeEnabled();
  await button("가설 수정").click();
  await hypothesis.fill("수정 중");
  await expect.element(button("계획 만들기")).toBeDisabled();
  await expect.element(screen.getByText(/먼저 편집을 완료하거나 취소/)).toBeVisible();
  await button("설계 더보기").click();
  await page.getByRole("menuitem", { name: "설계 초안 지우기" }).click();
  await button("지우기 확인").click();
  await expect.element(hypothesis).not.toBeInTheDocument();
  await button("가설 수정").click();
  await expect.element(hypothesis).toHaveValue("");
});

it("keeps SSH storage exclusions in design actions and surfaces save failures in the document", async () => {
  using _locale = researchLocaleScope("ko");
  const registry = AtomRegistry.make();
  using _registry = { [Symbol.dispose]: () => registry.dispose() };
  await using screen = await render(
    <RegistryContext.Provider value={registry}>
      <Draft initial={{ ...initialSetup, sshHost: "lab", question: "응답 시간 비교" }} />
    </RegistryContext.Provider>,
  );
  const notice = "SSH 장비 정보는 이 기기에 저장하지 않아요.";
  expect(screen.getByText(notice).query()).toBeNull();
  await screen.getByRole("button", { name: "설계 더보기" }).click();
  const menu = page.getByRole("menu");
  await expect.element(menu.getByText(notice)).toBeVisible();
  await expect.element(menu).toHaveAccessibleDescription(notice);
  await menu.getByRole("menuitem", { name: "설계 초안 지우기" }).click();
  await screen.getByRole("button", { name: "취소" }).click();
  await expect.element(screen.getByRole("heading", { name: "응답 시간 비교" })).toBeVisible();

  await act(async () => registry.set(draftFailed(setupKey("draft")), true));
  await expect
    .element(screen.getByRole("alert"))
    .toHaveTextContent("설계 초안을 기기에 저장하지 못했어요.");
  await act(async () => registry.set(draftFailed(setupKey("draft")), false));
  await expect.element(screen.getByRole("alert")).not.toBeInTheDocument();
});

it("edits commands, samples, workspace and targets from the collapsed execution details", async () => {
  using _locale = researchLocaleScope("ko");
  const registry = AtomRegistry.make();
  using _registry = { [Symbol.dispose]: () => registry.dispose() };
  await using screen = await render(
    <RegistryContext.Provider value={registry}>
      <ResearchHarness fake={createFakeResearch({})}>
        <Draft
          initial={{ ...initialSetup, question: "캐시가 빨라질까?", hypothesis: "캐시가 빠르다" }}
        />
      </ResearchHarness>
    </RegistryContext.Provider>,
  );
  await screen.getByRole("button", { name: "실험 계획 보기" }).click();
  const details = screen.getByText("실행 세부 설정", { exact: true });
  await expect
    .element(screen.getByRole("textbox", { name: "기준선 명령" }))
    .not.toBeInTheDocument();
  await details.click();
  await screen.getByRole("textbox", { name: "기준선 명령" }).fill("node bench.mjs --scan");
  await screen.getByRole("textbox", { name: "실험 명령" }).fill("node bench.mjs --index");
  await expect.element(screen.getByText("분리된 프로젝트 사본 · 명령당 1회")).toBeVisible();
  await expect.element(screen.getByText(/커밋된 HEAD를 분리된 사본에 꺼내 측정해요/)).toBeVisible();

  const samples = screen.getByRole("spinbutton", { name: "명령당 측정 횟수" });
  await samples.fill("25");
  await userEvent.keyboard("{Tab}");
  await expect.element(samples).toHaveValue(20);
  await expect.element(screen.getByText("분리된 프로젝트 사본 · 명령당 20회")).toBeVisible();

  await screen.getByRole("combobox", { name: "작업 위치" }).click();
  await page.getByRole("option", { name: "프로젝트 원본 폴더" }).click();
  await expect.element(screen.getByText(/커밋하지 않은 변경까지 측정해요/)).toBeVisible();
  await expect
    .element(screen.getByText("승인하면 프로젝트 원본 폴더에서 명령을 실행해요."))
    .toBeVisible();

  await expect
    .element(screen.getByRole("textbox", { name: "SSH 호스트 또는 ssh 설정 별칭" }))
    .not.toBeInTheDocument();
  await screen.getByRole("checkbox", { name: "SSH 장비" }).click();
  await screen.getByRole("textbox", { name: "SSH 호스트 또는 ssh 설정 별칭" }).fill("lab");
  await expect.element(screen.getByRole("button", { name: "전체 SSH 점검" })).toBeVisible();
});
