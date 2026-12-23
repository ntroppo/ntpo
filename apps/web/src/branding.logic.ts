export function formatAppDisplayName(input: {
  readonly baseName: string;
  readonly stageLabel: string;
}): string {
  const baseName = input.baseName === "NTPO" ? "ntpo" : input.baseName;
  if (input.stageLabel.trim().toLowerCase() === "latest") {
    return baseName;
  }

  return `${baseName} (${input.stageLabel})`;
}

function resolveHostedAppChannelLabel(channel: string | undefined): string | null {
  const normalized = channel?.trim().toLowerCase();
  return normalized === "latest" ? "Latest" : null;
}

export function resolveWebAppStageLabel(env: {
  readonly VITE_HOSTED_APP_CHANNEL?: string | undefined;
  readonly VITE_RELEASE_CHANNEL?: string | undefined;
  readonly DEV: boolean;
}): string {
  return (
    resolveHostedAppChannelLabel(env.VITE_HOSTED_APP_CHANNEL) ??
    (env.DEV || env.VITE_RELEASE_CHANNEL === "dev" ? "Dev" : "Beta")
  );
}

export function resolveWindowTitle(input: {
  readonly appDisplayName: string;
  readonly projectTitle: string | null;
  readonly threadTitle: string | null;

  readonly screenReader?: { readonly threadStatus: string | null };
  readonly desktop: boolean;
}): string {
  const threadTitle = input.threadTitle?.trim() ?? "";
  const status = input.screenReader?.threadStatus;
  if (threadTitle === "") {
    return status ? `${status}: ${input.appDisplayName}` : input.appDisplayName;
  }

  const projectTitle = input.projectTitle?.trim() ?? "";
  const context =
    projectTitle === ""
      ? threadTitle
      : input.screenReader
        ? `${threadTitle} - ${projectTitle}`
        : `${projectTitle} / ${threadTitle}`;
  const title = status ? `${status}: ${context}` : context;
  return input.desktop ? title : `${title} - ${input.appDisplayName}`;
}
