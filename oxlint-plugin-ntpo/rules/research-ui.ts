import { defineRule, type ESTree } from "@oxlint/plugins";

function card(node: ESTree.JSXOpeningElement, classes: string) {
  if (node.name.type !== "JSXIdentifier") return false;
  return (
    node.name.name === "Card" ||
    (/^(div|section|article|aside|li|figure)$/.test(node.name.name) &&
      /(?:^|\s)rounded-/.test(classes) &&
      /(?:^|\s)border(?:\s|$)/.test(classes))
  );
}

export default defineRule({
  meta: {
    type: "suggestion",
    docs: { description: "Keep research prose readable and avoid nested cards." },
  },
  create(context) {
    const cards = new Set<ESTree.JSXElement>();
    return {
      JSXElement(node) {
        const opening = node.openingElement;
        const attr = opening.attributes.find(
          (a) =>
            a.type === "JSXAttribute" &&
            a.name.type === "JSXIdentifier" &&
            a.name.name === "className",
        );
        const classes =
          attr?.type === "JSXAttribute" && attr.value?.type === "Literal"
            ? String(attr.value.value)
            : "";
        if (
          opening.name.type === "JSXIdentifier" &&
          /^(p|h[1-6]|label|blockquote|article|Button)$/.test(opening.name.name) &&
          /(?:^|\s|:)text-xs!?(?:\s|$)/.test(classes)
        ) {
          context.report({
            node: opening,
            message:
              "Use text-reading for prose or text-section for headings. Reserve text-xs for metadata.",
          });
        }
        if (!card(opening, classes)) return;
        if (cards.size)
          context.report({
            node: opening,
            message: "Replace the inner card with space or a divider.",
          });
        cards.add(node);
      },
      "JSXElement:exit"(node) {
        cards.delete(node);
      },
    };
  },
});
