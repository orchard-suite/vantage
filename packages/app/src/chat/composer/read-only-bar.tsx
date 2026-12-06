// upstream: t3code composer.read-only@e970d685347be2ea6cf8ab5715f292b8d9cbd909
/**
 * What stands where the message box would be for a conversation that takes
 * no messages: on a hub with no model, nothing can be sent. `children` say
 * what the conversation is and how it stands; `actions` sit at the trailing
 * edge.
 */
import type { ComponentProps, ReactNode } from 'react';

export function ReadOnlyComposerBar(props: { readonly children: ReactNode; readonly actions?: ReactNode }) {
  // Sized by the box, not the viewport: in a narrow column the status drops to its own line.
  return (
    <div data-chat-read-only-bar="true" className="@container flex min-h-12 items-center gap-3 rounded-xl border border-line2 bg-raise py-2 ps-5 pe-2 text-m shadow-1">
      <div className="flex min-w-0 flex-1 items-center gap-3 @max-[560px]:flex-col @max-[560px]:items-start @max-[560px]:gap-0.5">{props.children}</div>
      {props.actions}
    </div>
  );
}

/** The bar's first line: an icon and what the conversation is. */
export function ReadOnlyComposerLead(props: { readonly children: ReactNode }) {
  return <span className="flex min-w-0 max-w-full items-center gap-2 text-ink [&_svg]:size-3.5 [&_svg]:text-muted">{props.children}</span>;
}

/** The bar's second line, which drops under the lead in a narrow box. */
export function ReadOnlyComposerStatus(props: Omit<ComponentProps<'span'>, 'className'>) {
  return <span className="min-w-0 max-w-full truncate text-muted tabular-nums @max-[560px]:text-s" {...props} />;
}
