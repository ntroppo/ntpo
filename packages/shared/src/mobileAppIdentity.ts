export type MobileAppVariant = "development" | "preview" | "production";

export interface MobileAppIdentity {
  readonly appName: string;
  readonly scheme: string;
  readonly iosBundleIdentifier: string;
  readonly androidPackage: string;

  readonly xcodeName: string;
}

export const MOBILE_APP_IDENTITY = {
  development: {
    appName: "ntpo Dev",
    scheme: "ntpo-dev",
    iosBundleIdentifier: "org.ntroppo.ntpo.mobile.dev",
    androidPackage: "org.ntroppo.ntpo.mobile.dev",
    xcodeName: "NTPODev",
  },
  preview: {
    appName: "ntpo Preview",
    scheme: "ntpo-preview",
    iosBundleIdentifier: "org.ntroppo.ntpo.mobile.preview",
    androidPackage: "org.ntroppo.ntpo.mobile.preview",
    xcodeName: "NTPOPreview",
  },
  production: {
    appName: "ntpo",
    scheme: "ntpo",
    iosBundleIdentifier: "org.ntroppo.ntpo.mobile",
    androidPackage: "org.ntroppo.ntpo.mobile",
    xcodeName: "NTPO",
  },
} as const satisfies Record<MobileAppVariant, MobileAppIdentity>;

export const APP_SCHEMES = [
  MOBILE_APP_IDENTITY.production.scheme,
  MOBILE_APP_IDENTITY.development.scheme,
  MOBILE_APP_IDENTITY.preview.scheme,
] as const;

export const PRODUCTION_SCHEME = MOBILE_APP_IDENTITY.production.scheme;

export function isSchemeOnlyUrl(url: string): boolean {
  const match = /^([a-z][a-z0-9+.-]*):\/*$/i.exec(url);
  return match !== null && (APP_SCHEMES as ReadonlyArray<string>).includes(match[1]!.toLowerCase());
}
