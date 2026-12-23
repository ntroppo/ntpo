import type { CSSProperties } from "react";

import antigravity from "./logos/antigravity-color.svg?url";
import claude from "./logos/claude-color.svg?url";
import chatgpt from "./logos/chatgpt.svg?url";
import cursor from "./logos/cursor.svg?url";
import grok from "./logos/grok.svg?url";
import opencodeDark from "./logos/opencode-dark.svg?url";
import opencodeLight from "./logos/opencode-light.svg?url";
import opengateway from "./logos/opengateway.svg?url";
import openrouterDark from "./logos/openrouter-dark.svg?url";
import openrouterLight from "./logos/openrouter-light.svg?url";
import pi from "./logos/pi.svg?url";

// A mask lets single-color marks follow the surface contrast, including custom themes.
const ink = (url: string): CSSProperties => ({
  backgroundColor: "currentColor",
  mask: `url("${url}") center / contain no-repeat`,
});

const colored = (light: string, dark = light) =>
  ({ "--logo-light": `url("${light}")`, "--logo-dark": `url("${dark}")` }) as CSSProperties;

const logos = new Map([
  ["codex", ink(chatgpt)],
  ["claudeAgent", colored(claude)],
  ["claudeCloud", colored(claude)],
  ["cursor", colored(cursor)],
  ["cursorCloud", colored(cursor)],
  ["grok", ink(grok)],
  ["opencode", colored(opencodeLight, opencodeDark)],
  ["openrouter", colored(openrouterLight, openrouterDark)],
  ["opengateway", colored(opengateway)],
  ["antigravity", colored(antigravity)],
  ["pi", ink(pi)],
]);

export function providerLogoStyle(driver: string) {
  return logos.get(driver);
}
