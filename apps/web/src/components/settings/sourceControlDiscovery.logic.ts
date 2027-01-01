import type { SourceControlProviderDiscoveryItem } from "@ntpo/contracts";
import * as Option from "effect/Option";

/** `git version 2.50.1.windows.1` and `gh version 2.108.0 (2026-12-16)` both carry a build suffix. */
export function discoveredVersion(version: Option.Option<string>): string | null {
  const text = Option.getOrNull(version);
  return text === null ? null : (/\d+(?:\.\d+)+/u.exec(text)?.[0] ?? text);
}

/** GitHub is always listed; another host appears only once someone signs in to it. */
export function isSourceControlHostShown(item: SourceControlProviderDiscoveryItem): boolean {
  if (item.kind === "github") return true;
  if (item.status !== "available") return false;
  return item.auth.status === "authenticated" || (item.auth.accounts?.length ?? 0) > 0;
}

export type SourceControlConnection =
  | { readonly state: "connected"; readonly account: string | null; readonly method: SignInMethod }
  | { readonly state: "off" | "signed-out" | "outdated" }
  | {
      readonly state: "failed";
      /** Null when the server could not tell, as opposed to a refused token. */
      readonly refused: SignInMethod | null;
      readonly reason: string | null;
    };

export type SignInMethod =
  | { readonly via: "token" | "cli" }
  | { readonly via: "environment"; readonly variable: string };

/** A server whose command line tool cannot report sign-ins says so only in this sentence. */
const OUTDATED_CLI = /\btoo old\b/u;

/** The server names the variable whose token it used only in this sentence. */
const TOKEN_VARIABLE = /(?:Using|token in) ([A-Z][A-Z0-9_]*TOKEN)\b/u;

/**
 * What a provider row says about its sign-in. A saved token wins over the server's token variable,
 * which wins over the command line login, in the order the server uses them.
 */
export function sourceControlConnection(
  item: Pick<SourceControlProviderDiscoveryItem, "auth">,
  tokenSaved: boolean,
): SourceControlConnection {
  const { auth } = item;
  const entries = auth.accounts ?? [];
  const detail = Option.getOrNull(auth.detail);
  const variable =
    entries.find((entry) => entry.environmentVariable)?.environmentVariable ??
    TOKEN_VARIABLE.exec(detail ?? "")?.[1];
  const method: SignInMethod = tokenSaved
    ? { via: "token" }
    : variable !== undefined
      ? { via: "environment", variable }
      : { via: "cli" };
  if (auth.status === "authenticated") {
    return { state: "connected", account: Option.getOrNull(auth.account), method };
  }
  if (auth.status === "unknown" && OUTDATED_CLI.test(detail ?? "")) return { state: "outdated" };
  if (auth.status === "unknown") return { state: "failed", refused: null, reason: detail };
  if (method.via !== "cli") return { state: "failed", refused: method, reason: detail };
  return { state: entries.some((entry) => entry.authenticated) ? "off" : "signed-out" };
}
