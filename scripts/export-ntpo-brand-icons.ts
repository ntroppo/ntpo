import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as NodePath from "@effect/platform-node/NodePath";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import sharp from "sharp";

import { BRAND_CHANNEL_ICON_BACKGROUND, type BrandChannel } from "@ntpo/shared/brandChannels";
import {
  NTPO_MARK_VIEWBOX,
  NTPO_ICON_PALETTES,
  NTPO_MARK_STEM_OPACITY,
  ntpoFullMarkSvgElements,
  ntpoAppIconSvg,
  ntpoMarkLayerSvg,
} from "@ntpo/shared/ntpoMark";
import { BRAND_ASSET_PATHS, DEVELOPMENT_PUBLIC_ICON_OVERRIDES } from "./lib/brand-assets.ts";
import { encodePngIco, WINDOWS_ICON_SIZES } from "./lib/icon-export.ts";

const fs = Effect.runSync(FileSystem.FileSystem.pipe(Effect.provide(NodeFileSystem.layer)));
const pathApi = Effect.runSync(Path.Path.pipe(Effect.provide(NodePath.layer)));
const REPOSITORY_ROOT = pathApi.resolve(import.meta.dirname, "..");
const CANVAS = 1024;
const SMALL_ICON_INK_FRACTION = 0.9;
const TRAY_DIRECTORY = "apps/desktop/resources/tray";
export type IconOutputs = Map<string, Buffer>;

const svgPng = (svg: string) => sharp(Buffer.from(svg)).png().toBuffer();

const opaqueIconPng = (channel: BrandChannel, size: number) =>
  sharp(
    Buffer.from(
      ntpoAppIconSvg({
        channel,
        size,
        ...(size <= 32 ? { inkFraction: SMALL_ICON_INK_FRACTION } : {}),
      }),
    ),
  )
    .removeAlpha()
    .png()
    .toBuffer();

async function crispAlphaPng(svg: string) {
  const { data, info } = await sharp(Buffer.from(svg))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  for (let offset = 3; offset < data.length; offset += 4) {
    data[offset] = Math.round(255 * Math.min(1, ((data[offset] ?? 0) / 255) * 1.35) ** 0.85);
  }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
    .png()
    .toBuffer();
}

function templateMarkSvg(size: number, optical: number) {
  const ink = { ink: "#000000", inkSub: "#000000" };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${ntpoMarkLayerSvg(ink, size, optical / size)}</svg>`;
}

const trayBadgeSvg = (size: number, radius: number) =>
  ntpoAppIconSvg({ size, radius, inkFraction: SMALL_ICON_INK_FRACTION });

export async function renderNtpoIconOutputs(
  repositoryRoot = REPOSITORY_ROOT,
): Promise<IconOutputs> {
  const outputs: IconOutputs = new Map();
  const text = (path: string, contents: string) => outputs.set(path, Buffer.from(`${contents}\n`));
  const variants = [
    {
      channel: "stable",
      directory: "prod",
      prefix: "production",
      universal: BRAND_ASSET_PATHS.productionLinuxIconPng,
      mac: BRAND_ASSET_PATHS.productionMacIconPng,
    },
    {
      channel: "dev",
      directory: "dev",
      prefix: "development",
      universal: BRAND_ASSET_PATHS.developmentUniversalIconPng,
      mac: BRAND_ASSET_PATHS.developmentDesktopIconPng,
    },
  ] as const;
  for (const variant of variants) {
    const color = BRAND_CHANNEL_ICON_BACKGROUND[variant.channel];
    const project = `assets/${variant.directory}/app-icon.icon`;
    text(
      `${project}/Assets/text.svg`,
      `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">${ntpoMarkLayerSvg(NTPO_ICON_PALETTES[variant.channel], 128, undefined, { id: "ntpo-stem", shadow: NTPO_ICON_PALETTES[variant.channel].background })}</svg>`,
    );
    const rgb = [1, 3, 5].map((offset) =>
      (Number.parseInt(color.slice(offset, offset + 2), 16) / 255).toFixed(5),
    );
    text(
      `${project}/icon.json`,
      JSON.stringify(
        {
          fill: { solid: `srgb:${rgb.join(",")},1.00000` },
          groups: [
            {
              layers: [
                {
                  glass: false,
                  "image-name": "text.svg",
                  name: "ntpo",
                  position: { scale: 8, "translation-in-points": [0, 0] },
                },
              ],
              shadow: { kind: "neutral", opacity: 0 },
              translucency: { enabled: false, value: 0 },
            },
          ],
          "supported-platforms": { circles: ["watchOS"], squares: "shared" },
        },
        null,
        2,
      ).replace(
        /\[\s+([^[\]{}]*?)\s+\]/g,
        (_match, items: string) => `[${items.split(/,\s*/).join(", ")}]`,
      ),
    );
    const universal = await opaqueIconPng(variant.channel, CANVAS);
    outputs.set(variant.universal, universal);
    outputs.set(BRAND_ASSET_PATHS[`${variant.prefix}IosIconPng`], universal);
    const body = await sharp(universal).resize(824, 824).png().toBuffer();
    const mask = Buffer.from(
      '<svg width="824" height="824"><rect width="824" height="824" rx="185" fill="white"/></svg>',
    );
    const rounded = await sharp(body)
      .ensureAlpha()
      .composite([{ input: mask, blend: "dest-in" }])
      .png()
      .toBuffer();
    outputs.set(
      variant.mac,
      await sharp({
        create: { width: CANVAS, height: CANVAS, channels: 4, background: "#00000000" },
      })
        .composite([{ input: rounded, left: 100, top: 100 }])
        .png()
        .toBuffer(),
    );
    outputs.set(
      BRAND_ASSET_PATHS[`${variant.prefix}WebAppleTouchIconPng`],
      await opaqueIconPng(variant.channel, 180),
    );
    outputs.set(
      BRAND_ASSET_PATHS[`${variant.prefix}WebIcon192Png`],
      await opaqueIconPng(variant.channel, 192),
    );
    outputs.set(
      BRAND_ASSET_PATHS[`${variant.prefix}WebIcon512Png`],
      await opaqueIconPng(variant.channel, 512),
    );
    outputs.set(
      BRAND_ASSET_PATHS[`${variant.prefix}WebFavicon16Png`],
      await opaqueIconPng(variant.channel, 16),
    );
    outputs.set(
      BRAND_ASSET_PATHS[`${variant.prefix}WebFavicon32Png`],
      await opaqueIconPng(variant.channel, 32),
    );
    const ico = encodePngIco(
      await Promise.all(
        WINDOWS_ICON_SIZES.map(async (size) => ({
          size,
          contents: await opaqueIconPng(variant.channel, size),
        })),
      ),
    );
    outputs.set(BRAND_ASSET_PATHS[`${variant.prefix}WindowsIconIco`], ico);
    outputs.set(BRAND_ASSET_PATHS[`${variant.prefix}WebFaviconIco`], ico);
  }
  for (const override of DEVELOPMENT_PUBLIC_ICON_OVERRIDES) {
    const contents = outputs.get(override.sourceRelativePath);
    if (!contents) throw new Error(`Missing generated source: ${override.sourceRelativePath}`);
    outputs.set(override.targetRelativePath, contents);
  }
  text("assets/prod/logo.svg", ntpoAppIconSvg({ size: 128, radius: 10 }));
  outputs.set(`${TRAY_DIRECTORY}/tray-linux.png`, await svgPng(trayBadgeSvg(32, 7)));
  outputs.set(`${TRAY_DIRECTORY}/tray.png`, await svgPng(trayBadgeSvg(16, 3.5)));
  outputs.set(`${TRAY_DIRECTORY}/tray@2x.png`, await svgPng(trayBadgeSvg(32, 7)));
  outputs.set(`${TRAY_DIRECTORY}/trayTemplate.png`, await crispAlphaPng(templateMarkSvg(18, 16)));
  outputs.set(
    `${TRAY_DIRECTORY}/trayTemplate@2x.png`,
    await crispAlphaPng(templateMarkSvg(36, 30)),
  );
  for (const [channel, color] of [["latest", "#303034"]] as const) {
    const path = `apps/desktop/resources/dmg/dmg-background-${channel}.svg`;
    const source = await Effect.runPromise(fs.readFileString(pathApi.join(repositoryRoot, path)));
    const block = `<svg id="ntpo-mark" x="31" y="21" width="22" height="22" viewBox="${NTPO_MARK_VIEWBOX}" fill="none">${ntpoFullMarkSvgElements(color, { stemOpacity: NTPO_MARK_STEM_OPACITY })}</svg>`;
    const match = /<svg id="ntpo-mark"[\s\S]*?<\/svg>/;
    if (!match.test(source)) throw new Error(`Missing NTPO mark block: ${path}`);
    outputs.set(path, Buffer.from(source.replace(match, block)));
  }
  return outputs;
}

export async function applyIconOutputs(
  outputs: IconOutputs,
  repositoryRoot: string,
  check: boolean,
  report: (message: string) => void = console.log,
) {
  let stale = 0;
  for (const [path, contents] of outputs) {
    const target = pathApi.join(repositoryRoot, path);
    if (check) {
      const actual = (await Effect.runPromise(fs.exists(target)))
        ? Buffer.from(await Effect.runPromise(fs.readFile(target)))
        : undefined;
      if (!actual?.equals(contents)) {
        report(`stale ${path}`);
        stale++;
      }
    } else {
      await Effect.runPromise(fs.makeDirectory(pathApi.dirname(target), { recursive: true }));
      await Effect.runPromise(fs.writeFile(target, contents));
      report(`wrote ${path}`);
    }
  }
  report(
    check
      ? `Checked ${outputs.size} outputs; ${stale} stale.`
      : `Generated ${outputs.size} outputs.`,
  );
  return stale === 0 ? 0 : 1;
}

export async function exportNtpoIcons(
  repositoryRoot = REPOSITORY_ROOT,
  check = false,
  report?: (message: string) => void,
) {
  return applyIconOutputs(
    await renderNtpoIconOutputs(repositoryRoot),
    repositoryRoot,
    check,
    report,
  );
}

if (import.meta.main) {
  process.exitCode = await exportNtpoIcons(REPOSITORY_ROOT, process.argv.includes("--check"));
}
