function open(name: string, upgrade: (database: IDBDatabase) => void, version?: number) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = version === undefined ? indexedDB.open(name) : indexedDB.open(name, version);
    request.addEventListener("upgradeneeded", () => upgrade(request.result));
    let blocked = false;
    request.addEventListener("success", () => {
      if (blocked) {
        request.result.close();
        return;
      }
      request.result.addEventListener("versionchange", () => request.result.close());
      resolve(request.result);
    });
    request.addEventListener("error", () => reject(request.error));
    request.addEventListener("blocked", () => {
      blocked = true;
      reject(new Error("Storage upgrade is blocked."));
    });
  });
}

export function createMigratingDatabaseOpener(
  name: string,
  version: number,
  upgrade: (database: IDBDatabase) => void,
) {
  return async () => {
    const database = await open(name, upgrade);
    if (database.version >= version) return database;
    database.close();
    return open(name, upgrade, version);
  };
}
