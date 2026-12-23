import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import { beforeEach, vi } from "vite-plus/test";

const { handleMock, netFetchMock, unhandleMock } = vi.hoisted(() => ({
  handleMock: vi.fn(),
  netFetchMock: vi.fn(),
  unhandleMock: vi.fn(),
}));

vi.mock("electron", () => ({
  net: { fetch: netFetchMock },
  protocol: { handle: handleMock, unhandle: unhandleMock },
}));

import * as ElectronProtocol from "./ElectronProtocol.ts";

const layerProtocol = ElectronProtocol.layer.pipe(Layer.provide(NodeServices.layer));

describe("ElectronProtocol", () => {
  beforeEach(() => {
    handleMock.mockReset();
    netFetchMock.mockReset();
    unhandleMock.mockReset();
  });

  it.effect.each(["ntpo", "ntpo-dev"])(
    "serves the bundled client from %s without a backend",
    (scheme) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const directory = yield* fileSystem.makeTempDirectoryScoped();
        yield* fileSystem.writeFileString(`${directory}/index.html`, "<html>app</html>");
        yield* fileSystem.writeFileString(`${directory}/app.js`, "export default 1;");
        let handler: ((request: Request) => Promise<Response>) | undefined;
        handleMock.mockImplementation((_scheme, nextHandler) => {
          handler = nextHandler;
        });
        const protocol = yield* ElectronProtocol.ElectronProtocol;
        yield* protocol.registerDesktopProtocol({
          scheme,
          assetDirectory: directory,
        });
        const request = (pathname: string, init?: RequestInit) =>
          Effect.promise(() => handler!(new Request(`${scheme}://app${pathname}`, init)));

        const page = yield* request("/settings/connections");
        assert.equal(yield* Effect.promise(() => page.text()), "<html>app</html>");
        assert.include(page.headers.get("content-security-policy") ?? "", "default-src 'self'");
        const dottedRoute = yield* request("/environment/thread.with.dots", {
          headers: { accept: "text/html" },
        });
        assert.equal(yield* Effect.promise(() => dottedRoute.text()), "<html>app</html>");

        const script = yield* request("/app.js?v=1");
        assert.equal(yield* Effect.promise(() => script.text()), "export default 1;");
        assert.include(script.headers.get("content-type") ?? "", "javascript");

        assert.equal((yield* request("/missing.js")).status, 404);
        assert.equal((yield* request("/%2e%2e%2fsecret.txt")).status, 404);
        assert.equal((yield* request("/%invalid")).status, 400);
        assert.equal((yield* request("/", { method: "POST" })).status, 405);
        assert.equal(netFetchMock.mock.calls.length, 0);
      }).pipe(Effect.provide(Layer.merge(layerProtocol, NodeServices.layer)), Effect.scoped),
  );

  it.each([
    { development: false, scheme: "ntpo" },
    { development: true, scheme: "ntpo-dev" },
  ])(
    "serves and links only the ntpo scheme for development=$development",
    ({ development, scheme }) => {
      assert.equal(ElectronProtocol.getDesktopScheme(development), scheme);
      assert.equal(ElectronProtocol.getDesktopOrigin(development), `${scheme}://app`);
      assert.deepEqual(ElectronProtocol.getDesktopLinkSchemes(development), [scheme]);
    },
  );

  it.effect("proxies the stable renderer origin to the current app server", () =>
    Effect.gen(function* () {
      let handler: ((request: Request) => Promise<Response>) | undefined;
      handleMock.mockImplementation((_scheme, nextHandler) => {
        handler = nextHandler;
      });
      netFetchMock.mockResolvedValue(new Response("ok"));

      yield* Effect.scoped(
        Effect.gen(function* () {
          const protocol = yield* ElectronProtocol.ElectronProtocol;
          yield* protocol.registerDesktopProtocol({
            scheme: "ntpo-dev",
            targetOrigin: new URL("http://127.0.0.1:3773/"),
          });
          assert.isDefined(handler);

          const response = yield* Effect.promise(() =>
            handler!(
              new Request("ntpo-dev://app/api/health?verbose=1", {
                headers: {
                  accept: "application/json",
                  origin: "ntpo-dev://app",
                  referer: "ntpo-dev://app/",
                  "sec-fetch-site": "same-origin",
                },
              }),
            ),
          );
          assert.equal(yield* Effect.promise(() => response.text()), "ok");
          assert.include(
            response.headers.get("content-security-policy") ?? "",
            "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval';",
          );
          const directives = (response.headers.get("content-security-policy") ?? "").split("; ");
          assert.include(
            directives,
            "frame-src 'self' blob: https://www.youtube-nocookie.com/embed/ https://player.vimeo.com/video/ https://www.loom.com/embed/",
          );
          assert.include(directives, "object-src 'self' blob:");
          assert.include(
            response.headers.get("content-security-policy") ?? "",
            "connect-src 'self' blob: http: https: ws: wss:",
          );
          assert.include(
            response.headers.get("content-security-policy") ?? "",
            "img-src 'self' ntpo-dev: blob: data: http: https:",
          );
          assert.include(
            response.headers.get("content-security-policy") ?? "",
            "font-src 'self' ntpo-dev: data:",
          );
        }),
      );

      assert.deepEqual(
        handleMock.mock.calls.map((call) => call[0]),
        ["ntpo-dev"],
      );
      assert.equal(netFetchMock.mock.calls[0]?.[0], "http://127.0.0.1:3773/api/health?verbose=1");
      const forwardedHeaders = new Headers(netFetchMock.mock.calls[0]?.[1]?.headers);
      assert.equal(forwardedHeaders.get("accept"), "application/json");
      assert.isNull(forwardedHeaders.get("origin"));
      assert.isNull(forwardedHeaders.get("referer"));
      assert.isNull(forwardedHeaders.get("sec-fetch-site"));
      assert.deepEqual(unhandleMock.mock.calls, [["ntpo-dev"]]);
    }).pipe(Effect.provide(layerProtocol)),
  );

  it.effect("keeps proxied paths on the configured server", () =>
    Effect.gen(function* () {
      let handler: ((request: Request) => Promise<Response>) | undefined;
      handleMock.mockImplementation((_scheme, nextHandler) => {
        handler = nextHandler;
      });
      netFetchMock.mockImplementation(async () => new Response("ok"));

      yield* Effect.scoped(
        Effect.gen(function* () {
          const protocol = yield* ElectronProtocol.ElectronProtocol;
          yield* protocol.registerDesktopProtocol({
            scheme: "ntpo-dev",
            targetOrigin: new URL("http://127.0.0.1:5733/"),
          });
          yield* Effect.promise(() =>
            handler!(new Request("ntpo-dev://app//example.com/src/main.tsx?t=1")),
          );
          yield* Effect.promise(() => handler!(new Request("ntpo-dev://app/\\example.com/")));
        }),
      );

      assert.deepEqual(
        netFetchMock.mock.calls.map((call) => call[0]),
        [
          "http://127.0.0.1:5733//example.com/src/main.tsx?t=1",
          "http://127.0.0.1:5733//example.com/",
        ],
      );
    }).pipe(Effect.provide(layerProtocol)),
  );

  it.effect("rejects custom protocol requests for another host", () =>
    Effect.gen(function* () {
      let handler: ((request: Request) => Promise<Response>) | undefined;
      handleMock.mockImplementation((_scheme, nextHandler) => {
        handler = nextHandler;
      });

      const response = yield* Effect.scoped(
        Effect.gen(function* () {
          const protocol = yield* ElectronProtocol.ElectronProtocol;
          yield* protocol.registerDesktopProtocol({
            scheme: "ntpo",
            targetOrigin: new URL("http://127.0.0.1:3773/"),
          });
          return yield* Effect.promise(() => handler!(new Request("ntpo://other/")));
        }),
      );

      assert.equal(response.status, 404);
      assert.equal(netFetchMock.mock.calls.length, 0);
    }).pipe(Effect.provide(layerProtocol)),
  );
});
