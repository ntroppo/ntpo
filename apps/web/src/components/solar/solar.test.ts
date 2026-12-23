import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";

import * as icons from "./index";
import type { IconNode } from "./iconNode";
import { CONTEXT_MENU_ICONS, iconSvgMarkup } from "./nodes";
import * as solar from "./solar.generated";
import generatedSource from "./solar.generated.ts?raw";

const VALID_TAGS = new Set(["path", "circle", "rect", "ellipse"]);

function checkRange(value: number) {
  expect(Number.isFinite(value)).toBe(true);
  expect(value).toBeGreaterThanOrEqual(0);
  expect(value).toBeLessThanOrEqual(24);
}

describe("Precision Line icon system", () => {
  it("replaces every key in solar.generated.ts with 24x24 Precision Line nodes and zero Solar comments", () => {
    expect(generatedSource).not.toMatch(/480 Design|CC BY|Solar icon|\/\/|\/\*/);

    const entries = Object.entries(solar) as Array<[string, IconNode]>;
    expect(entries.length).toBeGreaterThanOrEqual(212);

    for (const [key, node] of entries) {
      expect(Array.isArray(node), key).toBe(true);
      expect(node.length, key).toBeGreaterThan(0);
      for (const [tag, attrs] of node) {
        expect(VALID_TAGS.has(tag), `${key}:${tag}`).toBe(true);
        expect(attrs["stroke-width"], `${key} outline stroke-width`).toBeUndefined();
        if (attrs.cx !== undefined) checkRange(Number(attrs.cx));
        if (attrs.cy !== undefined) checkRange(Number(attrs.cy));
        if (attrs.x !== undefined) checkRange(Number(attrs.x));
        if (attrs.y !== undefined) checkRange(Number(attrs.y));
        if (attrs.d !== undefined) {
          expect(attrs.d.length, `${key} path`).toBeGreaterThan(3);
        }
      }
    }
  });

  it("renders all exported *Icon components with 1.5px round stroke defaults and explicit override support", () => {
    const componentEntries = Object.entries(icons).filter(([name]) => name.endsWith("Icon"));
    expect(componentEntries.length).toBeGreaterThan(150);

    for (const [name, Component] of componentEntries) {
      const Icon = Component as icons.IconComponent;
      const defaultMarkup = renderToStaticMarkup(createElement(Icon));
      expect(defaultMarkup, name).toContain('viewBox="0 0 24 24"');
      expect(defaultMarkup, name).toContain('stroke-width="1.5"');
      expect(defaultMarkup, name).toContain('stroke-linecap="round"');
      expect(defaultMarkup, name).toContain('stroke-linejoin="round"');
      expect(defaultMarkup, name).toContain(`data-icon="${name}"`);

      const overriddenMarkup = renderToStaticMarkup(createElement(Icon, { strokeWidth: 2 }));
      expect(overriddenMarkup, `${name} override`).toContain('stroke-width="2"');
    }
  });

  it("renders static context menu SVG markup with 1.5px Precision Line strokes", () => {
    for (const [key, node] of Object.entries(CONTEXT_MENU_ICONS)) {
      const svg = iconSvgMarkup(node);
      expect(svg, key).toContain('viewBox="0 0 24 24"');
      expect(svg, key).toContain('stroke-width="1.5"');
      expect(svg, key).toContain('stroke-linecap="round"');
      expect(svg, key).toContain('stroke-linejoin="round"');
    }
  });

  it("provides semantic Precision Line icons for Compass, SSH, Diff, NewChat, Terminal, Bot, and Stop", () => {
    const compassSvg = renderToStaticMarkup(createElement(icons.CompassIcon));
    const targetSvg = renderToStaticMarkup(createElement(icons.TargetIcon));
    expect(compassSvg).not.toBe(targetSvg);

    const fileDiffSvg = renderToStaticMarkup(createElement(icons.FileDiffIcon));
    const fileTextSvg = renderToStaticMarkup(createElement(icons.FileTextIcon));
    expect(fileDiffSvg).not.toBe(fileTextSvg);

    const sshSvg = renderToStaticMarkup(createElement(icons.SshIcon));
    expect(sshSvg).toContain('data-icon="SshIcon"');

    const newChatSvg = renderToStaticMarkup(createElement(icons.MessageSquarePlusIcon));
    expect(newChatSvg).toContain('data-icon="MessageSquarePlusIcon"');

    const terminalSvg = renderToStaticMarkup(createElement(icons.TerminalIcon));
    expect(terminalSvg).toContain('rect x="2.25" y="4.5"');

    const stopSvg = renderToStaticMarkup(createElement(icons.SquareIcon));
    expect(stopSvg).toContain('rect x="5.25" y="5.25" width="13.5" height="13.5"');
  });
});
