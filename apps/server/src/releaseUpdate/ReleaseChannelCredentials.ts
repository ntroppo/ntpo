import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as Redacted from "effect/Redacted";

import * as GitHubCredentials from "@ntpo/source-control-github/server/GitHubCredentials";

import { ReleaseChannelUnauthenticatedError } from "./ReleaseUpdateErrors.ts";

export class ReleaseChannelCredentials extends Context.Service<
  ReleaseChannelCredentials,
  {
    readonly token: (
      host: string,
    ) => Effect.Effect<Redacted.Redacted<string>, ReleaseChannelUnauthenticatedError>;
  }
>()("ntpo/releaseUpdate/ReleaseChannelCredentials") {}

export const layerGitHub = Layer.effect(
  ReleaseChannelCredentials,
  Effect.gen(function* () {
    const credentials = yield* GitHubCredentials.GitHubCredentials;
    return ReleaseChannelCredentials.of({
      token: Effect.fn("ReleaseChannelCredentials.token")(function* (host) {
        const credential = yield* credentials
          .get(host)
          .pipe(
            Effect.mapError((cause) => new ReleaseChannelUnauthenticatedError({ host, cause })),
          );
        return credential.token;
      }),
    });
  }),
);
