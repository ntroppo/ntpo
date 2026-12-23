export const NTPO_HOME_ENV = "NTPO_HOME";

export const isOwnedEnvName = (name: string): boolean => name.startsWith("NTPO_");

/** Peer-visible vocabulary: readers accept both forever; writers use the ntpo spelling. */
const LEGACY_THREAD_LINK_PROTOCOL = "t3-thread";
export const NTPO_THREAD_LINK_PROTOCOL = "ntpo-thread";
export const THREAD_LINK_PROTOCOLS = [
  LEGACY_THREAD_LINK_PROTOCOL,
  NTPO_THREAD_LINK_PROTOCOL,
] as const;
const LEGACY_CONTEXT_LINK_PROTOCOL = "t3-context";
export const NTPO_CONTEXT_LINK_PROTOCOL = "ntpo-context";
export const CONTEXT_LINK_PROTOCOLS = [
  LEGACY_CONTEXT_LINK_PROTOCOL,
  NTPO_CONTEXT_LINK_PROTOCOL,
] as const;
const LEGACY_CITATION_LINK_PROTOCOL = "t3-citation";
export const NTPO_CITATION_LINK_PROTOCOL = "ntpo-citation";
export const CITATION_LINK_PROTOCOLS = [
  LEGACY_CITATION_LINK_PROTOCOL,
  NTPO_CITATION_LINK_PROTOCOL,
] as const;
export const LEGACY_CONTEXT_ENVELOPE_TAG = "t3_context";
export const NTPO_CONTEXT_ENVELOPE_TAG = "ntpo_context";
export const NTPO_CONTEXT_CLIPBOARD_ATTRIBUTE = "data-ntpo-context-fragment";
export const NTPO_CONTEXT_CLIPBOARD_MIME = "application/x-ntpo-context-fragment+json";
export const NTPO_CONTEXT_CLIPBOARD_UTI = "app.ntpo.context-fragment";
export const CONTEXT_CLIPBOARD_MIMES = [
  `web ${NTPO_CONTEXT_CLIPBOARD_MIME}`,
  NTPO_CONTEXT_CLIPBOARD_MIME,
] as const;
export const LEGACY_MCP_APP_OUTPUT_KEY = "t3McpApp";
export const NTPO_MCP_APP_OUTPUT_KEY = "ntpoMcpApp";
export const NTPO_MCP_APP_RECEIVE_GLOBAL = "__ntpoMcpAppReceive";
export const NTPO_SESSION_LOAD_READY_KEY = "ntpoSessionLoadReady";
export const NTPO_ENVIRONMENT_BOOTSTRAP_TOKEN_TYPE =
  "urn:ntpo:params:oauth:token-type:environment-bootstrap";
export const NTPO_DESKTOP_BOOTSTRAP_HOME_KEY = "ntpoHome";
export const NTPO_DESKTOP_BOOTSTRAP_HMAC_PREFIX = "ntpo-desktop-bootstrap:";
export const NTPO_ENVIRONMENT_PATH = "/.well-known/ntpo/environment";
export const NTPO_ACTIVITY_PATH = "/.well-known/ntpo/activity";
export const NTPO_ORCHESTRATION_PROTOCOL_HEADER = "x-ntpo-orchestration-protocol";
/**
 * Persisted V1 checkpoint namespace in repositories shared with older runtimes (structure/server.md).
 * @public
 */
export const LEGACY_CHECKPOINT_REFS_PREFIX = "refs/t3/checkpoints";
export const NTPO_CHECKPOINT_REFS_PREFIX = "refs/ntpo/checkpoints";
export const LEGACY_ORCHESTRATION_CHECKPOINT_REFS_PREFIX = "refs/t3/orchestration-v2/checkpoints";
export const NTPO_ORCHESTRATION_CHECKPOINT_REFS_PREFIX = "refs/ntpo/orchestration-v2/checkpoints";
export const NTPO_REFS_ROOT = "refs/ntpo";

/**
 * Preview cookies stay in their original Electron partitions: Electron cannot copy a partition, so
 * a rename would sign users out of every previewed site. Frozen through the first stable release
 * (ADR-0014, "Frozen legacy identities").
 */
export const LEGACY_PREVIEW_PARTITION_PREFIX = "persist:t3code-preview-";

/**
 * Saved connection routes and profiles name the disabled Connect stack with this literal. The encrypted
 * desktop catalog decodes the whole list with one schema, so a new spelling would make older builds and
 * sibling channels drop every saved environment. A future ntpo Connect adds its own kind beside it.
 */
export const LEGACY_CONNECT_ROUTE_KIND = "t3-connect" as const;
