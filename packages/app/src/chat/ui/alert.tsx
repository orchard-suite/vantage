// upstream: t3code kit.controls@9133a6ed9d5a6e6481f7f9ede2f1505c2a3272b6
/**
 * A notice in the flow of the page: an icon, a title and words, and an
 * action at its end. Children sort themselves by slot, so a caller writes
 * them in any order.
 */
import { cva, type VariantProps } from 'class-variance-authority';
import { Children, isValidElement, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import { cn } from './cn.ts';

const alertVariants = cva('relative rounded-l border px-3.5 py-3 text-m text-ink', {
  defaultVariants: { size: 'default', variant: 'default' },
  variants: {
    size: { default: '', compact: 'px-3 py-2 text-s **:data-[slot=alert-description]:gap-2' },
    variant: {
      default: 'border-line bg-transparent [&_svg]:text-muted',
      error: 'border-bad-line bg-bad-bg text-bad-ink **:data-[slot=alert-description]:text-bad-ink',
      info: 'border-transparent bg-accent-soft text-accent-ink **:data-[slot=alert-description]:text-accent-ink',
      success: 'border-ok-line bg-ok-bg text-ok-ink **:data-[slot=alert-description]:text-ok-ink',
      warning: 'border-warn-line bg-warn-bg text-warn-ink **:data-[slot=alert-description]:text-warn-ink',
    },
  },
});

function slotOf(child: ReactElement): string | undefined {
  const own = (child.props as Record<string, string | undefined>)['data-slot'];
  if (own) return own;
  const type = child.type as { displayName?: string; name?: string };
  switch (type.displayName ?? type.name) {
    case 'AlertAction':
      return 'alert-action';
    case 'AlertTitle':
      return 'alert-title';
    case 'AlertDescription':
      return 'alert-description';
    default:
      return undefined;
  }
}

function Alert({ className, variant, size, controlAlignment = 'center', children, ...props }: ComponentProps<'div'> & VariantProps<typeof alertVariants> & { controlAlignment?: 'center' | 'first-line' }) {
  const icon: ReactNode[] = [];
  const content: ReactNode[] = [];
  const action: ReactNode[] = [];
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) {
      content.push(child);
      return;
    }
    const slot = slotOf(child);
    if (slot === 'alert-action') action.push(child);
    else if (slot === 'alert-title' || slot === 'alert-description') content.push(child);
    else icon.push(child);
  });
  const first = controlAlignment === 'first-line';
  return (
    <div className={cn(alertVariants({ size, variant }), className)} data-slot="alert" data-variant={variant ?? 'default'} role="alert" {...props}>
      <div className={cn('flex flex-wrap gap-2', first ? 'items-start' : 'items-center', first && action.length > 0 && 'min-h-7 pt-1 sm:min-h-6 sm:pt-0.5')}>
        {icon.length > 0 && <div className={cn('flex shrink-0 items-center justify-center', first ? 'h-lh w-4 [&>svg]:size-4' : 'size-4 [&>svg]:size-full')}>{icon}</div>}
        {content.length > 0 && <div className="flex min-w-0 grow basis-40 flex-col gap-0.5">{content}</div>}
        {action.length > 0 && <div className={cn('ml-auto flex shrink-0 items-center', first ? 'h-lh self-start' : 'self-center')}>{action}</div>}
      </div>
    </div>
  );
}

function AlertTitle({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('font-medium', className)} data-slot="alert-title" {...props} />;
}

function AlertDescription({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('flex flex-col gap-2.5 text-muted', className)} data-slot="alert-description" {...props} />;
}

function AlertAction({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('flex gap-1', className)} data-slot="alert-action" {...props} />;
}

AlertTitle.displayName = 'AlertTitle';
AlertDescription.displayName = 'AlertDescription';
AlertAction.displayName = 'AlertAction';

export { Alert, AlertAction, AlertDescription, AlertTitle };
