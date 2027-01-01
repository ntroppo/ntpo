/** Shared presenters take the client's translator and fall back to their English source. */
export type FleetText = (source: string, values?: Record<string, string | number>) => string;

export const englishFleetText: FleetText = (source, values) =>
  values === undefined
    ? source
    : source.replace(/\{(\w+)\}/g, (token, key: string) => String(values[key] ?? token));
