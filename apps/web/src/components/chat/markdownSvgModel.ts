export interface SafeSvgElementNode {
  readonly kind: "element";
  readonly tag: string;
  readonly attrs: Readonly<Record<string, string>>;
  readonly children: ReadonlyArray<SafeSvgNode>;
}

export interface SafeSvgTextNode {
  readonly kind: "text";
  readonly value: string;
}

export type SafeSvgNode = SafeSvgElementNode | SafeSvgTextNode;

const MAX_SVG_BYTES = 50_000;
const MAX_SVG_NODES = 400;
const MAX_SVG_DEPTH = 16;

const ALLOWED_TAGS = new Set([
  "svg",
  "g",
  "defs",
  "linearGradient",
  "radialGradient",
  "stop",
  "clipPath",
  "marker",
  "title",
  "desc",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "path",
  "text",
  "tspan",
]);

const CANONICAL_TAG_MAP = new Map<string, string>(
  Array.from(ALLOWED_TAGS, (tag) => [tag.toLowerCase(), tag]),
);

const ALLOWED_ATTRS = new Set([
  "viewBox",
  "width",
  "height",
  "x",
  "y",
  "x1",
  "y1",
  "x2",
  "y2",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "d",
  "points",
  "fill",
  "fill-opacity",
  "fill-rule",
  "stroke",
  "stroke-width",
  "stroke-opacity",
  "stroke-dasharray",
  "stroke-dashoffset",
  "stroke-linecap",
  "stroke-linejoin",
  "opacity",
  "transform",
  "font-size",
  "font-weight",
  "font-family",
  "text-anchor",
  "dominant-baseline",
  "dx",
  "dy",
  "offset",
  "stop-color",
  "stop-opacity",
  "gradientUnits",
  "gradientTransform",
  "id",
  "clip-path",
  "marker-start",
  "marker-mid",
  "marker-end",
  "markerWidth",
  "markerHeight",
  "refX",
  "refY",
  "orient",
  "preserveAspectRatio",
  "role",
  "aria-label",
  "aria-hidden",
]);

const CANONICAL_ATTR_MAP = new Map<string, string>(
  Array.from(ALLOWED_ATTRS, (attr) => [attr.toLowerCase(), attr]),
);

const URL_BEARING_ATTRS = new Set([
  "fill",
  "stroke",
  "clip-path",
  "marker-start",
  "marker-mid",
  "marker-end",
]);

const REACT_ATTR_MAP: Record<string, string> = {
  "fill-opacity": "fillOpacity",
  "fill-rule": "fillRule",
  "stroke-width": "strokeWidth",
  "stroke-opacity": "strokeOpacity",
  "stroke-dasharray": "strokeDasharray",
  "stroke-dashoffset": "strokeDashoffset",
  "stroke-linecap": "strokeLinecap",
  "stroke-linejoin": "strokeLinejoin",
  "font-size": "fontSize",
  "font-weight": "fontWeight",
  "font-family": "fontFamily",
  "text-anchor": "textAnchor",
  "dominant-baseline": "dominantBaseline",
  "stop-color": "stopColor",
  "stop-opacity": "stopOpacity",
  "clip-path": "clipPath",
  "marker-start": "markerStart",
  "marker-mid": "markerMid",
  "marker-end": "markerEnd",
};

const UNSAFE_URL_SCHEME_PATTERN = /(?:javascript|vbscript|data)\s*:/i;
const EXTERNAL_URL_FUNC_PATTERN = /url\s*\(\s*['"]?([^)'"\s]+)['"]?\s*\)/gi;

const VOID_OR_DROP_SUBTREE_TAGS = new Set([
  "script",
  "foreignobject",
  "iframe",
  "object",
  "embed",
  "style",
  "image",
  "use",
  "a",
  "animate",
  "animatemotion",
  "animatetransform",
  "set",
]);

function decodeXmlEntities(raw: string): string {
  return raw
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&apos;", "'")
    .replaceAll(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
    })
    .replaceAll(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const n = Number.parseInt(hex, 16);
      return Number.isFinite(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
    })
    .replaceAll("&amp;", "&");
}

function escapeXml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function isSafeAttrValue(canonicalName: string, rawValue: string): boolean {
  const value = rawValue.trim();
  if (UNSAFE_URL_SCHEME_PATTERN.test(value)) return false;

  if (value.toLowerCase().includes("url(")) {
    if (!URL_BEARING_ATTRS.has(canonicalName)) return false;
    const matches = Array.from(value.matchAll(EXTERNAL_URL_FUNC_PATTERN));
    if (matches.length === 0) return false;
    for (const match of matches) {
      const target = match[1] ?? "";
      if (!/^#[A-Za-z0-9_-]+$/.test(target)) return false;
    }
  } else if (/https?:\/\//i.test(value) && canonicalName !== "aria-label") {
    return false;
  }

  return true;
}

function parseAttributes(attrText: string): Record<string, string> {
  const result: Record<string, string> = {};
  const attrPattern = /([A-Za-z_:][A-Za-z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  for (const match of attrText.matchAll(attrPattern)) {
    const rawName = (match[1] ?? "").toLowerCase();
    if (rawName.startsWith("on")) continue;
    const canonicalName = CANONICAL_ATTR_MAP.get(rawName);
    if (!canonicalName) continue;
    const decoded = decodeXmlEntities(match[2] ?? match[3] ?? match[4] ?? "");
    if (!isSafeAttrValue(canonicalName, decoded)) continue;
    result[canonicalName] = decoded;
  }
  return result;
}

interface ParseFrame {
  readonly rawTagLower: string;
  readonly node: SafeSvgElementNode | null;
  readonly children: SafeSvgNode[];
  readonly dropSubtree: boolean;
}

export function parseAndSanitizeSvg(raw: string): SafeSvgElementNode | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_SVG_BYTES) return null;

  // Strip XML declarations and comments safely before tokenizing tags.
  const cleaned = trimmed
    .replaceAll(/<\?[\s\S]*?\?>/g, "")
    .replaceAll(/<!DOCTYPE[\s\S]*?>/gi, "")
    .replaceAll(/<!--[\s\S]*?-->/g, "");

  const tokenPattern =
    /<\/([A-Za-z_:][A-Za-z0-9_.:-]*)\s*>|<([A-Za-z_:][A-Za-z0-9_.:-]*)([\s\S]*?)(\/?)>/g;

  let cursor = 0;
  let nodeCount = 0;
  let root: SafeSvgElementNode | null = null;
  const stack: ParseFrame[] = [];

  const appendText = (text: string) => {
    if (text.length === 0) return;
    const parent = stack[stack.length - 1];
    if (!parent || parent.dropSubtree || !parent.node) return;
    if (
      parent.node.tag !== "text" &&
      parent.node.tag !== "tspan" &&
      parent.node.tag !== "title" &&
      parent.node.tag !== "desc"
    ) {
      return;
    }
    const decoded = decodeXmlEntities(text);
    if (decoded.length === 0) return;
    parent.children.push({ kind: "text", value: decoded });
  };

  for (const match of cleaned.matchAll(tokenPattern)) {
    const start = match.index ?? 0;
    if (start > cursor) {
      appendText(cleaned.slice(cursor, start));
    }
    cursor = start + match[0].length;

    const closingTag = match[1];
    if (closingTag) {
      const lower = closingTag.toLowerCase();
      let idx = stack.length - 1;
      while (idx >= 0 && stack[idx]?.rawTagLower !== lower) idx -= 1;
      if (idx < 0) continue;
      while (stack.length > idx) {
        const popped = stack.pop();
        if (!popped) break;
        if (popped.node && !popped.dropSubtree) {
          const finalized: SafeSvgElementNode = {
            kind: "element",
            tag: popped.node.tag,
            attrs: popped.node.attrs,
            children: popped.children,
          };
          const parent = stack[stack.length - 1];
          if (parent && !parent.dropSubtree && parent.node) {
            parent.children.push(finalized);
          } else if (finalized.tag === "svg" && root === null) {
            root = finalized;
          }
        }
      }
      continue;
    }

    const openTag = match[2];
    if (!openTag) continue;
    const rawTagLower = openTag.toLowerCase();
    const attrText = match[3] ?? "";
    const selfClosing = match[4] === "/";
    const parent = stack[stack.length - 1];
    const dropSubtree =
      Boolean(parent?.dropSubtree) ||
      VOID_OR_DROP_SUBTREE_TAGS.has(rawTagLower) ||
      !CANONICAL_TAG_MAP.has(rawTagLower);

    if (dropSubtree) {
      if (!selfClosing) {
        stack.push({ rawTagLower, node: null, children: [], dropSubtree: true });
      }
      continue;
    }

    nodeCount += 1;
    if (nodeCount > MAX_SVG_NODES || stack.length >= MAX_SVG_DEPTH) {
      return null;
    }

    const canonicalTag = CANONICAL_TAG_MAP.get(rawTagLower);
    if (!canonicalTag) continue;
    const attrs = parseAttributes(attrText);
    const element: SafeSvgElementNode = {
      kind: "element",
      tag: canonicalTag,
      attrs,
      children: [],
    };

    if (selfClosing) {
      if (parent && !parent.dropSubtree && parent.node) {
        parent.children.push(element);
      } else if (element.tag === "svg" && root === null) {
        root = element;
      }
    } else {
      stack.push({ rawTagLower, node: element, children: [], dropSubtree: false });
    }
  }

  // Reject unclosed roots / malformed XML.
  if (root === null || root.tag !== "svg") return null;

  // Ensure a valid viewBox exists (derive from numeric width/height if missing).
  const attrs: Record<string, string> = { ...root.attrs };
  if (!attrs.viewBox) {
    const w = Number.parseFloat(attrs.width ?? "");
    const h = Number.parseFloat(attrs.height ?? "");
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
      return null;
    }
    attrs.viewBox = `0 0 ${w} ${h}`;
  }

  return {
    kind: "element",
    tag: "svg",
    attrs,
    children: root.children,
  };
}

export function mapSvgAttrToReactProp(name: string): string {
  return REACT_ATTR_MAP[name] ?? name;
}

export function serializeSafeSvg(node: SafeSvgNode): string {
  if (node.kind === "text") {
    return escapeXml(node.value);
  }
  const attrsObj =
    node.tag === "svg" ? { xmlns: "http://www.w3.org/2000/svg", ...node.attrs } : node.attrs;
  const attrs = Object.entries(attrsObj)
    .map(([key, val]) => ` ${key}="${escapeXml(val)}"`)
    .join("");
  if (node.children.length === 0) {
    return `<${node.tag}${attrs}/>`;
  }
  const inner = node.children.map((child) => serializeSafeSvg(child)).join("");
  return `<${node.tag}${attrs}>${inner}</${node.tag}>`;
}
