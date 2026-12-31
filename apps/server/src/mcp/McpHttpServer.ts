import * as ResearchMemoryHandlers from "./toolkits/research/handlers.ts";
import { ResearchMemoryToolkit } from "./toolkits/research/tools.ts";
import { guardedToolRegistration } from "./McpSessionCut.ts";
import { layerResearchToolkit } from "./ResearchMcpRegistration.ts";

import { listingChanges } from "./toolListing.ts";
import * as Settings from "../serverSettings.ts";
import { forwardedContentRegistration } from "./toolkits/agentSurface/forwardedContent.ts";
import { surfaceArgumentAliases } from "./toolkits/agentSurface/argumentAliases.ts";
import { AgentSurfaceToolkit } from "./toolkits/agentSurface/tools.ts";
import * as AgentSurfaceHandlers from "./toolkits/agentSurface/handlers.ts";
import { WorkspaceToolkit } from "./toolkits/workspace/tools.ts";
import * as WorkspaceHandlers from "./toolkits/workspace/handlers.ts";
import * as AgentWorkspace from "./AgentWorkspaceMcpService.ts";
import * as AgentWorkspaceAccess from "./AgentWorkspaceTerminalAccess.ts";
import * as AgentWorkspaceAudit from "./AgentWorkspaceTerminalAudit.ts";
import * as AgentTerminal from "./AgentTerminalMcpService.ts";
import { TerminalToolkit } from "./toolkits/terminal/tools.ts";
import * as TerminalHandlers from "./toolkits/terminal/handlers.ts";
import {
  asNestedCall,
  listedRegistration,
  registeredToolName,
  ToolDispatch,
} from "./ToolDispatch.ts";
import {
  argumentKeys,
  encodeReferenceRefusal,
  keepingRefusalCode,
  refusalResult,
  undeclaredArgumentsResult,
} from "./toolRefusals.ts";
import { DecisionToolkit } from "./toolkits/decision/tools.ts";
import * as DecisionHandlers from "./toolkits/decision/handlers.ts";
import * as Profiles from "../ntpoclaw/PermissionProfiles.ts";
import { OrchestratorMcpFailure } from "@ntpo/contracts";
import { llmsTxtCaller, llmsTxtResponse } from "./llmsTxtResponse.ts";
import * as Context from "effect/Context";

import * as Effect from "effect/Effect";

import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import * as Schema from "effect/Schema";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import { AiError, McpProtocol, McpSchema, McpServer, Tool, Toolkit } from "effect/ai";
import { HttpRouter, HttpServerRequest } from "effect/http";
import * as ConnectionHandlers from "./toolkits/connection/handlers.ts";
import { ConnectionToolkit } from "./toolkits/connection/tools.ts";
import * as MemoryHandlers from "./toolkits/memory/handlers.ts";
import { MemoryToolkit } from "./toolkits/memory/tools.ts";
import * as MemoryAdministrationHandlers from "./toolkits/memoryAdministration/handlers.ts";
import { MemoryAdministrationToolkit } from "./toolkits/memoryAdministration/tools.ts";
import * as NoteHandlers from "./toolkits/note/handlers.ts";

import { NoteToolkit } from "./toolkits/note/tools.ts";

import packageJson from "../../package.json" with { type: "json" };

import * as DeviceService from "../device/DeviceService.ts";
import * as HtmlRender from "../htmlRender/HtmlRender.ts";
import * as ThreadCommandExecutor from "../orchestration-v2/ThreadCommandExecutor.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as PullRequestWatchService from "../pullRequest/PullRequestWatchService.ts";
import * as RemoteReportService from "../remoteReports/RemoteReportService.ts";
import * as OriginBoundDeleteService from "../remoteReports/OriginBoundDeleteService.ts";
import * as ThreadResultService from "../threadResults/ThreadResultService.ts";
import * as HostStatusMcpService from "./HostStatusMcpService.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as RepositoryInventory from "../project/RepositoryInventory.ts";
import * as RepositoryReferences from "../project/RepositoryReferences.ts";
import * as RepositoryReferenceMcpService from "./RepositoryReferenceMcpService.ts";
import { validateRepositoryReferenceArguments } from "./repositoryReferenceArguments.ts";
import * as RepositoryLaunchMcpService from "./RepositoryLaunchMcpService.ts";
import * as HostPressureMonitor from "../fleet/pressure/HostPressureMonitor.ts";
import * as HostThreadsMcpService from "./HostThreadsMcpService.ts";
import * as HostThreadConfigurationMcpService from "./HostThreadConfigurationMcpService.ts";
import { imageToolFailure, imageToolSuccess } from "./imageToolResult.ts";
import { decodeAsAdvertised } from "./decodeAsAdvertised.ts";
import { advertisedJsonSchema, advertisedRegistration } from "./advertisedJsonSchema.ts";
import * as McpInvocationContext from "./McpInvocationContext.ts";
import { captureRegistrationContext, withRegistrationContext } from "./registrationContext.ts";
import { layerMcpAuthMiddleware, makeMcpAuthMiddleware } from "./McpAuthMiddleware.ts";
import * as McpToolAccess from "./McpToolAccess.ts";
import * as ToolAdmission from "./ToolAdmission.ts";
import * as ChannelSessionReceiptGate from "./ChannelSessionReceiptGate.ts";
import * as OrchestratorMcpService from "./OrchestratorMcpService.ts";
import * as PendingQuestionsMcpService from "./PendingQuestionsMcpService.ts";

import * as ThreadLaunchMcpService from "./ThreadLaunchMcpService.ts";
import * as ThreadDiffMcpService from "./ThreadDiffMcpService.ts";
import * as ThreadMetadataMcpService from "./ThreadMetadataMcpService.ts";
import * as ThreadSearchMcpService from "./ThreadSearchMcpService.ts";
import * as WorktreeInventoryService from "./WorktreeInventoryService.ts";
import * as WorktreeMcpService from "./WorktreeMcpService.ts";
import * as AttachmentHandlers from "./toolkits/attachment/handlers.ts";
import { AttachmentToolkit } from "./toolkits/attachment/tools.ts";
import * as ChannelHandlers from "./toolkits/channel/handlers.ts";
import { ChannelToolkit } from "./toolkits/channel/tools.ts";
import { isServerBotEnabled } from "../channels/channelServerGate.ts";
import * as DeviceHandlers from "./toolkits/device/handlers.ts";
import {
  DeviceScreenshotTool,
  DeviceScreenshotToolkit,
  DeviceStandardToolkit,
} from "./toolkits/device/tools.ts";
import * as EnvironmentHandlers from "./toolkits/environment/handlers.ts";
import { EnvironmentToolkit } from "./toolkits/environment/tools.ts";
import * as FleetHandlers from "./toolkits/fleet/handlers.ts";
import * as FleetHealthHandlers from "./toolkits/fleet/healthHandlers.ts";
import { FleetHealthToolkit } from "./toolkits/fleet/healthTools.ts";
import * as FleetResourcesHandlers from "./toolkits/fleet/resources/handlers.ts";
import { FleetResourcesToolkit } from "./toolkits/fleet/resources/tools.ts";
import { FleetToolkit } from "./toolkits/fleet/tools.ts";
import * as HostStatusHandlers from "./toolkits/hostStatus/handlers.ts";
import { HostStatusToolkit } from "./toolkits/hostStatus/tools.ts";
import * as ThreadDiffHandlers from "./toolkits/threadDiff/handlers.ts";
import { ThreadDiffToolkit } from "./toolkits/threadDiff/tools.ts";
import * as DocsHandlers from "./toolkits/docs/handlers.ts";
import { DocsToolkit } from "./toolkits/docs/tools.ts";
import * as UserDocs from "../userDocs/UserDocs.ts";
import * as HtmlHandlers from "./toolkits/html/handlers.ts";
import * as MessageHandlers from "./toolkits/message/handlers.ts";
import { MessageToolkit } from "./toolkits/message/tools.ts";
import { HtmlPreviewTool, HtmlPreviewToolkit, HtmlRenderToolkit } from "./toolkits/html/tools.ts";
import * as OrchestratorHandlers from "./toolkits/orchestrator/handlers.ts";
import { OrchestratorToolkit } from "./toolkits/orchestrator/tools.ts";

import { refusedToolCallId } from "./mcpAuthResponse.ts";
export { credentialRefusalMessage } from "./mcpAuthResponse.ts";
export { McpClientAuthenticator } from "./McpAuthMiddleware.ts";

import * as ProjectHandlers from "./toolkits/project/handlers.ts";
import { ProjectToolkit } from "./toolkits/project/tools.ts";
import * as ProviderHandlers from "./toolkits/provider/handlers.ts";
import { ProviderToolkit } from "./toolkits/provider/tools.ts";
import * as PullRequestsHandlers from "./toolkits/pullRequests/handlers.ts";
import { PullRequestsToolkit } from "./toolkits/pullRequests/tools.ts";
import * as RemoteReportHandlers from "./toolkits/remoteReport/handlers.ts";
import { RemoteReportToolkit } from "./toolkits/remoteReport/tools.ts";
import * as SshHandlers from "./toolkits/ssh/handlers.ts";
import { SshToolkit } from "./toolkits/ssh/tools.ts";
import * as ThreadLifecycleMcpService from "./ThreadLifecycleMcpService.ts";
import * as ThreadLifecycleHandlers from "./toolkits/threadLifecycle/handlers.ts";
import { ThreadLifecycleToolkit } from "./toolkits/threadLifecycle/tools.ts";
import * as ThreadHandlers from "./toolkits/thread/handlers.ts";
import { ThreadToolkit } from "./toolkits/thread/tools.ts";
import * as WorktreeHandlers from "./toolkits/worktree/handlers.ts";
import { WorktreeToolkit } from "./toolkits/worktree/tools.ts";
import {
  hidePlacementArgument,
  PlacementAdmissionEnabled,
} from "../fleet/admission/PlacementKey.ts";

/**
 * The public registry index for agents. A credential that /mcp would accept
 * filters it further, and one /mcp would refuse gets
 * the same 401.
 */
export const layerLlmsTxtRoute = Layer.unwrap(
  makeMcpAuthMiddleware.pipe(
    Effect.map((authenticate) =>
      HttpRouter.add(
        "GET",
        "/llms.txt",
        Effect.gen(function* () {
          const request = yield* HttpServerRequest.HttpServerRequest;
          if (request.headers.authorization === undefined)
            return llmsTxtResponse({ kind: "anonymous" });
          return yield* authenticate(
            McpInvocationContext.McpInvocationContext.pipe(
              Effect.map((scope) => llmsTxtResponse(llmsTxtCaller(scope))),
            ),
          );
        }),
      ),
    ),
  ),
);

const registerImageTool = Effect.fn("McpHttpServer.registerImageTool")(function* <
  T extends Tool.Any,
  E,
  R,
>(
  tool: T,
  handle: (payload: Schema.Json) => Effect.Effect<{ readonly encodedResult: unknown }, E, R>,
  provide: (
    effect: Effect.Effect<{ readonly encodedResult: unknown }, E, R>,
  ) => Effect.Effect<
    { readonly encodedResult: unknown },
    E,
    McpInvocationContext.McpInvocationContext
  >,
  operation: string,
  failureText: string | ((error: E) => string),
) {
  const server = yield* McpServer.McpServer;
  yield* server.addTool({
    tool: new McpSchema.Tool({
      name: tool.name,
      description: Tool.getDescription(tool),
      inputSchema: advertisedJsonSchema(tool),
      annotations: {
        ...Context.getOption(tool.annotations, Tool.Title).pipe(
          Option.map((title) => ({ title })),
          Option.getOrUndefined,
        ),
        readOnlyHint: Context.get(tool.annotations, Tool.Readonly),
        destructiveHint: Context.get(tool.annotations, Tool.Destructive),
        idempotentHint: Context.get(tool.annotations, Tool.Idempotent),
        openWorldHint: Context.get(tool.annotations, Tool.OpenWorld),
      },
    }),
    annotations: tool.annotations,
    handle: (payload) =>
      Effect.withFiber((fiber) => {
        const invocation = Context.getUnsafe(
          fiber.context,
          McpInvocationContext.McpInvocationContext,
        );
        return provide(handle(payload)).pipe(
          Effect.provideService(McpInvocationContext.McpInvocationContext, invocation),
          Effect.matchCauseEffect({
            onFailure: imageToolFailure(tool.name, operation, failureText),
            onSuccess: ({ encodedResult }) =>
              Effect.succeed(imageToolSuccess(payload, encodedResult)),
          }),
        );
      }),
  });
});

const registerDeviceScreenshot = Effect.fn("McpHttpServer.registerDeviceScreenshot")(function* () {
  const devices = yield* DeviceService.DeviceService;
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const projects = yield* ProjectService.ProjectService;
  const settings = yield* Settings.ServerSettingsService;
  const built = yield* decodeAsAdvertised(DeviceScreenshotToolkit);
  yield* registerImageTool(
    DeviceScreenshotTool,
    (payload) =>
      built
        .handle("device_screenshot", payload)
        .pipe(Stream.unwrap, Stream.run(Sink.last()), Effect.flatMap(Effect.fromOption)),
    (effect) =>
      effect.pipe(
        Effect.provideService(DeviceService.DeviceService, devices),
        Effect.provideService(ThreadManagementService.ThreadManagementService, threads),
        Effect.provideService(ProjectService.ProjectService, projects),
        Effect.provideService(Settings.ServerSettingsService, settings),
      ),
    "screenshot",
    DeviceHandlers.deviceScreenshotFailureText,
  );
});

const isOrchestratorMcpFailure = Schema.is(OrchestratorMcpFailure);
const registerHtmlPreview = Effect.fn("McpHttpServer.registerHtmlPreview")(function* () {
  const htmlRender = yield* HtmlRender.HtmlRender;
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const built = yield* decodeAsAdvertised(HtmlPreviewToolkit);
  yield* registerImageTool(
    HtmlPreviewTool,
    (payload) =>
      built
        .handle("html_preview", payload)
        .pipe(Stream.unwrap, Stream.run(Sink.last()), Effect.flatMap(Effect.fromOption)),
    (effect) =>
      effect.pipe(
        Effect.provideService(HtmlRender.HtmlRender, htmlRender),
        Effect.provideService(ThreadManagementService.ThreadManagementService, threads),
      ),
    "preview",

    (error) =>
      isOrchestratorMcpFailure(error) || AiError.isAiError(error)
        ? error.message
        : "HTML preview failed.",
  );
});

// Top-level unknown arguments must fail before a misspelled host target can run locally.
const applyToolContracts = <A, E, R>(register: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const server = yield* McpServer.McpServer;
    const effects = yield* McpToolAccess.ToolEffects;
    const admit = yield* ToolAdmission.make();
    const registrationContext = yield* captureRegistrationContext;
    const placementDeclared = yield* PlacementAdmissionEnabled;
    return yield* register.pipe(
      Effect.provideService(
        McpServer.McpServer,
        McpServer.McpServer.of({
          ...server,
          addTool: (registration) => {
            const effect = effects[registration.tool.name];
            if (effect === undefined) {
              return Effect.die(
                new TypeError(`Missing access declaration for ${registration.tool.name}`),
              );
            }
            registration = {
              ...registration,
              tool: new McpSchema.Tool({
                ...registration.tool,
                annotations: {
                  ...registration.tool.annotations,
                  readOnlyHint: effect === "read",
                  destructiveHint: effect === "destructive",
                },
              }),
              annotations: registration.annotations.pipe(
                Context.add(Tool.Readonly, effect === "read"),
                Context.add(Tool.Destructive, effect === "destructive"),
              ),
            };
            const handle = keepingRefusalCode(
              withRegistrationContext(registrationContext, registration.handle),
            );
            const gated = (payload: unknown) =>
              admit(registration.tool.name, effect, payload, handle);
            const inputSchema = hidePlacementArgument(
              registration.tool.name,
              registration.tool.inputSchema,
              placementDeclared,
            );
            // A parameter schema with an index signature declares its own extra keys.
            if (typeof inputSchema.additionalProperties === "object")
              return server.addTool({ ...registration, handle: gated });
            const properties = inputSchema.properties ?? {};
            return server.addTool({
              ...registration,
              tool: new McpSchema.Tool({
                ...registration.tool,
                inputSchema: { ...inputSchema, additionalProperties: false },
              }),
              handle: (input) => {
                const aliased = surfaceArgumentAliases(registration.tool.name, input);
                if (!aliased.ok) return Effect.succeed(refusalResult(aliased.failure));
                const payload = aliased.payload;
                const undeclared = argumentKeys(payload).filter(
                  (key) => !Object.hasOwn(properties, key),
                );
                return undeclared.length === 0
                  ? validateRepositoryReferenceArguments(registration.tool.name, payload).pipe(
                      Effect.matchEffect({
                        onSuccess: () => gated(payload),
                        onFailure: () =>
                          Effect.succeed(
                            new McpSchema.CallToolResult({
                              isError: true,
                              content: [
                                {
                                  type: "text",
                                  text: encodeReferenceRefusal(
                                    new OrchestratorMcpFailure({
                                      code: "invalid_request",
                                      message:
                                        "Invalid repository reference scope. Unknown fields, writes and runtime filesystem grants are refused.",
                                    }),
                                  ),
                                },
                              ],
                            }),
                          ),
                      }),
                    )
                  : Effect.succeed(
                      undeclaredArgumentsResult(
                        registration.tool.name,
                        payload,
                        undeclared,
                        Object.keys(properties),
                      ),
                    );
              },
            });
          },
        }),
      ),
    );
  });

const withListedNames = <A, E, R>(
  registration: Effect.Effect<A, E, R>,
  tools: Readonly<Record<string, Tool.Any>> = {},
) =>
  Effect.flatMap(McpServer.McpServer, (server) =>
    Effect.provideService(registration, McpServer.McpServer, {
      ...server,
      addTool: (options) =>
        server.addTool(
          guardedToolRegistration(
            forwardedContentRegistration(
              listedRegistration(
                advertisedRegistration(options, tools[options.tool.name]?.parametersSchema.ast),
              ),
            ),
          ),
        ),
    }),
  );

/** Hands each call the services its registration was built with; the request's own still win. */
const provideRegistrationServices = <Services>() =>
  McpServer.middleware<{ provides: Services }>()(
    Effect.map(
      Effect.context<Services>(),
      (services) => (effect) =>
        Effect.updateContext(effect, (request: Context.Context<never>) =>
          Context.merge(services, request),
        ),
    ),
  );

/**
 * Tools declare their handler services as request-level dependencies. Those
 * built with the server are provided here; `McpInvocationContext` and `McpServerClient`
 * are left to the transport, which resolves them per request.
 */
export const toolkitRegistration = <Tools extends Record<string, Tool.Any>, EX, RX>(
  toolkit: Toolkit.Toolkit<Tools>,
  handlers: McpToolAccess.HandlersLayer<Tools, EX, RX>,
) =>
  Layer.effectDiscard(
    withListedNames(
      applyToolContracts(McpServer.registerToolkit(decodeAsAdvertised(toolkit))),
      toolkit.tools,
    ),
  ).pipe(
    Layer.provide(
      provideRegistrationServices<
        Exclude<
          Tool.Requirements<Tools[keyof Tools]>,
          McpInvocationContext.McpInvocationContext | McpSchema.McpServerClient
        >
      >().layer,
    ),
    Layer.provide(McpServer.McpServer.layer),
    Layer.provide(McpToolAccess.HandlersLayer.layer(handlers)),
  );

const layerToolDispatch = Layer.effect(
  ToolDispatch,
  Effect.gen(function* () {
    const server = yield* McpServer.McpServer;
    return ToolDispatch.of({
      // Callers may name a tool as it shipped; the server registers it under its listed name.
      // A 2026-07-28 request brings no McpServerClient of its own; asNestedCall supplies it.
      call: (name, args) =>
        asNestedCall(server.callTool({ name: registeredToolName(name), arguments: args })),
      served: (name) =>
        server.tools.find(({ tool }) => tool.name === registeredToolName(name))?.tool,
    });
  }),
);

const imageToolRegistration = <Tools extends Record<string, Tool.Any>, A, E, R, EX, RX>(
  register: Effect.Effect<A, E, R>,
  handlers: McpToolAccess.HandlersLayer<Tools, EX, RX>,
) =>
  Layer.effectDiscard(withListedNames(applyToolContracts(register))).pipe(
    Layer.provide(McpToolAccess.HandlersLayer.layer(handlers)),
  );

/** The registration layers mounted by /mcp, including image and memory tools.
 * Kept separate from domain construction so catalog contracts can be checked without live state. */
export const catalogRegistrations = {
  workspace: toolkitRegistration(WorkspaceToolkit, WorkspaceHandlers.layer),
  terminal: toolkitRegistration(TerminalToolkit, TerminalHandlers.layer),
  agentSurface: toolkitRegistration(AgentSurfaceToolkit, AgentSurfaceHandlers.layer).pipe(
    Layer.provide(layerToolDispatch),
  ),
  decision: toolkitRegistration(DecisionToolkit, DecisionHandlers.layer),
  htmlRender: toolkitRegistration(HtmlRenderToolkit, HtmlHandlers.layerRender),
  message: toolkitRegistration(MessageToolkit, MessageHandlers.layer),
  htmlPreview: imageToolRegistration(registerHtmlPreview(), HtmlHandlers.layerPreview),
  orchestrator: toolkitRegistration(OrchestratorToolkit, OrchestratorHandlers.layer),
  thread: toolkitRegistration(ThreadToolkit, ThreadHandlers.layer),
  threadLifecycle: toolkitRegistration(ThreadLifecycleToolkit, ThreadLifecycleHandlers.layer),
  worktree: toolkitRegistration(WorktreeToolkit, WorktreeHandlers.layer),
  environment: toolkitRegistration(EnvironmentToolkit, EnvironmentHandlers.layer),
  hostStatus: toolkitRegistration(HostStatusToolkit, HostStatusHandlers.layer),
  threadDiff: toolkitRegistration(ThreadDiffToolkit, ThreadDiffHandlers.layer),
  docs: toolkitRegistration(DocsToolkit, DocsHandlers.layer).pipe(Layer.provide(UserDocs.layer)),
  fleetHealth: toolkitRegistration(FleetHealthToolkit, FleetHealthHandlers.layer),
  fleet: toolkitRegistration(FleetToolkit, FleetHandlers.layer),
  fleetResources: toolkitRegistration(FleetResourcesToolkit, FleetResourcesHandlers.layer),
  provider: toolkitRegistration(ProviderToolkit, ProviderHandlers.layer),
  project: toolkitRegistration(ProjectToolkit, ProjectHandlers.layer),
  connection: toolkitRegistration(ConnectionToolkit, ConnectionHandlers.layer),
  remoteReport: toolkitRegistration(RemoteReportToolkit, RemoteReportHandlers.layer),
  ssh: toolkitRegistration(SshToolkit, SshHandlers.layer),
  attachment: toolkitRegistration(AttachmentToolkit, AttachmentHandlers.layer),
  note: toolkitRegistration(NoteToolkit, NoteHandlers.layer),
  channel: toolkitRegistration(ChannelToolkit, ChannelHandlers.layer),
  pullRequests: toolkitRegistration(PullRequestsToolkit, PullRequestsHandlers.layer).pipe(
    Layer.provide(PullRequestWatchService.layer),
  ),
  deviceStandard: toolkitRegistration(DeviceStandardToolkit, DeviceHandlers.layerStandard),
  deviceScreenshot: imageToolRegistration(
    registerDeviceScreenshot(),
    DeviceHandlers.layerScreenshot,
  ),
  research: toolkitRegistration(ResearchMemoryToolkit, ResearchMemoryHandlers.layer),
  memory: toolkitRegistration(MemoryToolkit, MemoryHandlers.layer),
  memoryAdministration: toolkitRegistration(
    MemoryAdministrationToolkit,
    MemoryAdministrationHandlers.layer,
  ),
};

/** What every registration's admission reads when a tool is called, including session receipts. */
export const provideAdmission = <A, E, R>(registrations: Layer.Layer<A, E, R>) =>
  registrations.pipe(Layer.provide(ChannelSessionReceiptGate.layer), Layer.provide(Profiles.layer));

export const layerHtmlToolkit = Layer.mergeAll(
  catalogRegistrations.htmlRender,
  catalogRegistrations.htmlPreview,
).pipe(Layer.provide(HtmlRender.layer));

export const layerOrchestratorToolkit = catalogRegistrations.orchestrator.pipe(
  Layer.provide(HostThreadsMcpService.layer),
  Layer.provide(OrchestratorMcpService.layer),
  Layer.provide(ThreadMetadataMcpService.layer),
);

export const layerThreadToolkit = catalogRegistrations.thread.pipe(
  Layer.provide(ThreadSearchMcpService.layer),
  Layer.provide(PendingQuestionsMcpService.layer),
  Layer.provide(HostThreadConfigurationMcpService.layer),
  Layer.provide(HostThreadsMcpService.layer),
  Layer.provide(OrchestratorMcpService.layer),
);

const layerWorktreeToolkitRegistration = catalogRegistrations.worktree.pipe(
  Layer.provide(WorktreeMcpService.layer),
  Layer.provide(WorktreeInventoryService.layer),
  Layer.provide(HostThreadsMcpService.layer),
  Layer.provide(OrchestratorMcpService.layer),
);

const layerEnvironmentToolkit = catalogRegistrations.environment.pipe(
  Layer.provide(ThreadCommandExecutor.layer),
);

export const layerHostStatusService = HostStatusMcpService.layer.pipe(
  Layer.provide(RepositoryInventory.layer),
  Layer.provide(HostThreadsMcpService.layer),
  Layer.provide(OrchestratorMcpService.layer),
  Layer.provide(RemoteReportService.layer),
  Layer.provide(ChannelSessionReceiptGate.layer),
  Layer.provide(ThreadResultService.layer),
  // Its own pressure rides on this machine's entry; the nudger reads the same monitor.
  Layer.provideMerge(HostPressureMonitor.layer),
  // Host status reports the activity predicate runtime updates wait on.
  Layer.provide(ProjectionStore.layer),
);

/** Reads HostStatusMcpService from the server's context; see `layerHostStatusService`. */
const layerHostStatusToolkit = catalogRegistrations.hostStatus;
const layerThreadDiffToolkit = catalogRegistrations.threadDiff.pipe(
  Layer.provide(ThreadDiffMcpService.layer),
  Layer.provide(OrchestratorMcpService.layer),
);

export const layerFleetToolkit = provideAdmission(catalogRegistrations.fleet);
/** Reads Placement and FallbackChains from the server's context, like host status. */
const layerFleetResourcesToolkit = catalogRegistrations.fleetResources;

export const layerProviderToolkit = catalogRegistrations.provider.pipe(
  Layer.provide(ChannelSessionReceiptGate.layer),
);

const layerRepositoryReferences = RepositoryReferenceMcpService.layer.pipe(
  Layer.provide(RepositoryReferences.layer),
  Layer.provide(RepositoryInventory.layer),
  Layer.provide(HostThreadsMcpService.layer),
  Layer.provide(OrchestratorMcpService.layer),
);

const layerProjectRegistration = catalogRegistrations.project.pipe(
  Layer.provide(layerRepositoryReferences),
  Layer.provide(ThreadLaunchMcpService.layer),
  Layer.provide(HostThreadsMcpService.layer),
  Layer.provide(OrchestratorMcpService.layer),
);

const layerConnectionToolkit = catalogRegistrations.connection;

const layerRemoteReportRegistration = catalogRegistrations.remoteReport;

const layerSshToolkitRegistration = catalogRegistrations.ssh.pipe(
  Layer.provide(Profiles.layer),
  Layer.provide(layerRepositoryReferences),
  Layer.provide(RepositoryLaunchMcpService.layer),
);

export const layerAttachmentToolkit = catalogRegistrations.attachment;

const layerChannelToolkit = Layer.unwrap(
  Effect.sync(() => (isServerBotEnabled() ? catalogRegistrations.channel : Layer.empty)),
);

export const layerPullRequestsToolkit = catalogRegistrations.pullRequests;

const layerDeviceStandardToolkitRegistration = catalogRegistrations.deviceStandard;

const layerDeviceScreenshotRegistration = catalogRegistrations.deviceScreenshot;

export const layerDeviceToolkit = Layer.mergeAll(
  layerDeviceStandardToolkitRegistration,
  layerDeviceScreenshotRegistration,
);

/** Tells connected clients to list tools again when what tools/list shows them may have changed. */
const layerListingChanges = Layer.effectDiscard(
  Effect.gen(function* () {
    const server = yield* McpServer.McpServer;
    yield* listingChanges(yield* Effect.serviceOption(Settings.ServerSettingsService)).pipe(
      Stream.runForEach(() => server.notifications["notifications/tools/list_changed"]({})),
      Effect.forkScoped,
    );
  }),
);

/**
 * `McpServer` for in-process calls. Callers provide `McpInvocationContext` and `McpServerClient`
 * around `callTool` as the transport does for each /mcp request; a tool that reads one its caller
 * left out dies on use, as under Effect 4.0.
 */
export const layerInProcessMcpServer = McpServer.middleware<{
  provides: McpInvocationContext.McpInvocationContext | McpSchema.McpServerClient;
}>()(
  (effect) =>
    Effect.updateContext(
      effect,
      (context: Context.Context<never>) =>
        context as Context.Context<
          McpInvocationContext.McpInvocationContext | McpSchema.McpServerClient
        >,
    ),
  { global: true },
).pipe(Layer.provideMerge(McpServer.McpServer.layer));

export const layerMcpTransport = <RA, RE, RR>(registrations: Layer.Layer<RA, RE, RR>) => {
  const transport = McpServer.layerHttp({
    name: "NTPO",
    version: packageJson.version,
    path: "/mcp",
    protocols: [McpProtocol.v2025_06_18, McpProtocol.v2026_07_28],
    allowSessionTermination: true,
    registrations,
  }).pipe(Layer.provide(layerMcpAuthMiddleware));
  // Effect gives stateful-protocol calls their McpServerClient; 2026-07-28 calls get none, as under 4.0.
  // @effect-diagnostics-next-line unsafeEffectTypeAssertion:off - 4.0 typed the transport as providing it.
  return transport as Layer.Layer<
    Layer.Success<typeof transport>,
    Layer.Error<typeof transport>,
    Exclude<
      Layer.Services<typeof transport>,
      HttpRouter.Request<"Requires", McpSchema.McpServerClient>
    >
  >;
};

const layerRegistrations = Layer.mergeAll(
  catalogRegistrations.agentSurface,
  catalogRegistrations.decision,
  catalogRegistrations.workspace.pipe(
    Layer.provide(AgentWorkspace.layer),
    Layer.provide(AgentWorkspaceAccess.layer),
    Layer.provide(AgentWorkspaceAudit.layer),
  ),
  catalogRegistrations.terminal.pipe(
    Layer.provide(AgentTerminal.layer),
    Layer.provide(AgentWorkspaceAccess.layer),
    Layer.provide(AgentWorkspaceAudit.layer),
  ),
  layerOrchestratorToolkit,
  layerThreadToolkit,
  catalogRegistrations.threadLifecycle.pipe(Layer.provide(ThreadLifecycleMcpService.layer)),
  layerAttachmentToolkit,
  layerChannelToolkit,
  catalogRegistrations.note,
  layerProjectRegistration,
  layerEnvironmentToolkit,
  layerHostStatusToolkit,
  layerThreadDiffToolkit,
  catalogRegistrations.docs,
  catalogRegistrations.fleetHealth,
  layerFleetResourcesToolkit,
  layerWorktreeToolkitRegistration,
  layerPullRequestsToolkit,
  layerDeviceToolkit,
  layerHtmlToolkit,
  catalogRegistrations.message,
  layerSshToolkitRegistration,
  layerConnectionToolkit,
  layerRemoteReportRegistration,
  layerResearchToolkit(toolkitRegistration),
  catalogRegistrations.research,
  layerLlmsTxtRoute,
  layerListingChanges,
).pipe(
  // The caller shares launch watchers; one report service wakes their origin collectors.
  Layer.provide(Layer.mergeAll(RemoteReportService.layer, OriginBoundDeleteService.layer)),
  // Run results for the report tool and the thread read and wait tools.
  Layer.provide(ThreadResultService.layer),
  // Every registration's ntpoclaw and session receipt gates, and the handlers that check profiles.
  provideAdmission,
);

/** The /mcp server with every built-in registration and the server's own `extra` ones. */
export const layerWith = <RA, RE, RR>(extra: Layer.Layer<RA, RE, RR>) =>
  layerMcpTransport(Layer.mergeAll(layerRegistrations, extra)).pipe(
    // tools/list leaves out what a thread's profile refuses, so the transport reads profiles too.
    Layer.provide(Profiles.layer),
  );

// L5 composes these after the domain and committed policy producers are ready.
export const layerMemoryToolkit = catalogRegistrations.memory;
export const layerMemoryAdministrationToolkit = catalogRegistrations.memoryAdministration;

export const __testing = { refusedToolCallId };
