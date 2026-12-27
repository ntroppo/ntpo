import { describe, expect, it } from "vite-plus/test";
import { parseAndSanitizeSvg, serializeSafeSvg } from "./markdownSvgModel";

describe("parseAndSanitizeSvg", () => {
  it("parses valid architecture SVG and preserves safe geometry, gradients, and text", () => {
    const input = `
      <svg viewBox="0 0 320 120" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="accentGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#2563eb"/>
            <stop offset="100%" stop-color="#10b981"/>
          </linearGradient>
        </defs>
        <rect x="16" y="24" width="120" height="56" rx="10" fill="url(#accentGrad)" stroke="currentColor" stroke-width="1.5"/>
        <text x="76" y="56" text-anchor="middle" font-size="13" fill="currentColor">SSH Agent &amp; UI</text>
      </svg>
    `;
    const tree = parseAndSanitizeSvg(input);
    expect(tree).not.toBeNull();
    expect(tree?.attrs.viewBox).toBe("0 0 320 120");
    const serialized = tree ? serializeSafeSvg(tree) : "";
    expect(serialized).toContain('fill="url(#accentGrad)"');
    expect(serialized).toContain("SSH Agent &amp; UI");
    expect(serialized).toContain('xmlns="http://www.w3.org/2000/svg"');
  });

  it("strips script, foreignObject, event handlers, and external/javascript URLs", () => {
    const hostile = `
      <svg viewBox="0 0 200 100" onload="alert(1)">
        <script>alert("xss")</script>
        <foreignObject width="100" height="50"><div>evil</div></foreignObject>
        <rect x="10" y="10" width="80" height="40" onclick="steal()" fill="url(https://evil.example/a)" stroke="javascript:alert(1)"/>
        <image href="https://evil.example/track.png" width="10" height="10"/>
        <circle cx="140" cy="40" r="20" fill="currentColor"/>
      </svg>
    `;
    const tree = parseAndSanitizeSvg(hostile);
    expect(tree).not.toBeNull();
    const out = tree ? serializeSafeSvg(tree) : "";
    expect(out).not.toContain("<script");
    expect(out).not.toContain("foreignObject");
    expect(out).not.toContain("onload");
    expect(out).not.toContain("onclick");
    expect(out).not.toContain("javascript:");
    expect(out).not.toContain("evil.example");
    expect(out).not.toContain("<image");
    expect(out).toContain("<circle");
  });

  it("derives viewBox from numeric width/height and rejects non-SVG or oversized input", () => {
    const derived = parseAndSanitizeSvg(
      `<svg width="240" height="80"><rect width="20" height="20"/></svg>`,
    );
    expect(derived?.attrs.viewBox).toBe("0 0 240 80");

    expect(parseAndSanitizeSvg(`<div>not svg</div>`)).toBeNull();
    expect(parseAndSanitizeSvg(`<svg><rect width="10" height="10"/></svg>`)).toBeNull();
    expect(
      parseAndSanitizeSvg(`<svg viewBox="0 0 10 10">${"<rect/>".repeat(401)}</svg>`),
    ).toBeNull();
  });
});
