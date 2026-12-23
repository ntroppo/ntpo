import {
  RelayClientInstallFailedError,
  type RelayClientInstallProgressEvent,
} from "@ntpo/contracts";
import { NTPO_CONNECT_COMING_SOON, isNtpoConnectEnabled } from "@ntpo/shared/ntpoConnect";
import type { RelayClient } from "@ntpo/shared/relayClient";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";

export const installRelayClient = (relayClient: RelayClient["Service"]) =>
  !isNtpoConnectEnabled()
    ? Stream.fail(
        new RelayClientInstallFailedError({
          reason: "unsupported_platform",
          message: `${NTPO_CONNECT_COMING_SOON.title} is ${NTPO_CONNECT_COMING_SOON.status.toLowerCase()}. ${NTPO_CONNECT_COMING_SOON.description}`,
        }),
      )
    : Stream.callback<RelayClientInstallProgressEvent, RelayClientInstallFailedError>((queue) =>
        relayClient
          .installWithProgress((event) => Queue.offer(queue, event).pipe(Effect.asVoid))
          .pipe(
            Effect.flatMap((status) =>
              Queue.offer(queue, {
                type: "complete",
                status,
              }),
            ),
            Effect.catchTags({
              RelayClientInstallError: (error) =>
                Queue.fail(
                  queue,
                  new RelayClientInstallFailedError({
                    reason: error.reason,
                    message: error.message,
                  }),
                ),
            }),
            Effect.andThen(Queue.end(queue)),
            Effect.forkScoped,
          ),
      );
