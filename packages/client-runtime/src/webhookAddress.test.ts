import { describe, expect, it } from "vite-plus/test";

import { webhookAddress } from "./webhookAddress.ts";

const path = "/api/hooks/scheduled-task%3Ahook/token";
const endpoint = (url: string | null) => ({ path, url, hasSecret: false });

describe("webhookAddress", () => {
  it("builds a direct URL on the environment's address without NTPO Connect", () => {
    const result = webhookAddress(endpoint(null), "https://mac.tail1234.ts.net/");
    expect(result.address).toBe(`https://mac.tail1234.ts.net${path}`);
    expect(result.copyable).toBe(true);
    expect(result.note).toContain("Tailscale");
    expect(result.note).toContain("ntpo Connect (coming soon)");
    expect(result.note).not.toContain("T3 Connect");
  });

  it("falls back to the path when the address is unknown", () => {
    expect(webhookAddress(endpoint(null), null)).toMatchObject({
      address: path,
      copyable: false,
      note: "Public URLs arrive with ntpo Connect (coming soon).",
    });
  });
  it("returns a public endpoint URL without a note", () => {
    expect(webhookAddress(endpoint("https://example.com/hook"), null)).toEqual({
      address: "https://example.com/hook",
      copyable: true,
      note: null,
    });
  });
  it("warns when a loopback address only works on this computer", () => {
    const result = webhookAddress(endpoint(null), "http://127.0.0.1:8787");
    expect(result.address).toBe(`http://127.0.0.1:8787${path}`);
    expect(result.copyable).toBe(true);
    expect(result.note).toContain("Only this computer");
  });
});
