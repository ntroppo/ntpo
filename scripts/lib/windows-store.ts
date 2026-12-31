import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

/** electron-builder's name for the MSIX format. */
export const WINDOWS_STORE_TARGET = "appx";
export const WINDOWS_STORE_ARTIFACT_NAME = "NTPO-${version}-${arch}-store.msix";

const MANIFEST_NAME = "ntpo-store-manifest.xml";
const LANGUAGES = ["en-US", "ko-KR", "ja-JP", "zh-CN", "de-DE", "es-ES", "fr-FR", "pt-BR", "ru-RU"];

export class WindowsStoreBuildError extends Schema.TaggedError<WindowsStoreBuildError>()(
  "WindowsStoreBuildError",
  { message: Schema.String },
) {}

/** Partner Center assigns these; every installed package shows them, so they are not secret. */
export const WINDOWS_STORE_IDENTITY = {
  name: "ntroppo.ntpo",
  publisher: "CN=5005F25A-D18B-4507-953E-0C090E99D25E",
  publisherDisplayName: "ntroppo",
} as const;

/** The Store refuses a leading 0 and keeps the fourth part for itself, so 0.1.4 ships as 1.1.4.0. */
export const windowsStorePackageVersion = Effect.fn("windowsStore.packageVersion")(function* (
  version: string,
) {
  const parts = /^(\d+)\.(\d+)\.(\d+)$/u.exec(version)?.slice(1).map(Number);
  if (!parts || parts.some((part, index) => part + (index === 0 ? 1 : 0) > 65_535)) {
    return yield* new WindowsStoreBuildError({
      message: `A Microsoft Store build needs a plain release version such as 0.1.4, not ${version}.`,
    });
  }
  const [major = 0, minor = 0, patch = 0] = parts;
  return `${major + 1}.${minor}.${patch}.0`;
});

const xml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

/**
 * Agents and terminals inside ntpo install tools and settings for the whole PC. Without
 * unvirtualizedResources Windows would hide those files from other apps and delete them with ntpo.
 */
export const renderWindowsStoreManifest = (input: {
  readonly packageVersion: string;
  readonly arch: "x64" | "arm64";
  readonly executableName: string;
  readonly description: string;
}) => `<?xml version="1.0" encoding="utf-8"?>
<Package
  xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"
  xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10"
  xmlns:desktop6="http://schemas.microsoft.com/appx/manifest/desktop/windows10/6"
  xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"
  IgnorableNamespaces="uap desktop6 rescap">
  <Identity Name="${WINDOWS_STORE_IDENTITY.name}" ProcessorArchitecture="${input.arch}" Publisher="${WINDOWS_STORE_IDENTITY.publisher}" Version="${input.packageVersion}" />
  <Properties>
    <DisplayName>ntpo</DisplayName>
    <PublisherDisplayName>${WINDOWS_STORE_IDENTITY.publisherDisplayName}</PublisherDisplayName>
    <Description>${xml(input.description)}</Description>
    <Logo>assets\\StoreLogo.png</Logo>
    <desktop6:RegistryWriteVirtualization>disabled</desktop6:RegistryWriteVirtualization>
    <desktop6:FileSystemWriteVirtualization>disabled</desktop6:FileSystemWriteVirtualization>
  </Properties>
  <Resources>
${LANGUAGES.map((language) => `    <Resource Language="${language}" />`).join("\n")}
  </Resources>
  <Dependencies>
    <TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.19041.0" MaxVersionTested="10.0.26100.0" />
  </Dependencies>
  <Capabilities>
    <rescap:Capability Name="runFullTrust" />
    <rescap:Capability Name="unvirtualizedResources" />
  </Capabilities>
  <Applications>
    <Application Id="ntpo" Executable="app\\${input.executableName}.exe" EntryPoint="Windows.FullTrustApplication">
      <uap:VisualElements DisplayName="ntpo" Description="${xml(input.description)}" BackgroundColor="#18181b" Square150x150Logo="assets\\Square150x150Logo.png" Square44x44Logo="assets\\Square44x44Logo.png">
        <uap:DefaultTile Wide310x150Logo="assets\\Wide310x150Logo.png" />
      </uap:VisualElements>
      <Extensions>
        <uap:Extension Category="windows.protocol">
          <uap:Protocol Name="ntpo">
            <uap:DisplayName>ntpo</uap:DisplayName>
          </uap:Protocol>
        </uap:Extension>
      </Extensions>
    </Application>
  </Applications>
</Package>
`;

export const windowsStoreBuildConfig = {
  // The default 2018 makeappx rejects desktop6; this pinned bundle carries the 26100 SDK.
  toolsets: { winCodeSign: "1.1.0" },
  appx: { artifactName: WINDOWS_STORE_ARTIFACT_NAME, customManifestPath: MANIFEST_NAME },
} as const;

/** Writes the manifest and logos where electron-builder looks for them. */
export const stageWindowsStorePackage = Effect.fn("windowsStore.stage")(function* (input: {
  readonly repoRoot: string;
  readonly buildResourcesDir: string;
  readonly version: string;
  readonly arch: "x64" | "arm64";
  readonly executableName: string;
  readonly description: string;
}) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const manifest = renderWindowsStoreManifest({
    ...input,
    packageVersion: yield* windowsStorePackageVersion(input.version),
  });
  yield* fs.writeFileString(path.join(input.buildResourcesDir, MANIFEST_NAME), manifest);
  yield* fs.copy(
    path.join(input.repoRoot, "assets/store"),
    path.join(input.buildResourcesDir, "appx"),
  );
});
