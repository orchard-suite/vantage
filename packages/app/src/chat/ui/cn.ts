// upstream: t3code kit.controls@9133a6ed9d5a6e6481f7f9ede2f1505c2a3272b6
/**
 * Joins class names, and lets a later utility replace an earlier one of the
 * same kind, so a caller's `className` wins over a control's own. It knows
 * this app's names for sizes, radii, and shadows (`app.css`), which a merge
 * would otherwise read as colors and keep both.
 */
import { cx, type CxOptions } from 'class-variance-authority';
import { extendTailwindMerge } from 'tailwind-merge';

const merge = extendTailwindMerge({
  extend: {
    theme: {
      text: ['xs', 's', 'm', 'l', 'xl', '2xl', '3xl'],
      radius: ['2xs', 'xs', 's', 'm', 'ml', 'l', 'xl', '2xl', 'pill'],
      shadow: ['1', '2', '3', 'bevel'],
    },
  },
});

export function cn(...inputs: CxOptions): string {
  return merge(cx(inputs));
}
