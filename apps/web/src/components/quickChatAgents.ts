import type { QuickChatDriver } from "~/hooks/useOpenServerChat";
import { AntigravityIcon, ClaudeAI, OpenAI, type Icon } from "./Icons";

export const AGENT_OPTIONS: ReadonlyArray<{
  readonly driver: QuickChatDriver;
  readonly name: string;
  readonly Icon: Icon;
  readonly keywords: string;
}> = [
  {
    driver: "antigravity",
    name: "Antigravity",
    Icon: AntigravityIcon,
    keywords: "antigravity agy gemini google chat agent 대화",
  },
  {
    driver: "claudeAgent",
    name: "Claude",
    Icon: ClaudeAI,
    keywords: "claude anthropic chat agent 대화",
  },
  { driver: "codex", name: "Codex", Icon: OpenAI, keywords: "codex openai chat agent 대화" },
];

export function serverChatLabel(server: string, agent: string, ko: boolean) {
  return ko ? `${server} ${agent} 대화 시작` : `Start ${agent} chat on ${server}`;
}
