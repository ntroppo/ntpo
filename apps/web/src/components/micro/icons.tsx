/* Stroke icons used by the micro-interactions (currentColor). */
import type { ReactNode } from "react";

function Svg({
  className,
  children,
  fill,
}: {
  className?: string | undefined;
  children: ReactNode;
  fill?: boolean | undefined;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill={fill ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {children}
    </svg>
  );
}
export const HeartIcon = ({ className, filled }: { className?: string; filled?: boolean }) => (
  <Svg className={className} fill={filled}>
    <path d="M12 20s-7.5-4.4-7.5-10A4.3 4.3 0 0 1 12 7.6 4.3 4.3 0 0 1 19.5 10c0 5.6-7.5 10-7.5 10Z" />
  </Svg>
);
export const BookmarkIcon = ({ className, filled }: { className?: string; filled?: boolean }) => (
  <Svg className={className} fill={filled}>
    <path d="M6.5 3.5h11v17L12 16.5l-5.5 4Z" />
  </Svg>
);
export const BellIcon = ({ className }: { className?: string }) => (
  <Svg className={className}>
    <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15Z" />
    <path d="M10 20.5a2 2 0 0 0 4 0" />
  </Svg>
);
export const ChatIcon = ({ className }: { className?: string }) => (
  <Svg className={className}>
    <path d="M4.5 6.5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H10l-4 3.5v-3.5h0a1.5 1.5 0 0 1-1.5-1.5Z" />
  </Svg>
);
export const CheckIcon = ({ className }: { className?: string }) => (
  <Svg className={className}>
    <path d="M5 12.5l4.2 4.2L19 7" />
  </Svg>
);
export const StarIcon = ({ className, filled }: { className?: string; filled?: boolean }) => (
  <Svg className={className} fill={filled}>
    <path d="m12 3.6 2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8Z" />
  </Svg>
);
export const MinusIcon = ({ className }: { className?: string }) => (
  <Svg className={className}>
    <path d="M5 12h14" />
  </Svg>
);
export const PlusIcon = ({ className }: { className?: string }) => (
  <Svg className={className}>
    <path d="M12 5v14M5 12h14" />
  </Svg>
);
