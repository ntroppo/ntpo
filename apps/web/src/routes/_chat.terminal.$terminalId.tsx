import { createFileRoute } from "@tanstack/react-router";

// The parent keeps the terminal surfaces mounted when another workspace is active.
export const Route = createFileRoute("/_chat/terminal/$terminalId")({
  component: () => null,
});
