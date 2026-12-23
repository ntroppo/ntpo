import {
  BearerConnectionProfile,
  BearerConnectionTarget,
  PrimaryConnectionTarget,
} from "@ntpo/client-runtime/connection";
import { DEFAULT_SERVER_SETTINGS, EnvironmentId, type PersonalSnapshot } from "@ntpo/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@ntpo/contracts/settings";
import * as Option from "effect/Option";
import { expect, it } from "vite-plus/test";
import {
  selectPersonalData,
  applySnapshot,
  personalAddress,
  activeAddress,
  planExchange,
} from "./personalSync.logic";
const remote: PersonalSnapshot = {
  group: "group1",
  revision: 2,
  settings: { language: "ko", wordWrap: true },
  aliases: ["desktop"],
};
it("projects only safe settings and explicit, well-formed SSH aliases", () => {
  const data = selectPersonalData(
    {
      ...DEFAULT_CLIENT_SETTINGS,
      ...DEFAULT_SERVER_SETTINGS,
      language: "ko",
      privateKey: "secret",
      providerInstances: {},
      worktreesDirectory: "/private",
      sshConfig: "config",
    },
    ["gpu", "gpu", "---", "user@host", "x 1", "../x", "서버-2"],
  );
  expect(data.aliases).toEqual(["gpu", "서버-2"]);
  expect(data.settings.language).toBe("ko");
  expect(JSON.stringify(data)).not.toMatch(
    /secret|private|providerInstances|sshConfig|worktreesDirectory/,
  );
  expect(Object.keys(data.settings)).toHaveLength(26);
});
it("unions registrations and adopts the hub preferences when joining", () => {
  const mine = selectPersonalData({ language: "en" }, ["laptop"]);
  expect(planExchange(null, mine, remote)).toMatchObject({
    add: ["laptop"],
    remove: [],
    settings: {},
  });
  const reply = { ...remote, aliases: ["desktop", "laptop"] };
  expect(applySnapshot(mine, mine, reply)).toEqual({
    aliases: ["laptop", "desktop"],
    settings: remote.settings,
  });
});
it("reconciles offline edits including deletions and newer independent changes", () => {
  const base = {
    ...remote,
    revision: 1,
    aliases: ["deleted", "desktop"],
    settings: { language: "ko", wordWrap: false },
  };
  const local = selectPersonalData({ language: "en", wordWrap: false }, ["deleted", "local"]);
  expect(planExchange(base, local, remote)).toEqual({
    action: "exchange",
    group: remote.group,
    revision: 2,
    add: ["local"],
    remove: ["desktop"],
    settings: { language: "en" },
  });
  expect(() => planExchange({ ...base, group: "other" }, local, remote)).toThrow();
  expect(() => planExchange(remote, local, base)).toThrow();
  expect(
    planExchange(remote, selectPersonalData(remote.settings, remote.aliases), remote),
  ).toBeNull();
});
it("keeps local-only aliases and concurrent edits while applying a response", () => {
  const sent = selectPersonalData({ language: "de", wordWrap: false }, ["desktop"]);
  const now = { aliases: ["new", "lab:1"], settings: { ...sent.settings, language: "en" } };
  expect(applySnapshot(sent, now, remote)).toEqual({
    aliases: ["new", "lab:1"],
    settings: { wordWrap: true },
  });
});
it("pins direct HTTPS desktop connections and rejects other routes", () => {
  const props = {
    environmentId: EnvironmentId.make("home"),
    label: "home",
    connectionId: "paired",
  };
  const url = { httpBaseUrl: "https://pc.test/", wsBaseUrl: "wss://pc.test/" };
  const target = new BearerConnectionTarget(props);
  const profile = Option.some(new BearerConnectionProfile({ ...props, ...url }));
  const entry = { target, profile, enabled: true };
  expect(personalAddress(entry)).toBeTruthy();
  const prepared = {
    ...props,
    ...url,
    target,
    socketUrl: "wss://pc.test/api/ws?ticket=fake",
    httpAuthorization: null,
  };
  const learned = Option.some(new BearerConnectionProfile({ ...props, ...url, learned: true }));
  expect(
    activeAddress({ ...entry, alternateRoutes: [{ target, profile: learned }] }, prepared),
  ).toBe(personalAddress(entry));
  expect(activeAddress(entry, { ...prepared, socketUrl: "ws://pc.test/" })).toBeNull();
  expect(activeAddress(entry, { ...prepared, socketUrl: "wss://other.test/" })).toBeNull();
  expect(activeAddress(entry, null)).toBeNull();
  expect(personalAddress({ ...entry, enabled: false })).toBeNull();
  expect(personalAddress({ ...entry, alternateRoutes: [{ target, profile }] })).toBeNull();
  expect(
    personalAddress({ ...entry, target: new PrimaryConnectionTarget({ ...props, ...url }) }),
  ).toBeNull();
  for (const override of [
    { learned: true as const },
    { connectionId: "other" },
    { wsBaseUrl: "wss://other.test" },
    { httpBaseUrl: "http://pc.test" },
    { wsBaseUrl: "ws://pc.test" },
    { httpBaseUrl: "https://a:b@pc.test/" },
  ]) {
    expect(
      personalAddress({
        ...entry,
        profile: Option.some(new BearerConnectionProfile({ ...props, ...url, ...override })),
      }),
    ).toBeNull();
  }
});
