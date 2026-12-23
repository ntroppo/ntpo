import type { OrchestrationMessageContext, OrchestrationV2Command } from "@ntpo/contracts";
import type * as DateTime from "effect/DateTime";

/**
 * Attribution only the server sets: a remote sender comes only from an agent-created send this
 * server accepted, so a client cannot claim one. An edit (`stored` given) keeps the sender the
 * message was sent with and gains none.
 */
export function withServerAttribution<
  C extends {
    readonly context?: OrchestrationMessageContext | undefined;
    readonly createdBy?: string | undefined;
  },
>(next: C, stored?: { readonly context?: OrchestrationMessageContext | undefined }): C {
  if (next.context === undefined) return next;
  const { remoteSender: claimed, ...context } = next.context;
  const kept =
    stored === undefined
      ? next.createdBy === "agent"
        ? claimed
        : undefined
      : stored.context?.remoteSender;
  return { ...next, context: kept === undefined ? context : { ...context, remoteSender: kept } };
}

/** A queued message after an edit: the edit's text, files and context, with the attribution it was sent with. */
export function editedQueuedPayload<
  S extends {
    readonly text: string;
    readonly context?: OrchestrationMessageContext | undefined;
    readonly updatedAt: DateTime.Utc;
  },
>(
  stored: S,
  edit: { readonly text: string; readonly context?: OrchestrationMessageContext | undefined },
  attachments: object,
  updatedAt: DateTime.Utc,
): S {
  return withServerAttribution(
    {
      ...stored,
      text: edit.text,
      ...attachments,
      ...(edit.context ? { context: edit.context } : {}),
      updatedAt,
    },
    stored,
  );
}

export const rootDispatchAttribution = (
  command: Extract<OrchestrationV2Command, { type: "message.dispatch" }>,
) => ({
  createdBy: command.createdBy,
  creationSource: command.creationSource,
  ...(command.ingress === undefined ? {} : { ingress: command.ingress }),
  ...(command.scheduledTaskId === undefined ? {} : { scheduledTaskId: command.scheduledTaskId }),
  ...(command.senderThreadId === undefined ? {} : { senderThreadId: command.senderThreadId }),
});
