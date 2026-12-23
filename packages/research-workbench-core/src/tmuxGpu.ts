// Only the last table is meaningful. Never combine devices across separate allocations.
export function lastGpuTable(screen: string) {
  const lines = screen.split("\n");
  const start = lines.findLastIndex((l) => /^\s*\|\s*NVIDIA-SMI\s+\d/u.test(l));
  if (start < 0) return null;
  let previous = start - 1;
  while (
    previous >= 0 &&
    previous >= start - 3 &&
    /^(?:\+[-+]+\+)?$/u.test(lines[previous]?.trim() ?? "")
  )
    previous--;
  const when = lines[previous]?.trim() ?? "";
  const date = /^[A-Za-z]{3} [A-Za-z]{3} +\d{1,2} +\d\d:\d\d:\d\d +\d{4}$/u.test(when)
    ? when
    : null;
  const cards: { index: string; model: string; used: string; total: string; load: string }[] = [];
  for (let i = start + 1; i < Math.min(start + 400, lines.length); i++) {
    const row = lines[i] ?? "";
    if (/^\s*\|\s*Processes:/u.test(row)) break;
    const head = row.match(/^\s*\|\s*(\d+)\s+([^|]{1,90}?)\s+(?:On|Off|N\/A)\s*\|/u);
    const stats = lines[i + 1]?.match(/\|\s*(\d+)MiB\s*\/\s*(\d+)MiB\s*\|\s*(\d+)%/u);
    if (
      head?.[1] &&
      head[2] &&
      stats?.[1] &&
      stats[2] &&
      stats[3] &&
      !cards.some((c) => c.index === head[1])
    )
      cards.push({
        index: head[1],
        model: head[2].trim(),
        used: stats[1],
        total: stats[2],
        load: stats[3],
      });
  }
  return cards.length ? { date, cards } : null;
}
