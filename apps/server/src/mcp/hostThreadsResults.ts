import {
  OrchestratorMcpFailure,
  OrchestratorMcpThreadConfigurationResult,
  OrchestratorMcpThreadConfigureResult,
  OrchestratorMcpThreadInterruptResult,
  OrchestratorMcpThreadListResult,
  type OrchestratorMcpThreadReadInput,
  OrchestratorMcpThreadReadResult,
  OrchestratorMcpThreadRetryResult,
  type OrchestratorMcpThreadSendInput,
  OrchestratorMcpThreadSendResult,
  OrchestratorMcpThreadStatusResult,
  OrchestratorMcpThreadWaitResult,
  type OrchestratorMcpThreadWatch,
} from "@ntpo/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { type LaunchWatch, replicaStatus } from "./launchWatch.ts";
import type * as LaunchWatchService from "./LaunchWatchService.ts";

export const failure = (code: OrchestratorMcpFailure["code"], message: string) =>
  new OrchestratorMcpFailure({ code, message: Array.from(message).slice(0, 2000).join("") });

export const withoutHost = <T extends { readonly host?: unknown; readonly allHosts?: unknown }>(
  input: T,
): Omit<T, "host" | "allHosts"> => {
  const { host: _host, allHosts: _allHosts, ...rest } = input;
  return rest;
};

// A linked host serves a forwarded read as a client read, which starts at the oldest item, so
// afterPosition -1 changes nothing there; older hosts reject -1 and do not know beforePosition.
export const remoteReadArguments = (input: OrchestratorMcpThreadReadInput) => {
  const { afterPosition, beforePosition: _beforePosition, ...rest } = withoutHost(input);
  return afterPosition === undefined || afterPosition < 0 ? rest : { ...rest, afterPosition };
};

export const remoteSendArguments = (input: OrchestratorMcpThreadSendInput) => {
  // A caller's own remoteSender never forwards; this machine adds its own for a thread caller.
  const { remoteSender: _claimed, ...rest } = withoutHost(input);
  return rest;
};

/** Another machine's answer is untrusted: it must decode as the tool's own result. */
export const decodeRemote =
  <A, E>(decode: (value: unknown) => Effect.Effect<A, E>, host: string, tool: string) =>
  (value: unknown) =>
    decode(value).pipe(
      Effect.mapError(() =>
        failure("orchestration_error", `${host} returned a result ${tool} could not read.`),
      ),
    );

export const decodeList = Schema.decodeUnknownEffect(OrchestratorMcpThreadListResult);
export const decodeRead = Schema.decodeUnknownEffect(OrchestratorMcpThreadReadResult);
export const decodeWait = Schema.decodeUnknownEffect(OrchestratorMcpThreadWaitResult);
export const decodeSend = Schema.decodeUnknownEffect(OrchestratorMcpThreadSendResult);
export const decodeInterrupt = Schema.decodeUnknownEffect(OrchestratorMcpThreadInterruptResult);
export const decodeRetry = Schema.decodeUnknownEffect(OrchestratorMcpThreadRetryResult);
export const decodeConfiguration = Schema.decodeUnknownEffect(
  OrchestratorMcpThreadConfigurationResult,
);
export const decodeConfigure = Schema.decodeUnknownEffect(OrchestratorMcpThreadConfigureResult);
export const decodeStatus = Schema.decodeUnknownEffect(OrchestratorMcpThreadStatusResult);

export const iso = (ms: number) => DateTime.formatIso(DateTime.makeUnsafe(ms));

/** A stored watch as the watch tools show it. */
export function watchView(watch: LaunchWatch): OrchestratorMcpThreadWatch {
  return {
    ...(watch.host === null ? {} : { host: watch.host }),
    threadId: watch.threadId,
    title: watch.title,
    pendingRunIds: watch.recovery === undefined ? [...watch.pendingRuns] : [],
    replicaStatus: replicaStatus(watch),
    lastReportedRunId: watch.reportedRuns.at(-1) ?? null,
    hostUnavailableSince: watch.outage === null ? null : iso(watch.outage.since),
    createdAt: iso(watch.createdAt),
    updatedAt: iso(watch.updatedAt),
  };
}

export const storeFailure = (error: LaunchWatchService.LaunchWatchStoreError) =>
  failure("orchestration_error", error.message);
