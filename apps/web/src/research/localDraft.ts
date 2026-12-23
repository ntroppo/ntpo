import { Atom } from "effect/reactivity";
import { readPosition, writePosition } from "./shell/readingPosition";

// Keep the live value in its registry even if device storage is unavailable.
export const draftFailed = Atom.family((_key: string) => Atom.make(false).pipe(Atom.keepAlive));

export function localDraft<T>(
  key: string,
  blank: T,
  decode: (raw: string) => T,
  encode: (value: T) => string | null,
) {
  return Atom.writable(
    () => {
      const raw = readPosition(key);
      if (!raw) return blank;
      try {
        return decode(raw);
      } catch {
        return blank;
      }
    },
    (ctx, value: T) => {
      ctx.setSelf(value);
      try {
        ctx.set(draftFailed(key), !writePosition(key, encode(value)));
      } catch {
        ctx.set(draftFailed(key), true);
      }
    },
  ).pipe(Atom.keepAlive);
}
