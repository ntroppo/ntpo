import { createElement, type ReactNode } from "react";

import {
  mapSvgAttrToReactProp,
  serializeSafeSvg,
  type SafeSvgElementNode,
  type SafeSvgNode,
} from "./markdownSvgModel";

export function downloadSafeSvg(root: SafeSvgElementNode) {
  const markup = serializeSafeSvg(root);
  const blob = new Blob([markup], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "ntpo-diagram.svg";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function renderSafeSvgNode(node: SafeSvgNode, key: string, isRoot = false): ReactNode {
  if (node.kind === "text") {
    return node.value;
  }
  const props: Record<string, unknown> = { key };
  for (const [attr, value] of Object.entries(node.attrs)) {
    props[mapSvgAttrToReactProp(attr)] = value;
  }
  if (isRoot) {
    props.className = "h-auto max-h-96 w-full text-foreground";
  }
  const children = node.children.map((child, childIdx) =>
    renderSafeSvgNode(child, `${key}.${child.kind === "element" ? child.tag : "t"}.${childIdx}`),
  );
  return createElement(node.tag, props, ...children);
}
