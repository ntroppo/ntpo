import { expect, it, vi } from "vite-plus/test";
import type { AnyRouter } from "@tanstack/react-router";
import { useGlobalAgentStore } from "../globalAgentStore";
import * as context from "./useHandleNewThread";
import { createStartChatNew } from "./useStartChatNew";

it("opens the start page instead of creating a draft, leaving the bot view", async () => {
  const navigate = vi.fn(async () => {});
  using draftContext = vi.spyOn(context, "readNewThreadContext");
  const previous = useGlobalAgentStore.getState().mode;
  useGlobalAgentStore.getState().setMode("bot");
  try {
    await createStartChatNew({ navigate } as unknown as AnyRouter)();
    expect(navigate).toHaveBeenCalledWith({ to: "/" });
    expect(useGlobalAgentStore.getState().mode).toBe("thread");
    expect(draftContext).not.toHaveBeenCalled();
  } finally {
    useGlobalAgentStore.setState({ mode: previous });
  }
});
