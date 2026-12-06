// upstream: t3code kit.controls@9133a6ed9d5a6e6481f7f9ede2f1505c2a3272b6
/** A small label on a row or a control: a count, a state, a kind. */
import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from './cn.ts';

const badgeVariants = cva(
  'relative inline-flex shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-xs border border-transparent font-sans font-medium no-underline disabled:pointer-events-none disabled:opacity-40 [&_svg:not([class*="size-"])]:size-3 [&_svg]:pointer-events-none [&_svg]:shrink-0 [button&,a&]:cursor-pointer [button&,a&]:pointer-coarse:after:absolute [button&,a&]:pointer-coarse:after:size-full [button&,a&]:pointer-coarse:after:min-h-11 [button&,a&]:pointer-coarse:after:min-w-11',
  {
    defaultVariants: { size: 'default', variant: 'default' },
    variants: {
      size: {
        control: 'h-7 min-w-7 rounded-m px-2 text-s sm:h-6 sm:min-w-6',
        default: 'h-5.5 min-w-5.5 px-1 text-s sm:h-4.5 sm:min-w-4.5',
        lg: 'h-6.5 min-w-6.5 px-1.5 text-m sm:h-5.5 sm:min-w-5.5',
        sm: 'h-5 min-w-5 px-1 text-xs leading-none sm:h-4 sm:min-w-4',
      },
      variant: {
        default: 'bg-accent text-on-accent [button&,a&]:hover:bg-accent-hover',
        destructive: 'border-bad-line bg-bad-bg text-bad-ink',
        error: 'bg-bad-bg text-bad-ink',
        info: 'bg-accent-soft text-accent-ink',
        outline: 'border-line2 bg-raise text-ink [button&,a&]:hover:bg-hover',
        secondary: 'border-line bg-sunken text-ink2 [button&,a&]:hover:bg-hover',
        success: 'bg-ok-bg text-ok-ink',
        warning: 'bg-warn-bg text-warn-ink',
      },
    },
  },
);

interface BadgeProps extends useRender.ComponentProps<'span'> {
  variant?: VariantProps<typeof badgeVariants>['variant'];
  size?: VariantProps<typeof badgeVariants>['size'];
}

function Badge({ className, variant, size, render, ...props }: BadgeProps) {
  const defaultProps = { className: cn(badgeVariants({ className, size, variant })), 'data-slot': 'badge' };
  return useRender({ defaultTagName: 'span', props: mergeProps<'span'>(defaultProps, props), render });
}

export { Badge, badgeVariants };
