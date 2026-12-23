import * as NodeVM from "node:vm";
import { describe, expect, it } from "vite-plus/test";
import {
  htmlRenderShortcutsMessages,
  injectHtmlRenderBootstrap,
  readHtmlRenderImageRequest,
  readHtmlRenderKeyDown,
} from "./htmlRender.ts";

const shortcut = { key: "k", metaKey: true, ctrlKey: false, shiftKey: false, altKey: false };

// Execute the published bridge, including its delayed key listener, without a browser's UI.
function pageBridge() {
  const listeners = new Map<string, Array<(event: Record<string, unknown>) => void>>();
  const messages: Array<{ method: string; params: Record<string, unknown> }> = [];
  const timers: Array<() => void> = [];
  const parent = { postMessage: (message: (typeof messages)[number]) => messages.push(message) };
  const window = {
    parent,
    addEventListener: (type: string, fn: (event: Record<string, unknown>) => void) => {
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
    },
    removeEventListener: (type: string, fn: (event: Record<string, unknown>) => void) => {
      const list = listeners.get(type);
      if (list) list.splice(list.indexOf(fn), 1);
    },
  };
  const image = {
    tagName: "IMG",
    src: "https://example.com/chart.png",
    alt: "Chart",
    closest: () => null,
  };
  const document = {
    getElementById: () => ({ textContent: "" }),
    addEventListener: () => {},
    images: [image],
  };
  const html = injectHtmlRenderBootstrap("<p>Saved page</p>");
  const script = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1];
  expect(script).toBeDefined();
  NodeVM.runInNewContext(script!, {
    window,
    document,
    location: { hash: "" },
    setTimeout: (fn: () => void) => timers.push(fn),
  });
  const dispatch = (type: string, event: Record<string, unknown>) => {
    const list = listeners.get(type) ?? [];
    // Listeners added during capture run in the later bubble phase of the same dispatch.
    for (let index = 0; index < list.length; index++) list[index]!(event);
    for (const fn of timers.splice(0)) fn();
  };
  return {
    messages,
    // Without methods, sends exactly what a current client sends.
    shortcuts: (
      methods: ReadonlyArray<string> = htmlRenderShortcutsMessages([], []).map((m) => m.method),
      source: unknown = parent,
    ) => {
      for (const method of methods)
        dispatch("message", {
          source,
          data: { jsonrpc: "2.0", method, params: { shortcuts: [shortcut], blocked: [] } },
        });
    },
    key: () => {
      const event = {
        ...shortcut,
        key: "k",
        code: "KeyK",
        repeat: false,
        isTrusted: true,
        isComposing: false,
        defaultPrevented: false,
        composedPath: () => [],
        getModifierState: () => false,
        preventDefault() {
          this.defaultPrevented = true;
        },
      };
      dispatch("keydown", event);
      return event.defaultPrevented;
    },
    image: () =>
      dispatch("click", {
        isTrusted: true,
        defaultPrevented: false,
        button: 0,
        composedPath: () => [image],
      }),
  };
}

describe("HTML bridge", () => {
  it("a current client and a new page speak only ntpo/", () => {
    const page = pageBridge();
    page.shortcuts();
    expect(page.key()).toBe(true);
    page.image();
    expect(page.messages.map((message) => message.method)).toEqual([
      "ntpo/notifications/keydown",
      "ntpo/notifications/open-image",
    ]);
  });

  it("an image click before any shortcuts arrive uses ntpo/", () => {
    const page = pageBridge();
    page.image();
    expect(page.messages.map((message) => message.method)).toEqual([
      "ntpo/notifications/open-image",
    ]);
  });

  it("does not configure shortcuts from an unrelated frame or unknown method", () => {
    const page = pageBridge();
    page.shortcuts(["ntpo/notifications/shortcuts"], {});
    page.shortcuts(["other/notifications/shortcuts"]);
    page.shortcuts(["t3/notifications/shortcuts"]);
    expect(page.key()).toBe(false);
    expect(page.messages).toEqual([]);
  });

  it("rejects t3/ event payloads", () => {
    expect(
      readHtmlRenderKeyDown({
        jsonrpc: "2.0",
        method: "t3/notifications/keydown",
        params: { ...shortcut, code: "KeyK" },
      }),
    ).toBeUndefined();
    expect(
      readHtmlRenderImageRequest({
        jsonrpc: "2.0",
        method: "t3/notifications/open-image",
        params: { src: "https://example.com/image.png" },
      }),
    ).toBeUndefined();
  });

  it.each(["ntpo"])("validates %s event payloads", (prefix) => {
    expect(
      readHtmlRenderKeyDown({
        jsonrpc: "2.0",
        method: `${prefix}/notifications/keydown`,
        params: { ...shortcut, code: "KeyK" },
      })?.key,
    ).toBe("k");
    expect(
      readHtmlRenderImageRequest({
        jsonrpc: "2.0",
        method: `${prefix}/notifications/open-image`,
        params: { src: "https://example.com/image.png" },
      })?.images[0]?.name,
    ).toBe("Image");
    expect(
      readHtmlRenderKeyDown({
        jsonrpc: "1.0",
        method: `${prefix}/notifications/keydown`,
        params: { ...shortcut, code: "KeyK" },
      }),
    ).toBeUndefined();
    expect(
      readHtmlRenderKeyDown({
        jsonrpc: "2.0",
        method: `${prefix}/notifications/keydown`,
        params: { key: 1 },
      }),
    ).toBeUndefined();
    expect(
      readHtmlRenderImageRequest({
        jsonrpc: "2.0",
        method: `${prefix}/notifications/open-image`,
        params: { src: "javascript:alert(1)" },
      }),
    ).toBeUndefined();
  });
});
