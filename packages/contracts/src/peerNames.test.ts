import { describe, expect, it } from "vite-plus/test";
import * as Schema from "effect/Schema";
import {
  AuthTokenExchangeRequest,
  AuthTokenExchangeGrantType,
  AuthAccessTokenType,
} from "./auth.ts";
import { DesktopBackendBootstrap } from "./desktopBootstrap.ts";
import { EnvironmentHttpApi } from "./environmentHttp.ts";
import { ORCHESTRATION_PROTOCOL_VERSION_TEXT } from "./environment.ts";

const decodeTokenRequest = Schema.decodeUnknownSync(AuthTokenExchangeRequest);
const decodeBootstrap = Schema.decodeUnknownSync(DesktopBackendBootstrap);
const encodeBootstrap = Schema.encodeSync(DesktopBackendBootstrap);

const tokenRequest = (subject_token_type: string) => ({
  grant_type: AuthTokenExchangeGrantType,
  subject_token: "credential",
  subject_token_type,
  requested_token_type: AuthAccessTokenType,
});

describe("bootstrap token type", () => {
  it("accepts the current URN", () => {
    const subjectTokenType = "urn:ntpo:params:oauth:token-type:environment-bootstrap";
    expect(decodeTokenRequest(tokenRequest(subjectTokenType)).subject_token_type).toBe(
      subjectTokenType,
    );
  });

  it("rejects the t3 URN", () => {
    expect(() =>
      decodeTokenRequest(tokenRequest("urn:t3:params:oauth:token-type:environment-bootstrap")),
    ).toThrow();
  });
});

const bootstrap = {
  mode: "desktop" as const,
  noBrowser: true,
  port: 5733,
  host: "localhost",
  desktopBootstrapToken: "token",
  tailscaleServeEnabled: false,
  tailscaleServePort: 443,
};

describe("desktop bootstrap home", () => {
  it("decodes and re-encodes ntpoHome", () => {
    const decoded = decodeBootstrap({ ...bootstrap, ntpoHome: "/peer/home" });
    expect(decoded.ntpoHome).toBe("/peer/home");
    expect(encodeBootstrap(decoded).ntpoHome).toBe("/peer/home");
  });

  it("ignores t3Home, keeps WSL omission, and rejects a malformed home", () => {
    expect(decodeBootstrap({ ...bootstrap, t3Home: "/old" }).ntpoHome).toBeUndefined();
    expect(decodeBootstrap(bootstrap).ntpoHome).toBeUndefined();
    expect(() => decodeBootstrap({ ...bootstrap, ntpoHome: 42 })).toThrow();
  });
});

const headersSchema = EnvironmentHttpApi.groups.orchestration.endpoints.shellSnapshot
  .headers! as Schema.Codec<unknown>;
const decodeHeaders = Schema.decodeUnknownSync(headersSchema);
const encodeHeaders = Schema.encodeUnknownSync(headersSchema);

describe("orchestration protocol header", () => {
  it("accepts the current header", () => {
    const headers = { "x-ntpo-orchestration-protocol": ORCHESTRATION_PROTOCOL_VERSION_TEXT };
    const decoded = decodeHeaders(headers);
    expect(decoded).toEqual(headers);
    expect(encodeHeaders(decoded)).toEqual(headers);
  });

  it("rejects missing, incompatible, ntpo, or t3 protocol headers", () => {
    for (const value of [
      {},
      { "x-ntpo-orchestration-protocol": "wrong" },
      { "x-ntpo-orchestration-protocol": ORCHESTRATION_PROTOCOL_VERSION_TEXT },
      { "x-t3-orchestration-protocol": ORCHESTRATION_PROTOCOL_VERSION_TEXT },
    ]) {
      expect(() => decodeHeaders(value)).toThrow();
    }
  });
});
