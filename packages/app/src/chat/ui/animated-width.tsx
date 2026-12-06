// upstream: t3code kit.motion@9133a6ed9d5a6e6481f7f9ede2f1505c2a3272b6
/** Eases its width to fit its content when the content changes, at the app's own motion speed. */
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

import { observeResize } from "../lib/observe-resize.ts";
import { cn } from "./cn.ts";

export function AnimatedWidth({
  children,
  className,
}: {
  readonly children: ReactNode;
  readonly className?: string;
}) {
  const contentRef = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState<number | null>(null);

  useLayoutEffect(() => {
    const element = contentRef.current;
    if (!element) return;
    return observeResize(element, (entries) => {
      const nextWidth = Math.ceil(entries.at(-1)?.contentRect.width ?? 0);
      if (nextWidth > 0) setWidth(nextWidth);
    });
  }, []);

  return (
    <span
      data-slot="animated-width"
      className={cn(
        "inline-block overflow-hidden transition-[width] duration-(--d-1) ease-out",
        className,
      )}
      style={width === null ? undefined : { width }}
    >
      <span ref={contentRef} className="block w-max whitespace-nowrap">
        {children}
      </span>
    </span>
  );
}
