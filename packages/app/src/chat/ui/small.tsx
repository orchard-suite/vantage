// upstream: t3code kit.controls@7c6d78336c9655ac43953bbe0d82c0fa165269a2
/**
 * The chat's smallest parts: a key hint, a rule, a fold, a placeholder
 * while something loads, and the words a list shows when it is empty.
 */
import { Collapsible as CollapsiblePrimitive } from '@base-ui/react/collapsible';
import { Separator as SeparatorPrimitive } from '@base-ui/react/separator';
import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from './cn.ts';
import { SHINE } from './layers.ts';

/** A key hint. The hub's own stylesheet draws every `kbd` as a key, so this only lays it out. */
function Kbd({ className, ...props }: ComponentProps<'kbd'>) {
  return <kbd className={cn('pointer-events-none select-none', className)} data-slot="kbd" {...props} />;
}

function KbdGroup({ className, ...props }: ComponentProps<'span'>) {
  return <span className={cn('inline-flex items-center gap-1', className)} data-slot="kbd-group" {...props} />;
}

function Separator({ className, orientation = 'horizontal', ...props }: SeparatorPrimitive.Props) {
  return <SeparatorPrimitive className={cn('shrink-0 bg-line data-[orientation=horizontal]:h-px data-[orientation=horizontal]:w-full data-[orientation=vertical]:w-px data-[orientation=vertical]:self-stretch', className)} data-slot="separator" orientation={orientation} {...props} />;
}

function Collapsible(props: CollapsiblePrimitive.Root.Props) {
  return <CollapsiblePrimitive.Root data-slot="collapsible" {...props} />;
}

function CollapsibleTrigger({ className, ...props }: CollapsiblePrimitive.Trigger.Props) {
  return <CollapsiblePrimitive.Trigger className={cn('cursor-pointer', className)} data-slot="collapsible-trigger" {...props} />;
}

function CollapsiblePanel({ className, animate = true, ...props }: CollapsiblePrimitive.Panel.Props & { animate?: boolean }) {
  return (
    <CollapsiblePrimitive.Panel
      className={cn('overflow-hidden', animate && 'h-(--collapsible-panel-height) transition-[height] duration-(--d-2) ease-out data-starting-style:h-0 data-ending-style:h-0', className)}
      data-slot="collapsible-panel"
      {...props}
    />
  );
}

const skeletonVariants = cva(`bg-hover bg-linear-to-r from-hover via-sunken to-hover bg-size-[200%_100%] ${SHINE}`, {
  variants: { shape: { block: 'rounded-xs', card: 'rounded-m', pill: 'rounded-pill' } },
  defaultVariants: { shape: 'block' },
});

function Skeleton({ className, shape, ...props }: ComponentProps<'div'> & VariantProps<typeof skeletonVariants>) {
  return <div className={cn(skeletonVariants({ shape }), className)} data-slot="skeleton" {...props} />;
}

const emptySize = {
  compact: 'min-h-64 gap-4 p-6 md:p-10 **:data-[slot=empty-media]:mb-0 **:data-[slot=empty-title]:text-l **:data-[slot=empty-description]:text-s',
  default: 'gap-6 p-6 md:p-12',
  hero: 'gap-6 p-6 md:p-12 **:data-[slot=empty-title]:text-2xl sm:**:data-[slot=empty-title]:text-3xl',
} as const;

function Empty({ className, size = 'default', ...props }: ComponentProps<'div'> & { size?: keyof typeof emptySize }) {
  return <div className={cn('flex min-w-0 flex-1 flex-col items-center justify-center text-balance text-center', emptySize[size], className)} data-slot="empty" {...props} />;
}

function EmptyHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('flex max-w-sm flex-col items-center text-center', className)} data-slot="empty-header" {...props} />;
}

function EmptyMedia({ className, variant = 'default', ...props }: ComponentProps<'div'> & { variant?: 'default' | 'icon' }) {
  return (
    <div
      className={cn('mb-6 flex shrink-0 items-center justify-center [&_svg]:pointer-events-none [&_svg]:shrink-0', variant === 'icon' && 'size-9 rounded-s border border-line bg-raise text-ink shadow-1 [&_svg:not([class*="size-"])]:size-4.5', className)}
      data-slot="empty-media"
      data-variant={variant}
      {...props}
    />
  );
}

function EmptyTitle({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('font-semibold text-xl text-ink', className)} data-slot="empty-title" {...props} />;
}

function EmptyDescription({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('mt-1 text-m text-muted [&>a]:underline [&>a]:underline-offset-4 [&>a:hover]:text-accent-ink', className)} data-slot="empty-description" {...props} />;
}

function EmptyContent({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('flex w-full min-w-0 max-w-sm flex-col items-center gap-4 text-balance text-m', className)} data-slot="empty-content" {...props} />;
}

export { Collapsible, CollapsiblePanel, CollapsiblePanel as CollapsibleContent, CollapsibleTrigger, Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle, Kbd, KbdGroup, Separator, Skeleton };
