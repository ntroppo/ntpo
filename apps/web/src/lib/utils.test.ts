import { describe, expect, it } from "vite-plus/test";

import { cn } from "./utils";

describe("cn", () => {
  it("keeps reading size with a foreground color and allows a heading size override", () => {
    expect(cn("text-reading text-foreground")).toBe("text-reading text-foreground");
    expect(cn("text-reading text-foreground", "text-xl")).toBe("text-foreground text-xl");
  });

  it("keeps a background color next to a composer seam background image", () => {
    expect(cn("dark:before:bg-transparent dark:before:bg-composer-seam-below")).toBe(
      "dark:before:bg-transparent dark:before:bg-composer-seam-below",
    );
  });
});
