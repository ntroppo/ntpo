import * as Schema from "effect/Schema";
import { MasterModelOutput } from "@ntpo/contracts";
import {
  ProviderInstanceId,
  ResearchError,
  type MasterRoute,
  type MasterRequest,
} from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as FileSystem from "effect/FileSystem";
import { masterPrompt } from "../../../../packages/research-workbench-core/src/master.ts";
import { ServerSettingsService } from "../serverSettings.ts";
import { ProviderInstanceRegistry } from "../provider/ProviderInstanceRegistry.ts";
import { TextGeneration } from "../textGeneration/TextGeneration.ts";
import { directPersonSession } from "./ResearchPersonAdmission.ts";
import { SocketSession } from "../auth/SessionSocketLifetime.ts";
import { interviewEffortOption } from "./ResearchInterview.ts";

const encodeResult = Schema.encodeEffect(Schema.fromJsonString(MasterModelOutput));
const unavailable = () =>
  new ResearchError({
    reason: "worker_failed",
    message: "Review unavailable. Check the selected model and connection.",
  });
export const makeMaster = Effect.gen(function* () {
  const session = yield* SocketSession;
  const registry = Option.getOrUndefined(yield* Effect.serviceOption(ProviderInstanceRegistry));
  const service = Option.getOrUndefined(yield* Effect.serviceOption(ServerSettingsService));
  const generation = Option.getOrUndefined(yield* Effect.serviceOption(TextGeneration));
  const fs = Option.getOrUndefined(yield* Effect.serviceOption(FileSystem.FileSystem));
  const models = Effect.fn("ResearchMaster.models")(function* () {
    yield* directPersonSession(session).pipe(Effect.mapError(unavailable));
    if (!registry || !service || !generation?.generateMasterReview || !fs) return [];
    const settings = yield* service.getSettings.pipe(Effect.mapError(unavailable));
    const routes: MasterRoute[] = [];
    for (const entry of yield* registry.listInstances) {
      if (
        !entry.enabled ||
        !entry.textGeneration.generateMasterReview ||
        Object.hasOwn(settings.textGenerators, entry.instanceId)
      )
        continue;
      const s = yield* entry.snapshot.getSnapshot;
      if (
        !s.enabled ||
        !s.installed ||
        s.supportsTextGeneration === false ||
        s.status === "error" ||
        s.status === "disabled" ||
        s.auth.status === "unauthenticated"
      )
        continue;
      for (const model of s.models) {
        if (model.supportsTextGeneration !== false)
          routes.push({
            instanceId: entry.instanceId,
            model: model.slug,
            label: s.displayName ?? s.driver,
            destination: entry.instanceId,
          });
      }
    }
    for (const [key, api] of Object.entries(settings.textGenerators)) {
      if (!api.enabled || !api.model) continue;
      routes.push({
        instanceId: ProviderInstanceId.make(key),
        model: api.model,
        label: api.label ?? api.kind,
        destination: api.baseUrl,
      });
    }
    const preferred = settings.textGenerationModelSelection;
    const rank = (r: MasterRoute) =>
      Number(r.instanceId === preferred?.instanceId && r.model === preferred.model);
    return routes.sort((a, b) => rank(b) - rank(a));
  });
  // The request carries no effort, so it comes from the reviewer chosen in settings.
  const chosenEffort = Effect.fn("ResearchMaster.chosenEffort")(function* (route: MasterRoute) {
    if (!registry || !service || route.destination !== route.instanceId) return null;
    const settings = yield* service.getSettings.pipe(Effect.mapError(unavailable));
    const chosen = settings.researchReviewModelSelection;
    if (chosen?.instanceId !== route.instanceId || chosen.model !== route.model) return null;
    const entry = yield* registry.getInstance(route.instanceId);
    if (!entry) return null;
    const model = (yield* entry.snapshot.getSnapshot).models.find((m) => m.slug === route.model);
    const descriptors = model?.capabilities?.optionDescriptors ?? [];
    for (const { id, value } of chosen.options ?? []) {
      const effort = typeof value === "string" ? interviewEffortOption(descriptors, value) : null;
      if (effort?.id === id) return effort;
    }
    return null;
  });
  const review = Effect.fn("ResearchMaster.review")(function* (input: MasterRequest) {
    const { route, bundle, confirmedBytes } = input;
    if (!fs || !generation?.generateMasterReview) return yield* unavailable();
    const routes = yield* models();
    if (
      !routes.some(
        (r) =>
          r.instanceId === route.instanceId &&
          r.model === route.model &&
          r.destination === route.destination &&
          r.label === route.label,
      )
    )
      return yield* unavailable();
    const prompt = masterPrompt(bundle);
    if (Buffer.byteLength(prompt) !== confirmedBytes || confirmedBytes > 131072)
      return yield* new ResearchError({
        reason: "confirmation_required",
        message: "Review the evidence again.",
      });
    const effort = yield* chosenEffort(route);
    const cwd = yield* fs
      .makeTempDirectoryScoped({ prefix: "ntpo-master-" })
      .pipe(Effect.mapError(unavailable));
    const result = yield* generation
      .generateMasterReview({
        cwd,
        prompt,
        modelSelection: {
          instanceId: route.instanceId,
          model: route.model,
          ...(effort ? { options: [effort] } : {}),
        },
      })
      .pipe(Effect.mapError(unavailable));
    if (Buffer.byteLength(yield* encodeResult(result).pipe(Effect.mapError(unavailable))) > 262144)
      return yield* new ResearchError({ reason: "too_large", message: "Review too large." });
    return result;
  });
  const request = (input: MasterRequest) =>
    Effect.scoped(review(input)).pipe(
      Effect.timeout("180 seconds"),
      Effect.catchTags({ TimeoutError: () => Effect.fail(unavailable()) }),
    );
  return { models, request };
});
