import "~/index.css";
import { FACE_MOTION_RANK, type NtpoBotFaceState } from "@ntpo/client-runtime/ntpoBot";
import { expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import { NtpoBotAvatar } from "./NtpoBotAvatar";

function movingEyes(place: string): number {
  const eyes = document.querySelector(`[data-face-place="${place}"] [data-face-eyes]`);
  return eyes?.getAnimations().filter((animation) => animation.playState === "running").length ?? 0;
}

function Faces(props: { readonly header: NtpoBotFaceState; readonly list: NtpoBotFaceState }) {
  return (
    <>
      <div data-face-place="header">
        <NtpoBotAvatar
          state={props.header}
          motion={{ rank: FACE_MOTION_RANK.header, since: null }}
        />
      </div>
      <div data-face-place="list">
        <NtpoBotAvatar state={props.list} motion={{ rank: FACE_MOTION_RANK.list, since: null }} />
      </div>
    </>
  );
}

it("moves only the chat header face when the header and the sidebar both show work, then hands over", async () => {
  await using screen = await render(<Faces header="working" list="working" />, { router: false });
  await vi.waitFor(() => expect(movingEyes("header")).toBe(1));
  expect(movingEyes("list")).toBe(0);
  await screen.rerender(<Faces header="idle" list="working" />);
  await vi.waitFor(() => expect(movingEyes("list")).toBe(1));
  expect(movingEyes("header")).toBe(0);
});

it("stops the moving face when it unmounts", async () => {
  const screen = await render(<Faces header="reading" list="idle" />, { router: false });
  await vi.waitFor(() => expect(movingEyes("header")).toBe(1));
  const eyes = document.querySelector("[data-face-place='header'] [data-face-eyes]");
  await screen[Symbol.asyncDispose]();
  expect(eyes?.getAnimations().length ?? 0).toBe(0);
});

it("stops while the tab is hidden and resumes when it shows again", async () => {
  let state: DocumentVisibilityState = "visible";
  using _visibility = vi.spyOn(document, "visibilityState", "get").mockImplementation(() => state);
  await using _screen = await render(<Faces header="working" list="idle" />, { router: false });
  await vi.waitFor(() => expect(movingEyes("header")).toBe(1));
  state = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.waitFor(() => expect(movingEyes("header")).toBe(0));
  state = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.waitFor(() => expect(movingEyes("header")).toBe(1));
});

it("holds still when the person turns on reduced motion", async () => {
  const query = new EventTarget() as EventTarget & { matches: boolean };
  query.matches = false;
  const original = window.matchMedia.bind(window);
  using _media = vi
    .spyOn(window, "matchMedia")
    .mockImplementation((media: string) =>
      media.includes("prefers-reduced-motion")
        ? (query as unknown as MediaQueryList)
        : original(media),
    );
  await using _screen = await render(<Faces header="working" list="idle" />, { router: false });
  await vi.waitFor(() => expect(movingEyes("header")).toBe(1));
  query.matches = true;
  query.dispatchEvent(new Event("change"));
  await vi.waitFor(() => expect(movingEyes("header")).toBe(0));
});

it("keeps one running animation, never restarted, while the page re-renders around a moving face", async () => {
  await using screen = await render(<Faces header="working" list="idle" />, { router: false });
  await vi.waitFor(() => expect(movingEyes("header")).toBe(1));
  const eyes = document.querySelector("[data-face-place='header'] [data-face-eyes]");
  const first = eyes?.getAnimations()[0];
  for (let pass = 0; pass < 5; pass++)
    await screen.rerender(<Faces header="working" list="idle" />);
  expect(eyes?.getAnimations()).toEqual([first]);
  expect(first?.playState).toBe("running");
});

it("draws an emoji avatar in place of the face, keeps its state, and leaves the motion to a drawn face", async () => {
  await using screen = await render(
    <>
      <div data-face-place="header">
        <NtpoBotAvatar
          state="working"
          emoji="🐙"
          motion={{ rank: FACE_MOTION_RANK.header, since: null }}
        />
      </div>
      <div data-face-place="list">
        <NtpoBotAvatar state="working" motion={{ rank: FACE_MOTION_RANK.list, since: null }} />
      </div>
    </>,
    { router: false },
  );
  const header = screen.container.querySelector("[data-face-place='header'] [role='img']");
  expect(header?.getAttribute("aria-label")).toBe("Working");
  expect(header?.textContent).toBe("🐙");
  expect(header?.querySelector("[data-face]")).toBeNull();
  await vi.waitFor(() => expect(movingEyes("list")).toBe(1));
});

it("separates an accent from its status ring and outlines the waiting dot on the surface", async () => {
  const accent = { background: "#2F6FED", foreground: "#FFFFFF" } as const;
  await using screen = await render(
    <div data-surface className="bg-popover p-2">
      <div data-avatar="accent">
        <NtpoBotAvatar state="failed" emoji="R" accent={accent} surface="popover" />
      </div>
      <div data-avatar="neutral">
        <NtpoBotAvatar state="failed" />
      </div>
      <div data-avatar="waiting">
        <NtpoBotAvatar state="waiting" emoji="R" accent={accent} surface="popover" />
      </div>
    </div>,
    { router: false },
  );
  const surfaceElement = screen.container.querySelector<HTMLElement>("[data-surface]");
  const colored = screen.container.querySelector('[data-avatar="accent"] [role="img"]');
  const fill = colored?.querySelector<HTMLElement>("[data-ntpo-avatar-fill]");
  if (!surfaceElement || !(colored instanceof HTMLElement) || !fill)
    throw new Error("Expected the surface and the accent avatar");
  const surface = getComputedStyle(surfaceElement).backgroundColor;
  const ring = getComputedStyle(colored);
  expect(surface).not.toBe("rgba(0, 0, 0, 0)");
  expect(Number.parseFloat(ring.borderLeftWidth)).toBeCloseTo(1, 1);
  expect(Number.parseFloat(ring.borderRightWidth)).toBeCloseTo(1, 1);
  expect(ring.borderLeftColor).not.toBe(surface);
  const outer = colored.getBoundingClientRect();
  const inner = fill.getBoundingClientRect();
  expect(inner.left - outer.left - Number.parseFloat(ring.borderLeftWidth)).toBeCloseTo(1, 1);
  expect(outer.right - inner.right - Number.parseFloat(ring.borderRightWidth)).toBeCloseTo(1, 1);
  expect(ring.backgroundColor).toBe(surface);
  expect(getComputedStyle(fill).backgroundColor).toBe("rgb(47, 111, 237)");
  expect(
    screen.container.querySelector('[data-avatar="neutral"] [data-ntpo-avatar-fill]'),
  ).toBeNull();
  const dot = screen.container.querySelector<HTMLElement>(
    '[data-avatar="waiting"] [data-ntpo-waiting-dot]',
  );
  if (!dot) throw new Error("Expected the waiting dot");
  expect(Number.parseFloat(getComputedStyle(dot).borderTopWidth)).toBeGreaterThan(0);
  expect(getComputedStyle(dot).borderTopColor).toBe(surface);
});

it("renders Treble-Crest Bot with unique masks, all 7 eye states, and light/dark amber contrast", async () => {
  const allStates: ReadonlyArray<NtpoBotFaceState> = [
    "idle",
    "sleeping",
    "reading",
    "working",
    "finished",
    "waiting",
    "failed",
  ];
  await using screen = await render(
    <div>
      {allStates.map((s) => (
        <div key={s} data-state-sample={s}>
          <NtpoBotAvatar state={s} />
        </div>
      ))}
      <div className="dark" data-theme-box="dark">
        <NtpoBotAvatar state="waiting" />
      </div>
    </div>,
    { router: false },
  );

  const maskIds = [...screen.container.querySelectorAll("mask")].map((el) => el.id);
  expect(maskIds.length).toBe(8);
  expect(new Set(maskIds).size).toBe(8);

  const variantOf = (s: NtpoBotFaceState) =>
    screen.container
      .querySelector(`[data-state-sample="${s}"] [data-bot-mark]`)
      ?.getAttribute("data-bot-mark");
  const eyesOf = (s: NtpoBotFaceState) =>
    screen.container
      .querySelector(`[data-state-sample="${s}"] [data-bot-mark]`)
      ?.getAttribute("data-bot-eyes");
  expect(variantOf("idle")).toBe("idle");
  expect(eyesOf("idle")).toBe("idle");
  expect(variantOf("sleeping")).toBe("idle");
  expect(eyesOf("sleeping")).toBe("sleeping");
  expect(variantOf("reading")).toBe("working");
  expect(variantOf("working")).toBe("working");
  expect(variantOf("finished")).toBe("done");
  expect(eyesOf("finished")).toBe("done");
  expect(variantOf("waiting")).toBe("waiting");
  expect(eyesOf("waiting")).toBe("waiting");
  expect(variantOf("failed")).toBe("failed");
  expect(eyesOf("failed")).toBe("failed");

  const lightWait = screen.container.querySelector<SVGCircleElement>(
    '[data-state-sample="waiting"] [data-bot-waiting-center]',
  );
  const darkWait = screen.container.querySelector<SVGCircleElement>(
    '[data-theme-box="dark"] [data-bot-waiting-center]',
  );
  if (!lightWait || !darkWait) throw new Error("Expected light and dark waiting centers");
  expect(getComputedStyle(lightWait).fill).toBe("rgb(217, 119, 6)");
  expect(getComputedStyle(darkWait).fill).toBe("rgb(245, 158, 11)");
  expect(
    screen.container.querySelector('[data-state-sample="waiting"] [data-ntpo-waiting-dot]'),
  ).toBeNull();
});
