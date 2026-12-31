// upstream: t3code kit.controls@7c6d78336c9655ac43953bbe0d82c0fa165269a2
/**
 * A dialog that walks through steps: a header, a row of numbered steps that
 * says where a person is, a panel whose height eases from one step to the
 * next, and a footer with the way back and the way on.
 */
import type { ComponentProps, ReactNode } from 'react';
import { AnimatedHeight } from './animated-height.tsx';
import { cn } from './cn.ts';
import { DialogDescription, DialogFooter, DialogHeader, DialogPopup, DialogTitle } from './dialog.tsx';
import { CheckIcon } from './icons.tsx';
import { ScrollArea } from './scroll-area.tsx';

export function WizardPopup({ children, size = 'default', ...props }: Omit<ComponentProps<typeof DialogPopup>, 'className' | 'style'> & { readonly size?: 'default' | 'wide' }) {
  return (
    <DialogPopup {...props} className={size === 'wide' ? 'max-w-3xl' : 'max-w-xl'}>
      <div className="flex min-h-0 flex-col overflow-x-clip">{children}</div>
    </DialogPopup>
  );
}

export function WizardHeader({ title, description, identity, children }: { readonly title: ReactNode; readonly description?: ReactNode; readonly identity?: ReactNode; readonly children?: ReactNode }) {
  return (
    <DialogHeader>
      <DialogTitle className={identity ? 'sr-only' : undefined}>{title}</DialogTitle>
      {identity}
      {description ? <DialogDescription>{description}</DialogDescription> : null}
      {children}
    </DialogHeader>
  );
}

export function WizardFooter({ children, leading }: { readonly children: ReactNode; readonly leading?: ReactNode }) {
  return (
    <DialogFooter variant="bare" className={leading ? 'roomy:justify-between' : undefined}>
      {leading}
      {leading ? <div className="flex flex-col-reverse gap-2 roomy:flex-row">{children}</div> : children}
    </DialogFooter>
  );
}

export function WizardSteps({
  steps,
  currentStep,
  summaries,
  showSummaries = false,
  onStepChange,
  isStepDisabled,
}: {
  readonly steps: readonly string[];
  readonly currentStep: number;
  readonly summaries?: readonly (string | null)[];
  readonly showSummaries?: boolean;
  readonly isStepDisabled?: (step: number) => boolean;
  readonly onStepChange?: (step: number) => void;
}) {
  const Step = onStepChange ? 'button' : 'div';
  return (
    <ol className="m-0 grid list-none auto-cols-fr grid-flow-col gap-1 rounded-l border border-line bg-sunken p-1" role="list" aria-label="Setup progress">
      {steps.map((step, index) => {
        const summary = index < currentStep ? summaries?.[index] : null;
        return (
          <li key={step} className="min-w-0">
            <Step
              {...(onStepChange ? { type: 'button' as const, disabled: isStepDisabled?.(index) ?? false, onClick: () => onStepChange(index) } : {})}
              className={cn(
                'flex w-full min-w-0 items-center gap-2 rounded-m border border-transparent bg-transparent px-2.5 py-2 text-left font-sans text-ink outline-none narrow:justify-center narrow:px-2',
                onStepChange && 'cursor-pointer hover:bg-hover disabled:cursor-default disabled:hover:bg-transparent',
                index === currentStep && 'border-line bg-raise shadow-1 hover:bg-raise',
              )}
              aria-current={index === currentStep ? 'step' : undefined}
              aria-label={summary ? `${step}, step ${index + 1}, ${summary}` : `${step}, step ${index + 1}`}
            >
              <span
                className={cn(
                  'grid size-5 shrink-0 place-items-center rounded-pill border font-medium text-s',
                  index < currentStep ? 'border-accent bg-accent text-on-accent' : index === currentStep ? 'border-accent-soft bg-accent-soft text-accent-ink' : 'border-line bg-raise text-muted',
                )}
                aria-hidden
              >
                {index < currentStep ? <CheckIcon className="size-3.5 shrink-0" /> : index + 1}
              </span>
              <span className={cn('min-w-0 truncate font-medium text-m narrow:hidden', index === currentStep ? 'text-ink' : 'text-muted')}>
                {step}
                {showSummaries && summary ? `: ${summary}` : null}
              </span>
            </Step>
          </li>
        );
      })}
    </ol>
  );
}

export function WizardPanel({ children, holdHeight = false, className }: { readonly children: ReactNode; readonly holdHeight?: boolean; readonly className?: string }) {
  return (
    <div data-slot="dialog-panel" className="flex min-h-0 min-w-0 flex-col border-line border-y bg-panel">
      <ScrollArea>
        <div className={cn('px-6 py-5', className)}>
          <AnimatedHeight holdHeight={holdHeight}>{children}</AnimatedHeight>
        </div>
      </ScrollArea>
    </div>
  );
}
