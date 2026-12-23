export type BrandChannel = "stable" | "dev";
export const BRAND_CHANNEL_ICON_BACKGROUND: Record<BrandChannel, string> = {
  stable: "#18181b",
  dev: "#18181b",
};
export const BRAND_CHANNEL_LABEL: Record<BrandChannel, string | null> = {
  stable: null,
  dev: "Dev",
};
