// upstream: t3code kit.controls@9133a6ed9d5a6e6481f7f9ede2f1505c2a3272b6
/**
 * The chat's button, in the sizes and kinds T3 Code's has, drawn with the
 * hub's tokens. `render` swaps the element it draws (a link, a menu
 * trigger) and keeps the look.
 */
import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from './cn.ts';

const buttonVariants = cva(
  `relative inline-flex shrink-0 cursor-pointer select-none items-center justify-center gap-2 whitespace-nowrap rounded-m border py-0 font-sans text-m leading-none font-medium no-underline transition-[background-color,border-color,color,scale] duration-(--d-1) ease-out active:not-aria-[haspopup]:scale-97 disabled:pointer-events-none disabled:opacity-40 aria-disabled:cursor-not-allowed aria-disabled:opacity-40 pointer-coarse:after:absolute pointer-coarse:after:size-full pointer-coarse:after:min-h-11 pointer-coarse:after:min-w-11 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*="size-"])]:size-4`,
  {
    defaultVariants: { size: 'default', variant: 'default' },
    variants: {
      size: {
        compact: `h-7 gap-1.5 rounded-s px-2 text-s [&_svg:not([class*="size-"])]:size-3.5`,
        default: 'h-9 px-3 sm:h-8',
        icon: 'size-9 px-0 sm:size-8',
        'icon-lg': 'size-10 px-0 sm:size-9',
        'icon-micro': `size-5 rounded-xs px-0 [&_svg:not([class*="size-"])]:size-3`,
        'icon-tiny': `size-4 px-0 [&_svg:not([class*="size-"])]:size-3`,
        'icon-sm': 'size-8 px-0 sm:size-7',
        'icon-sm-pill': 'size-8 rounded-pill px-0 sm:size-7',
        'icon-xl': `size-11 px-0 sm:size-10 [&_svg:not([class*="size-"])]:size-5`,
        'icon-xs': `size-7 px-0 sm:size-6 [&_svg:not([class*="size-"])]:size-3.5`,
        'icon-xs-pill': `size-6 rounded-pill px-0 sm:size-5 [&_svg:not([class*="size-"])]:size-3.5`,
        lg: 'h-10 px-3.5 sm:h-9',
        micro: `h-5 gap-1.5 rounded-xs px-1.5 text-xs [&_svg:not([class*="size-"])]:size-3`,
        multiline: 'min-h-9 whitespace-normal px-3 py-1.5 leading-snug sm:min-h-8',
        sm: 'h-8 gap-1.5 px-2.5 sm:h-7',
        'sm-touch': 'h-11 gap-1.5 px-2.5 sm:h-7',
        'sm-pill': 'h-8 gap-1.5 rounded-pill px-2.5 sm:h-7',
        'sm-multiline': 'min-h-8 gap-1.5 whitespace-normal px-2.5 py-1 leading-snug sm:min-h-7',
        xl: `h-11 px-4 text-l sm:h-10 [&_svg:not([class*="size-"])]:size-5`,
        xs: `h-7 gap-1.5 px-2 text-s sm:h-6 [&_svg:not([class*="size-"])]:size-3.5`,
        'xs-pill': `h-6 gap-1 rounded-pill px-2 text-s sm:h-5 [&_svg:not([class*="size-"])]:size-3.5`,
      },
      variant: {
        default: 'border-accent bg-accent text-on-accent shadow-bevel hover:border-accent-hover hover:bg-accent-hover active:bg-accent-ink data-pressed:border-accent-hover data-pressed:bg-accent-hover disabled:shadow-none',
        destructive: 'border-bad-line bg-bad-bg text-bad-ink hover:border-bad-ink data-pressed:border-bad-ink',
        'destructive-outline': 'border-line2 bg-raise text-bad-ink hover:border-bad-line hover:bg-bad-bg data-pressed:border-bad-line data-pressed:bg-bad-bg',
        ghost: 'border-transparent bg-transparent text-ink hover:bg-hover active:bg-press data-pressed:bg-hover [&_svg:not([class*="text-"])]:text-muted',
        'ghost-muted': 'border-transparent bg-transparent text-muted hover:bg-hover hover:text-ink data-pressed:bg-hover data-pressed:text-ink',
        'ghost-destructive': 'border-transparent bg-transparent text-muted hover:bg-hover hover:text-bad-ink data-pressed:bg-hover data-pressed:text-bad-ink',
        'ghost-warning': 'border-transparent bg-transparent text-warn-ink hover:bg-warn-bg data-pressed:bg-warn-bg',
        glass: 'rounded-pill border-line bg-raise text-ink shadow-1 hover:border-line2 data-pressed:border-line2 [&_svg:not([class*="text-"])]:text-muted',
        link: 'border-transparent bg-transparent text-ink underline-offset-4 hover:underline data-pressed:underline',
        outline: 'border-line2 bg-raise text-ink hover:bg-hover active:bg-press data-pressed:bg-hover [&_svg:not([class*="text-"])]:text-muted',
        secondary: 'border-transparent bg-accent-soft text-accent-ink hover:bg-hover hover:text-ink active:bg-press data-pressed:bg-hover',
        'warning-outline': 'border-warn-line bg-warn-bg text-warn-ink hover:border-warn-ink data-pressed:border-warn-ink',
      },
    },
  },
);

type ButtonVariant = NonNullable<VariantProps<typeof buttonVariants>['variant']>;
type ButtonSize = NonNullable<VariantProps<typeof buttonVariants>['size']>;

interface ButtonProps extends useRender.ComponentProps<'button'> {
  variant?: ButtonVariant | undefined;
  size?: ButtonSize | undefined;
}

function Button({ className, variant, size, render, ...props }: ButtonProps) {
  const defaultProps = {
    className: cn(buttonVariants({ className, size, variant })),
    'data-slot': 'button',
    type: render ? undefined : ('button' as const),
  };
  return useRender({ defaultTagName: 'button', props: mergeProps<'button'>(defaultProps, props), render });
}

const inlineButtonVariants = cva(
  'inline-flex shrink-0 cursor-pointer items-center gap-0.5 border-0 bg-transparent p-0 font-sans font-medium underline-offset-2 [text-align:var(--inline-button-text-align,center)] [white-space:var(--inline-button-white-space,nowrap)] hover:underline disabled:pointer-events-none disabled:opacity-40',
  {
    defaultVariants: { tone: 'default' },
    variants: {
      touchTarget: { padded: 'pointer-coarse:min-h-11 pointer-coarse:px-1.5' },
      tone: {
        default: 'text-ink',
        muted: 'text-muted hover:text-ink',
        destructive: 'text-bad-ink',
        picker: 'gap-1 text-ink decoration-from-font underline-offset-4 data-popup-open:underline',
      },
    },
  },
);

/** A button that reads as text in a line: a link's look on a button's behaviour. */
function InlineButton({ className, tone, touchTarget, render, ...props }: useRender.ComponentProps<'button'> & VariantProps<typeof inlineButtonVariants>) {
  const defaultProps = {
    className: cn(inlineButtonVariants({ tone, touchTarget }), className),
    'data-slot': 'inline-button',
    type: render ? undefined : ('button' as const),
  };
  return useRender({ defaultTagName: 'button', props: mergeProps<'button'>(defaultProps, props), render });
}

export { Button, InlineButton, buttonVariants, type ButtonProps, type ButtonSize, type ButtonVariant };
