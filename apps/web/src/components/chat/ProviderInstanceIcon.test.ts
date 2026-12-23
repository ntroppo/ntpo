import { CLOUD_AGENT_PROVIDERS, ProviderDriverKind } from "@ntpo/contracts";
import { describe, expect, it } from "vite-plus/test";

import { providerClients } from "../settings/providerDriverMeta";

describe("cloud provider marks", () => {
  // Without a package icon the row falls back to initials, which read as a bare "cc" badge.
  it.each(CLOUD_AGENT_PROVIDERS)("%s has a vector mark for light and dark themes", (driver) => {
    const icon = providerClients.get(ProviderDriverKind.make(driver))?.icon;
    expect(icon?.paths.length).toBeGreaterThan(0);
    expect(icon?.fill.light).toMatch(/^#/u);
    expect(icon?.fill.dark).toMatch(/^#/u);
  });
});
