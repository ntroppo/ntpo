import { readEnvironments } from "./environments";
import { activeAddress } from "./personalSync.logic";
import { managePersonalSync, readPersonalSync } from "./personalSync";
import { readPreparedConnection } from "./session";

export async function runLocalSyncCommand(command: string) {
  const devices = readEnvironments()
    .filter(
      (e) =>
        e.connection.phase === "connected" &&
        activeAddress(e.entry, readPreparedConnection(e.environmentId)),
    )
    .map(({ label, environmentId }) => ({ label: label.slice(0, 64), id: environmentId }));
  const run = async (action: Parameters<typeof managePersonalSync>[0]) => {
    if (readPersonalSync().busy) throw new Error("Busy");
    await managePersonalSync(action);
    return readPersonalSync().result;
  };
  const [name, value] = command.split("=");
  let result;
  if (name === "start" || name === "disconnect") result = await run({ action: name });
  else if (name === "join") {
    const device = devices.find((device) => device.id === value);
    if (!device) throw new Error("Direct HTTPS pairing required");
    result = await run({ action: "request", target: device.id });
  } else {
    result = await run({ action: "refresh" });
    if (name === "approve" || name === "remove") {
      const member =
        result.state === "linked" &&
        result.devices?.find((d) =>
          name === "approve" ? d.code === value && d.expiresAt > Date.now() : d.id === value,
        );
      if (!member || result.state !== "linked") throw new Error("Unknown device or expired code");
      result = await run({ action: name, id: member.id, group: result.snapshot.group });
    }
  }
  if (name !== "status") {
    const expected =
      name === "disconnect"
        ? result.state === "off" || result.state === "unlinked"
        : result.state === "linked" || (name === "join" && result.state === "pending");
    if (!expected) throw new Error("Sync action was not completed");
  }
  const offset = Number(name === "status" ? (value ?? 0) : 0);
  const { target } = readPersonalSync();
  return JSON.stringify(
    {
      state: result.state,
      target,
      ...(result.state === "linked"
        ? {
            revision: result.snapshot.revision,
            aliasCount: result.snapshot.aliases.length,
            registeredAliases: result.snapshot.aliases.slice(offset, offset + 48),
            nextOffset: result.snapshot.aliases.length > offset + 48 ? offset + 48 : null,
            members: result.devices,
          }
        : result.state === "pending"
          ? { code: result.code, expiresAt: result.expiresAt }
          : {}),
      ...(!target
        ? {
            directDevices: devices.slice(offset, offset + 48),
            nextOffset: devices.length > offset + 48 ? offset + 48 : null,
          }
        : {}),
    },
    null,
    2,
  );
}
