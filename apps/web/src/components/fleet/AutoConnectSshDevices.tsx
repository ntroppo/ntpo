import { useAtomValue } from "@effect/atom-react";
import { useEffect, useRef } from "react";

import { fleetPageEnvironmentsAtom } from "~/state/fleet";
import { useAutoConnectSshDevices, useRegisteredSshHosts } from "~/state/registeredSshHosts";
import { useStableCallback } from "../../hooks/useStableCallback";
import { autoConnectDelay, connectsByItself, useDeviceTasks } from "./deviceTasks";

// The desktop reads four devices at once and answers "busy" beyond that; leave one for the person.
const MAX_CONNECTING = 3;

/** Connects the registered SSH devices, and again after a failure, until the person disconnects one. */
export function AutoConnectSshDevices() {
  const [enabled] = useAutoConnectSshDevices();
  const environments = useAtomValue(fleetPageEnvironmentsAtom);
  const ssh = useRegisteredSshHosts(
    environments.flatMap((environment) => environment.sshAliases),
    enabled,
  );
  const { devices, refresh, isDisconnected } = useDeviceTasks();
  const attempted = useRef(new Set<string>());
  const failures = useRef(new Map<string, number>());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const queued = useRef(new Set<string>());
  const connecting = useRef(0);
  const hostsKey =
    enabled && window.desktopBridge?.readTmux
      ? (ssh.data ?? []).map((host) => host.alias).join("\n")
      : "";

  const cancel = (alias: string) => {
    clearTimeout(timers.current.get(alias));
    timers.current.delete(alias);
  };
  const drain = useStableCallback(function next() {
    for (const alias of queued.current) {
      if (connecting.current >= MAX_CONNECTING) return;
      queued.current.delete(alias);
      if (isDisconnected(alias)) continue;
      connecting.current += 1;
      void refresh(alias).finally(() => {
        connecting.current -= 1;
        next();
      });
    }
  });
  const connect = (alias: string) => {
    queued.current.add(alias);
    drain();
  };
  const sync = useStableCallback(() => {
    const aliases = new Set(hostsKey.split("\n").filter(Boolean));
    for (const alias of timers.current.keys()) if (!aliases.has(alias)) cancel(alias);
    for (const seen of [attempted.current, queued.current])
      for (const alias of seen) if (!aliases.has(alias)) seen.delete(alias);
    for (const alias of aliases) {
      const snapshot = devices.get(alias);
      if (snapshot?.kind === "error" && connectsByItself(snapshot.code)) {
        if (timers.current.has(alias) || queued.current.has(alias)) continue;
        const count = failures.current.get(alias) ?? 0;
        failures.current.set(alias, count + 1);
        timers.current.set(
          alias,
          setTimeout(() => {
            timers.current.delete(alias);
            connect(alias);
          }, autoConnectDelay(count)),
        );
        continue;
      }
      cancel(alias);
      if (snapshot?.kind === "list") failures.current.delete(alias);
      if (snapshot || attempted.current.has(alias) || isDisconnected(alias)) continue;
      attempted.current.add(alias);
      connect(alias);
    }
  });
  const retryNow = useStableCallback(() => {
    for (const alias of timers.current.keys()) {
      cancel(alias);
      failures.current.delete(alias);
      connect(alias);
    }
  });

  // oxlint-disable-next-line ntpo/react-effect-budget -- connect devices over SSH when the list or a result changes.
  useEffect(sync, [sync, hostsKey, devices]);

  // oxlint-disable-next-line ntpo/react-effect-budget -- retry at once when the network returns, and stop the timers with the app.
  useEffect(() => {
    const pending = timers.current;
    const waiting = queued.current;
    window.addEventListener("online", retryNow);
    return () => {
      window.removeEventListener("online", retryNow);
      for (const timer of pending.values()) clearTimeout(timer);
      pending.clear();
      waiting.clear();
    };
  }, [retryNow]);

  return null;
}
