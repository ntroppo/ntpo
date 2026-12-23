import { Children, isValidElement, type ComponentProps, type ReactNode } from "react";
export function MarkdownDetails({
  children,
  open = false,
  dir,
}: Pick<ComponentProps<"details">, "children" | "open" | "dir">) {
  const childNodes = Children.toArray(children);
  const summaryIndex = childNodes.findIndex(
    (child) => isValidElement(child) && child.type === "summary",
  );
  const summaryNode = summaryIndex >= 0 ? childNodes[summaryIndex] : null;
  const summary =
    isValidElement<{ children?: ReactNode }>(summaryNode) && summaryNode.props.children
      ? summaryNode.props.children
      : "Details";
  const content = childNodes.filter((_, index) => index !== summaryIndex);

  return (
    <div className="my-2 border-y border-border/60" dir={dir}>
      <div data-markdown-details="" data-markdown-details-open={open ? "true" : "false"}>
        <div
          className="py-2 text-start text-sm font-medium text-foreground"
          data-markdown-details-summary=""
        >
          {summary}
        </div>
        <div>
          <div
            className="pb-3 text-foreground/[calc(90%+var(--appearance-contrast-boost)/10)]"
            data-markdown-details-content=""
          >
            {content}
          </div>
        </div>
      </div>
    </div>
  );
}
