import type { ProviderDriverKind } from "@ntpo/contracts";
import * as ProviderAdapter from "@ntpo/provider-core/server/ProviderAdapter";

export const makePiProtocolError =
  (driver: ProviderDriverKind) => (detail: string, payload?: unknown) =>
    new ProviderAdapter.ProviderAdapterProtocolError({
      driver,
      detail,
      ...(payload === undefined ? {} : { payload }),
    });
