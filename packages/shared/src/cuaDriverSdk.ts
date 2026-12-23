export type ImageContent = {
  mimeType: string;
  dataBase64: string;
};

export type ToolResult = {
  text: string;
  images: Array<ImageContent>;
  structuredJson?: string;
  isError: boolean;
  errorCode?: string;
  degraded: boolean;
  rawJson: string;
};

export type EmbeddedEnvironmentVariable = {
  name: string;
  value: string;
};

export type EmbeddedMcpConfiguration = {
  command: string;
  args: Array<string>;
  environment: Array<EmbeddedEnvironmentVariable>;
};

export type EmbeddedDriverConnection = {
  socketPath: string;
  pid: number;
  generation: string;
  driverVersion: string;
  contractVersion: string;
  mcpProtocolVersion: string;
  mcp: EmbeddedMcpConfiguration;
};

export type EmbeddedDriverExit = {
  generation: string;
  code?: number;
  success: boolean;
};

export type DriverMetadata = {
  driverVersion: string;
  contractVersion: string;
  toolsListSchemaVersion: string;
  capabilityVersion: string;
  mcpProtocolVersion: string;
  pid: number;
  embedded: boolean;
  hostBundleId?: string;
};

type AsyncOptions = { signal: AbortSignal };

export interface EmbeddedCuaDriverHost {
  connection(): EmbeddedDriverConnection | undefined;
  restart(asyncOpts_?: AsyncOptions): Promise<EmbeddedDriverConnection>;
  start(asyncOpts_?: AsyncOptions): Promise<EmbeddedDriverConnection>;
  state(): number;
  stop(asyncOpts_?: AsyncOptions): Promise<void>;
  waitForExit(generation: string, asyncOpts_?: AsyncOptions): Promise<EmbeddedDriverExit>;
  uniffiDestroy(): void;
}

export interface CuaDriverLike {
  callTool(name: string, argumentsJson: string, asyncOpts_?: AsyncOptions): Promise<ToolResult>;
  metadata(asyncOpts_?: AsyncOptions): Promise<DriverMetadata>;
}

export type MacOSPermissionStatus = {
  accessibility: boolean;
  screenRecording: boolean;
};

export interface CuaDriverElectronPermissions {
  readonly requestMacOSPermissions: () => MacOSPermissionStatus;
  readonly hasRequiredMacOSPermissions: (status: MacOSPermissionStatus) => boolean;
}

export const CUA_DRIVER_SDK_UNAVAILABLE = "The Cua Driver SDK is not bundled with ntpo.";
