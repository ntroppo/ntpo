import * as Schema from "effect/Schema";

export class ReleaseChannelNotConfiguredError extends Schema.TaggedError<ReleaseChannelNotConfiguredError>()(
  "ReleaseChannelNotConfiguredError",
  { setting: Schema.String },
) {
  override get message(): string {
    return `No update channel is configured: ${this.setting} is empty. Unset it to use the default release repository, or set it to owner/name.`;
  }
}

export class ReleaseChannelInvalidError extends Schema.TaggedError<ReleaseChannelInvalidError>()(
  "ReleaseChannelInvalidError",
  { setting: Schema.String },
) {
  override get message(): string {
    return `${this.setting} must name a GitHub repository as owner/name.`;
  }
}

export class ReleaseChannelUnauthenticatedError extends Schema.TaggedError<ReleaseChannelUnauthenticatedError>()(
  "ReleaseChannelUnauthenticatedError",
  { host: Schema.String, cause: Schema.optional(Schema.Defect()) },
) {
  override get message(): string {
    return `Not signed in to ${this.host} for the update channel. Set GH_TOKEN or run \`gh auth login\`, then retry.`;
  }
}

export class ReleaseRepositoryNotFoundError extends Schema.TaggedError<ReleaseRepositoryNotFoundError>()(
  "ReleaseRepositoryNotFoundError",
  { repository: Schema.String, status: Schema.Number },
) {
  override get message(): string {
    return `The release repository ${this.repository} does not exist or this account has no access to it.`;
  }
}

export class ReleaseChannelRequestError extends Schema.TaggedError<ReleaseChannelRequestError>()(
  "ReleaseChannelRequestError",
  {
    stage: Schema.Literals(["releases", "checksums", "archive"]),
    host: Schema.String,
    status: Schema.optional(Schema.Number),
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    const subject =
      this.stage === "releases"
        ? "release list"
        : this.stage === "checksums"
          ? "release checksums"
          : "release archive";
    const status = this.status === undefined ? "" : ` (HTTP ${this.status})`;
    return `Could not download the ${subject} from ${this.host}${status}. The installed version is unchanged.`;
  }
}

export class ReleaseNotFoundError extends Schema.TaggedError<ReleaseNotFoundError>()(
  "ReleaseNotFoundError",
  { repository: Schema.String, track: Schema.String, published: Schema.Number },
) {
  override get message(): string {
    return this.published === 0
      ? `The release repository ${this.repository} has no releases yet.`
      : `The release repository ${this.repository} has no ${this.track} release.`;
  }
}

export class ReleaseAssetMissingError extends Schema.TaggedError<ReleaseAssetMissingError>()(
  "ReleaseAssetMissingError",
  { version: Schema.String, target: Schema.String },
) {
  override get message(): string {
    return `Release ${this.version} has no runtime archive for ${this.target}.`;
  }
}

export class ReleaseAssetOutsideChannelError extends Schema.TaggedError<ReleaseAssetOutsideChannelError>()(
  "ReleaseAssetOutsideChannelError",
  { asset: Schema.String, host: Schema.String },
) {
  override get message(): string {
    return `Release asset ${this.asset} points outside the update channel (${this.host}), so it was not downloaded.`;
  }
}

export class ReleaseChecksumMissingError extends Schema.TaggedError<ReleaseChecksumMissingError>()(
  "ReleaseChecksumMissingError",
  { version: Schema.String, asset: Schema.String },
) {
  override get message(): string {
    return `Release ${this.version} has no SHA256SUMS entry for ${this.asset}, so it was not installed.`;
  }
}

export class ReleaseChecksumMismatchError extends Schema.TaggedError<ReleaseChecksumMismatchError>()(
  "ReleaseChecksumMismatchError",
  { version: Schema.String, asset: Schema.String },
) {
  override get message(): string {
    return `The downloaded ${this.asset} does not match its SHA256SUMS entry, so release ${this.version} was rejected.`;
  }
}

export class ReleaseUnpackError extends Schema.TaggedError<ReleaseUnpackError>()(
  "ReleaseUnpackError",
  {
    version: Schema.String,
    exitCode: Schema.optional(Schema.Number),
    cause: Schema.optional(Schema.Defect()),
  },
) {
  override get message(): string {
    return `Could not unpack release ${this.version}. The installed version is unchanged.`;
  }
}

export class ReleaseFileError extends Schema.TaggedError<ReleaseFileError>()("ReleaseFileError", {
  stage: Schema.Literals(["lock", "read-state", "write-state", "stage", "publish"]),
  path: Schema.String,
  cause: Schema.Defect(),
}) {
  override get message(): string {
    const action =
      this.stage === "lock"
        ? "take the update lock"
        : this.stage === "read-state"
          ? "read the update state"
          : this.stage === "write-state"
            ? "record the update state"
            : this.stage === "stage"
              ? "stage the release"
              : "publish the staged release";
    return `Could not ${action} at ${this.path}. The installed version is unchanged.`;
  }
}

export class ReleaseStateInvalidError extends Schema.TaggedError<ReleaseStateInvalidError>()(
  "ReleaseStateInvalidError",
  { path: Schema.String },
) {
  override get message(): string {
    return `The update state at ${this.path} is unreadable. Remove it and run the update again.`;
  }
}

export class ReleaseUpdateBusyError extends Schema.TaggedError<ReleaseUpdateBusyError>()(
  "ReleaseUpdateBusyError",
  { path: Schema.String, pid: Schema.optional(Schema.Number) },
) {
  override get message(): string {
    return this.pid === undefined
      ? `Another update holds ${this.path}. Wait for it to finish, or remove the file if no update is running.`
      : `Another update is already running (process ${this.pid}). Wait for it to finish.`;
  }
}

export class ReleaseSourceCheckoutRefusedError extends Schema.TaggedError<ReleaseSourceCheckoutRefusedError>()(
  "ReleaseSourceCheckoutRefusedError",
  { checkout: Schema.String },
) {
  override get message(): string {
    return `This runs from the source checkout at ${this.checkout}. Update it with git; the update channel only replaces installed runtimes.`;
  }
}

export class ReleaseUnmanagedInstallRefusedError extends Schema.TaggedError<ReleaseUnmanagedInstallRefusedError>()(
  "ReleaseUnmanagedInstallRefusedError",
  { executable: Schema.String },
) {
  override get message(): string {
    return `${this.executable} is not a runtime installed in this home, so the update channel does not replace it.`;
  }
}

export class ReleaseRestartNotPendingError extends Schema.TaggedError<ReleaseRestartNotPendingError>()(
  "ReleaseRestartNotPendingError",
  {},
) {
  override get message(): string {
    return "No update is waiting for a restart.";
  }
}

export class ReleaseRestartError extends Schema.TaggedError<ReleaseRestartError>()(
  "ReleaseRestartError",
  { version: Schema.String, cause: Schema.Defect() },
) {
  override get message(): string {
    return `Restarting into ${this.version} failed. The update is still pending approval.`;
  }
}

export type ReleaseChannelError =
  | ReleaseChannelNotConfiguredError
  | ReleaseChannelInvalidError
  | ReleaseChannelUnauthenticatedError
  | ReleaseRepositoryNotFoundError
  | ReleaseChannelRequestError
  | ReleaseNotFoundError
  | ReleaseAssetMissingError
  | ReleaseAssetOutsideChannelError;

export type ReleaseInstallRefusedError =
  | ReleaseSourceCheckoutRefusedError
  | ReleaseUnmanagedInstallRefusedError;

export type ReleaseUpdateError =
  | ReleaseChannelError
  | ReleaseInstallRefusedError
  | ReleaseChecksumMissingError
  | ReleaseChecksumMismatchError
  | ReleaseUnpackError
  | ReleaseFileError
  | ReleaseStateInvalidError
  | ReleaseUpdateBusyError
  | ReleaseRestartNotPendingError
  | ReleaseRestartError;

export function describeReleaseUpdateFailure(error: ReleaseUpdateError): {
  readonly line: string;
  readonly exitCode: 1;
} {
  return { line: error.message.replace(/\s+/g, " ").trim(), exitCode: 1 };
}
