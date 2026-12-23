/**
 * A bot turn's model: the member's own, then the ntpo bot setting, then the default. Callers take
 * the first candidate their own check accepts. Main has no own model, so its order is unchanged.
 */
import type { ModelSelection, ServerSettings } from "@ntpo/contracts";
import { resolveNtpoBotModelSelection } from "@ntpo/shared/serverSettings";
import * as Effect from "effect/Effect";

const botModelCandidates = (
  memberModel: ModelSelection | null,
  settings: ServerSettings,
): ReadonlyArray<ModelSelection> => [
  ...(memberModel === null ? [] : [memberModel]),
  ...(settings.ntpoBotModelSelection === null ? [] : [settings.ntpoBotModelSelection]),
];

const botDefaultModel = (settings: ServerSettings) =>
  resolveNtpoBotModelSelection({ ...settings, ntpoBotModelSelection: null });

/** The first candidate `offered` accepts, else the default; a skipped one is logged. */
export const chooseBotModel = Effect.fn("channelBotModel.choose")(function* <E, R>(
  memberModel: ModelSelection | null,
  settings: ServerSettings,
  offered: (selection: ModelSelection) => Effect.Effect<boolean, E, R>,
) {
  for (const candidate of botModelCandidates(memberModel, settings)) {
    if (yield* offered(candidate)) return candidate;
    yield* Effect.logWarning("NTPO Bot model is not available here; trying the next one", {
      instanceId: candidate.instanceId,
      model: candidate.model,
    });
  }
  return botDefaultModel(settings);
});
