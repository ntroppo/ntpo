import { expect, it, vi } from "vite-plus/test";
import { state, setupSshComposer, id, store } from "~/test/sshComposerFixture";
import { act } from "../../../test/render";

const voice = vi.hoisted(() => ({
  phase: "recording" as "idle" | "preparing" | "recording" | "transcribing" | "error",
  start: vi.fn(),
  cancel: vi.fn(),
  settings: vi.fn(),
}));

vi.mock("./MessagesTimeline", () => ({ MessagesTimeline: () => null }));
vi.mock(import("./useComposerVoiceController"), async (original) => {
  const real = await original();
  return {
    ...real,
    useChatComposerVoiceController: (
      ...args: Parameters<typeof real.useChatComposerVoiceController>
    ) => {
      const controller = real.useChatComposerVoiceController(...args);
      const phase = voice.phase;
      return {
        ...controller,
        state: { ...controller.state, phase },
        voiceControl: { ...controller.voiceControl, disabled: false, onClick: voice.start },
        isVoiceStarting: phase === "preparing",
        isVoiceRecording: phase === "recording",
        isVoiceTranscribing: phase === "transcribing",
        isVoiceActive: phase !== "idle" && phase !== "error",
        cancel: voice.cancel,
        validation:
          phase === "error"
            ? () => ({
                message: "Microphone unavailable",
                action: { label: "Open System Settings", onClick: voice.settings },
              })
            : controller.validation,
      };
    },
  };
});
import { ChatComposer } from "./ChatComposer";
const renderComposer = ChatComposer.type;

it("rejects typed and pasted text while voice input owns the composer", async () => {
  voice.phase = "recording";
  await using fixture = await setupSshComposer(true);
  vi.spyOn(ChatComposer, "type").mockImplementation((props) => {
    state.composer = props;
    return renderComposer(props);
  });
  await fixture.mount();
  const before = store().getComposerDraft(id)?.prompt;
  await act(async () => {
    const clipboard = new DataTransfer();
    clipboard.setData("text/plain", " pasted");
    expect(state.composer!.composerRef.current!.insertTextAtEnd(" typed")).toBe(false);
    expect(
      state.composer!.composerRef.current!.pasteTextAtEnd(clipboard, {
        bypassAutoAttachment: false,
      }),
    ).toBe(false);
  });
  expect(store().getComposerDraft(id)?.prompt).toBe(before);
});

it.each(["idle", "preparing", "recording", "transcribing", "error"] as const)(
  "keeps the appropriate microphone controls available while %s",
  async (phase) => {
    voice.phase = phase;
    voice.start.mockClear();
    voice.cancel.mockClear();
    const node = document.createElement("div");
    const close = vi.fn();
    await using fixture = await setupSshComposer(true);
    vi.spyOn(ChatComposer, "type").mockImplementation((props) =>
      renderComposer({ ...props, toolsHost: { node, close } }),
    );
    await fixture.mount();
    const button = 'button[aria-label="Record voice input"]';
    const microphone = node.querySelector<HTMLButtonElement>(button);
    expect(microphone).not.toBeNull();
    const cancel = fixture.container.querySelector<HTMLButtonElement>(
      '[aria-label="Cancel voice recording (Escape)"]',
    );
    expect(!!fixture.container.querySelector(button)).toBe(phase === "error");
    await act(() => microphone?.click());
    if (phase === "idle" || phase === "error") {
      expect(cancel).toBeNull();
      expect(close).toHaveBeenCalledTimes(1);
      expect(voice.start).toHaveBeenCalledTimes(1);
      if (phase === "error") {
        expect(fixture.container.textContent).toContain("Microphone unavailable");
        expect(fixture.container.textContent).toContain("Open System Settings");
      }
    } else {
      expect(close).not.toHaveBeenCalled();
      expect(voice.start).not.toHaveBeenCalled();
      expect(microphone?.disabled).toBe(true);
      await act(() => cancel?.click());
      expect(voice.cancel).toHaveBeenCalledTimes(1);
    }
  },
);
