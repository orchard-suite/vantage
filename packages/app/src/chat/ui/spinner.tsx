// upstream: t3code kit.controls@7c6d78336c9655ac43953bbe0d82c0fa165269a2
/**
 * An open ring that turns while something loads. It turns a set number of
 * times and rests, as every spinner on the hub does: nothing here repaints
 * for as long as the tab is open.
 */
import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentPropsWithoutRef } from 'react';
import { cn } from './cn.ts';
import { SPIN } from './layers.ts';

// No default size: inside a Button the parent's svg rule sizes the glyph.
const spinnerVariants = cva(SPIN, {
  variants: {
    size: { xs: 'size-3', sm: 'size-3.5', md: 'size-4', lg: 'size-5' },
    tone: { current: '', muted: 'text-muted' },
  },
  defaultVariants: { tone: 'current' },
});

function Spinner({ className, size, tone, ...props }: ComponentPropsWithoutRef<'svg'> & VariantProps<typeof spinnerVariants>) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-label="Loading" role="status" className={cn(spinnerVariants({ size, tone }), className)} {...props}>
      <path d="M14 8a6 6 0 1 1-6-6" />
    </svg>
  );
}

export { Spinner };
