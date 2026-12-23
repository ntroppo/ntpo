const PREVIEW_VERSION_PATTERN = /^[^-+]+-preview\.\d{8}\.\d+$/;
const PR_PREVIEW_VERSION_PATTERN = /^[^-+]+-pr\.\d+\.\d+$/;

export function isPreviewDesktopVersion(version: string): boolean {
  return PREVIEW_VERSION_PATTERN.test(version);
}

/** Whether a packaged build keeps its state in the preview home, so it never migrates stable's. */
export function usesPreviewDesktopState(version: string): boolean {
  return isPreviewDesktopVersion(version) || PR_PREVIEW_VERSION_PATTERN.test(version);
}
