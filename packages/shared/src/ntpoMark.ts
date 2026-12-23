import { BRAND_CHANNEL_ICON_BACKGROUND, type BrandChannel } from "./brandChannels.ts";

export const NTPO_MARK_GRID = 24;
export const NTPO_MARK_VIEWBOX = "25.9 13.6 212 212";
const NTPO_MARK_INK_BOX = { x: 25.9, y: 13.6, width: 212, height: 212 } as const;
export const NTPO_MARK_APP_VIEWBOX = "0 0 256 256";
export const NTPO_MARK_APP_SIZE = 256;
export const NTPO_MARK_STEM_TOP_PATH =
  "M 124.70,36.02 C 124.60,41.35 124.51,46.68 124.27,52.00 C 124.14,54.89 124.10,57.79 124.04,60.73 C 123.88,67.54 123.61,74.54 123.34,81.35 C 122.68,97.44 121.96,113.49 121.02,129.56 L 130.95,135.71 C 130.66,115.23 130.07,94.72 129.14,74.25 C 128.90,69.01 128.64,63.79 128.42,58.55 C 128.33,56.31 128.25,54.16 128.12,52.00 C 127.79,46.66 127.54,41.32 127.30,35.98 C 127.27,35.26 126.70,34.69 125.98,34.70 C 125.26,34.71 124.71,35.30 124.70,36.02 Z";
export const NTPO_MARK_STEM_BOTTOM_PATH =
  "M 119.02,160.03 C 118.20,171.39 117.27,183.19 116.21,195.68 L 131.20,196.00 C 131.20,185.26 131.20,175.67 131.17,166.75 Z";
export const NTPO_MARK_INK_PATH =
  "M 132.71,40.18 C 133.35,45.45 134.00,50.72 134.48,56.00 C 134.94,61.08 135.66,66.02 136.43,71.31 C 138.89,88.20 144.31,125.28 158.31,136.08 C 163.67,140.23 171.49,141.42 178.48,141.42 C 197.13,141.42 213.09,132.92 225.31,119.20 C 221.01,132.27 213.05,150.33 199.24,155.64 C 193.53,157.83 184.80,158.62 178.92,158.62 C 134.64,158.62 101.62,113.91 61.79,113.91 C 48.46,113.91 34.75,118.92 34.75,134.25 C 34.75,140.94 37.36,145.15 40.30,149.04 C 59.50,174.47 93.32,187.26 120.61,202.35 L 127.39,189.65 C 101.29,176.49 69.16,165.64 49.44,143.49 C 47.84,141.69 45.00,138.33 45.00,133.92 C 45.00,125.17 56.19,123.31 62.85,123.31 C 67.30,123.31 71.99,124.14 76.21,125.62 C 83.79,128.28 92.33,133.91 99.02,138.43 C 124.57,155.65 150.94,175.19 183.18,175.19 C 187.83,175.19 192.26,174.78 196.63,173.39 C 214.17,167.81 223.25,148.84 226.70,132.11 C 228.09,125.39 228.82,117.82 229.33,110.96 C 216.84,124.36 203.84,132.86 185.02,132.86 C 177.89,132.86 170.05,131.64 164.62,127.83 C 148.88,116.78 142.50,76.23 138.22,56.00 C 137.09,50.64 136.19,45.23 135.29,39.82 C 135.17,39.11 134.53,38.61 133.82,38.71 C 133.11,38.81 132.62,39.47 132.71,40.18 Z";
export const NTPO_MARK_JOIN_CIRCLE = { cx: 124, cy: 196, r: 7.2 } as const;
export const NTPO_MARK_STEM_OPACITY = 0.62;

export interface NtpoIconPalette {
  readonly background: string;
  readonly ink: string;
  readonly inkSub: string;
}

const iconPalette = (channel: BrandChannel): NtpoIconPalette => ({
  background: BRAND_CHANNEL_ICON_BACKGROUND[channel],
  ink: "#eef1f6",
  inkSub: "#a6adbb",
});

export const NTPO_ICON_PALETTES: Record<BrandChannel, NtpoIconPalette> = {
  stable: iconPalette("stable"),
  dev: iconPalette("dev"),
};

export interface NtpoStemShading {
  /** Prefix for the gradient ids; must be unique within the document. */
  readonly id: string;
  /** Colour the stems darken toward where the sweep passes over them. */
  readonly shadow: string;
}

export interface NtpoMarkSvgOptions {
  readonly stemColor?: string;
  readonly stemOpacity?: number;
  readonly stemShading?: NtpoStemShading;
}

// The sweep casts a shadow on each stem where it passes over it, and the lower stem melts into
// the white end cap (top at y=188.8) so stem and cap never meet at a hard edge.
// Stops are [offset, mix]: mix > 0 moves the stem colour toward ink, mix < 0 toward the shadow.
const NTPO_STEM_GRADIENTS = [
  {
    path: NTPO_MARK_STEM_TOP_PATH,
    y1: 35,
    y2: 134,
    stops: [
      [0, 0.45],
      [0.55, 0.2],
      [1, -0.27],
    ],
  },
  {
    path: NTPO_MARK_STEM_BOTTOM_PATH,
    y1: 161,
    y2: 190,
    stops: [
      [0, -0.31],
      [0.38, -0.16],
      [1, 1],
    ],
  },
] as const;

function mixHex(from: string, to: string, amount: number): string {
  const channel = (hex: string, index: number) =>
    Number.parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16);
  return `#${[0, 1, 2]
    .map((index) => {
      const start = channel(from, index);
      const value = Math.round(start + (channel(to, index) - start) * amount);
      return value.toString(16).padStart(2, "0");
    })
    .join("")}`;
}

function shadedStemElements(ink: string, stem: string, shading: NtpoStemShading): string {
  const gradients = NTPO_STEM_GRADIENTS.map(({ y1, y2, stops }, index) => {
    const body = stops
      .map(([offset, mix]) => {
        const color = mix >= 0 ? mixHex(stem, ink, mix) : mixHex(stem, shading.shadow, -mix);
        return `<stop offset="${offset}" stop-color="${color}"/>`;
      })
      .join("");
    return `<linearGradient id="${shading.id}-${index}" gradientUnits="userSpaceOnUse" x1="0" y1="${y1}" x2="0" y2="${y2}">${body}</linearGradient>`;
  }).join("");
  const paths = NTPO_STEM_GRADIENTS.map(
    ({ path }, index) => `<path d="${path}" fill="url(#${shading.id}-${index})"/>`,
  ).join("");
  return `<defs>${gradients}</defs>${paths}`;
}

export function ntpoFullMarkSvgElements(color: string, options: NtpoMarkSvgOptions = {}): string {
  const stemColor = options.stemColor ?? color;
  const stemOpacity =
    options.stemOpacity === undefined || options.stemOpacity === 1
      ? ""
      : ` fill-opacity="${options.stemOpacity}"`;
  const { cx, cy, r } = NTPO_MARK_JOIN_CIRCLE;
  const stems = options.stemShading
    ? shadedStemElements(color, stemColor, options.stemShading)
    : `<path d="${NTPO_MARK_STEM_TOP_PATH}" fill="${stemColor}"${stemOpacity}/>` +
      `<path d="${NTPO_MARK_STEM_BOTTOM_PATH}" fill="${stemColor}"${stemOpacity}/>`;
  return (
    stems +
    `<path d="${NTPO_MARK_INK_PATH}" fill="${color}"/>` +
    `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}"/>`
  );
}

// Below ~36 device pixels the outlined mark turns to texture, so small renders draw the
// strokes' centrelines instead while preserving the full loop-and-stem silhouette.
type NtpoMarkDetail = "full" | "small";

function ntpoMarkDetailForPixels(pixels: number): NtpoMarkDetail {
  return pixels <= 36 ? "small" : "full";
}

const NTPO_SMALL_SWEEP_PATH =
  "M 123.9,195.9 C 101.9,184.4 67.9,170.2 51.0,153.2 C 46.0,148.2 40.4,141.4 40.8,133.9 C 41.2,127.5 45.5,123.0 51.2,120.7 C 60.5,117.1 72.4,119.0 81.4,122.6 C 112.9,135.0 142.7,169.0 184.5,166.7 C 214.4,165.1 223.2,139.5 228.0,114.0";
const NTPO_SMALL_CREST_PATH =
  "M 228.0,114.0 C 216.9,126.7 203.9,135.1 186.8,136.7 C 179.0,137.5 168.3,136.8 161.8,132.0 C 143.7,118.5 137.2,62.3 134.0,40.0";
export const NTPO_SMALL_MARK_STROKES = {
  small: {
    sweep: NTPO_SMALL_SWEEP_PATH,
    crest: NTPO_SMALL_CREST_PATH,
    sweepWidth: 18,
    crestWidth: 12,
    stemWidth: 13,
    stems: ["M 126,40 L 124.93,123.3", "M 124.30,172.3 L 124,196"],
  },
} as const;

function ntpoMarkSvgElements(
  detail: NtpoMarkDetail,
  color: string,
  options: NtpoMarkSvgOptions = {},
): string {
  if (detail === "full") return ntpoFullMarkSvgElements(color, options);
  const strokes = NTPO_SMALL_MARK_STROKES[detail];
  const stemColor = options.stemColor ?? color;
  const stemOpacity =
    options.stemOpacity === undefined || options.stemOpacity === 1
      ? ""
      : ` stroke-opacity="${options.stemOpacity}"`;
  const line = (d: string, stroke: string, width: number, cap: string, extra = "") =>
    `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="${cap}" stroke-linejoin="round"${extra}/>`;
  return (
    strokes.stems.map((d) => line(d, stemColor, strokes.stemWidth, "round", stemOpacity)).join("") +
    line(strokes.sweep, color, strokes.sweepWidth, "round") +
    line(strokes.crest, color, strokes.crestWidth, "round")
  );
}

export interface NtpoAppIconSvgOptions {
  readonly channel?: BrandChannel;
  readonly size?: number;
  readonly radius?: number;
  readonly inkFraction?: number;
  readonly gradientId?: string;
}

function markTransform(size: number, inkFraction: number | undefined): string {
  if (inkFraction === undefined) {
    return size === NTPO_MARK_APP_SIZE ? "" : `scale(${size / NTPO_MARK_APP_SIZE})`;
  }
  const { x, y, width, height } = NTPO_MARK_INK_BOX;
  const scale = (size * inkFraction) / width;
  const tx = size / 2 - (x + width / 2) * scale;
  const ty = size / 2 - (y + height / 2) * scale;
  return `translate(${+tx.toFixed(4)} ${+ty.toFixed(4)}) scale(${+scale.toFixed(6)})`;
}

export function ntpoMarkLayerSvg(
  palette: Pick<NtpoIconPalette, "ink" | "inkSub">,
  size: number,
  inkFraction?: number,
  stemShading?: NtpoStemShading,
): string {
  const detail = ntpoMarkDetailForPixels(size);
  const transform = markTransform(size, inkFraction);
  const elements = ntpoMarkSvgElements(detail, palette.ink, {
    stemColor: palette.inkSub,
    ...(stemShading ? { stemShading } : {}),
  });
  return transform ? `<g transform="${transform}">${elements}</g>` : elements;
}

export function ntpoAppIconSvg(options: NtpoAppIconSvgOptions = {}): string {
  const channel = options.channel ?? "stable";
  const size = options.size ?? NTPO_MARK_APP_SIZE;
  const palette = NTPO_ICON_PALETTES[channel];
  const id = options.gradientId ?? `ntpo-${channel}-stem`;
  const rx = options.radius ? ` rx="${options.radius}"` : "";
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">` +
    `<rect width="${size}" height="${size}"${rx} fill="${palette.background}"/>` +
    ntpoMarkLayerSvg(palette, size, options.inkFraction, { id, shadow: palette.background }) +
    `</svg>`
  );
}
