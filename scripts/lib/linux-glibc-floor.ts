/**
 * Node's official Linux builds and node-pty's prebuilds ask for glibc 2.28, but only for two
 * functions: `fcntl64`, which on 64-bit Linux is the same function as `fcntl`, and `statx`, a weak
 * import whose callers already handle its absence. Rewriting those imports in place lets the same
 * official binary start on glibc 2.27 (Ubuntu 18.04) and changes nothing on newer hosts.
 */
const FLOOR_MINOR = 27;
const EM_X86_64 = 62;
const SHT_DYNSYM = 11;
const SHT_GNU_VERNEED = 0x6ffffffe;
const SHT_GNU_VERSYM = 0x6fffffff;
const STB_WEAK = 2;
const VER_NDX_GLOBAL = 1;

/** Returns a copy that needs at most glibc 2.27, or throws naming the imports that prevent it. */
export function lowerLinuxGlibcFloor(input: Uint8Array): Uint8Array {
  const bytes = Uint8Array.from(input);
  const view = new DataView(bytes.buffer);
  if (
    bytes.length < 64 ||
    view.getUint32(0, false) !== 0x7f454c46 ||
    bytes[4] !== 2 ||
    bytes[5] !== 1
  )
    throw new Error("Expected a little-endian ELF64 file.");
  const u64 = (offset: number) => Number(view.getBigUint64(offset, true));
  const cString = (offset: number) => {
    const end = bytes.indexOf(0, offset);
    return new TextDecoder().decode(bytes.subarray(offset, end));
  };
  const sections = Array.from({ length: view.getUint16(60, true) }, (_, index) => {
    const at = u64(40) + index * view.getUint16(58, true);
    return {
      type: view.getUint32(at + 4, true),
      offset: u64(at + 24),
      size: u64(at + 32),
      link: view.getUint32(at + 40, true),
    };
  });
  const find = (type: number) => sections.find((section) => section.type === type);
  const symbols = find(SHT_DYNSYM);
  const versions = find(SHT_GNU_VERSYM);
  const needs = find(SHT_GNU_VERNEED);
  const strings = symbols && sections[symbols.link];
  if (!symbols || !versions || !needs || !strings)
    throw new Error("Expected a dynamically linked glibc executable or library.");

  // Every version this file asks of each library, by the index its symbols refer to.
  const wanted: Array<{ at: number; library: string; name: string; index: number }> = [];
  for (let need = needs.offset; ; need += view.getUint32(need + 12, true)) {
    const library = cString(strings.offset + view.getUint32(need + 4, true));
    let at = need + view.getUint32(need + 8, true);
    for (let left = view.getUint16(need + 2, true); left > 0; left--) {
      const name = cString(strings.offset + view.getUint32(at + 8, true));
      wanted.push({ at, library, name, index: view.getUint16(at + 6, true) });
      at += view.getUint32(at + 12, true);
    }
    if (view.getUint32(need + 12, true) === 0) break;
  }
  const tooNew = wanted.filter(
    ({ name }) => Number(/^GLIBC_2\.(\d+)/u.exec(name)?.[1] ?? 0) > FLOOR_MINOR,
  );
  if (tooNew.length === 0) return bytes;

  const blocked: string[] = [];
  // The first glibc release of each architecture, which carries every original function.
  const baseName = view.getUint16(18, true) === EM_X86_64 ? "GLIBC_2.2.5" : "GLIBC_2.17";
  const baseOf = (library: string) =>
    wanted.find((v) => v.library === library && v.name === baseName);
  for (let index = 1; index < symbols.size / 24; index++) {
    const versionAt = versions.offset + index * 2;
    const version = tooNew.find((v) => v.index === (view.getUint16(versionAt, true) & 0x7fff));
    if (!version) continue;
    const symbolAt = symbols.offset + index * 24;
    const nameAt = strings.offset + view.getUint32(symbolAt, true);
    const name = cString(nameAt);
    const base = baseOf(version.library);
    if (name === "fcntl64" && base) {
      bytes[nameAt + "fcntl".length] = 0;
      view.setUint16(versionAt, base.index, true);
    } else if (view.getUint8(symbolAt + 4) >> 4 === STB_WEAK) {
      // Unversioned: still bound where the host has it, null where it does not.
      view.setUint16(versionAt, VER_NDX_GLOBAL, true);
    } else blocked.push(`${name}@${version.name}`);
  }
  for (const version of tooNew) {
    const base = baseOf(version.library);
    if (!base) blocked.push(`${version.library}@${version.name}`);
    else {
      // Nothing refers to this entry any more; ask for the base version twice instead.
      bytes.copyWithin(version.at, base.at, base.at + 4);
      bytes.copyWithin(version.at + 8, base.at + 8, base.at + 12);
    }
  }
  if (blocked.length > 0)
    throw new Error(`Needs a glibc newer than 2.${FLOOR_MINOR}: ${blocked.join(", ")}`);
  return bytes;
}
