/** The first line of a question's card: its name, and at the end what else a reader may do with it there, such as Snooze. */
import type { ReactNode } from 'react';

export function CardTop({ act, children }: { readonly act?: ReactNode; readonly children: ReactNode }) {
  return act ? (
    <div className="iq-top">
      <div>{children}</div>
      {act}
    </div>
  ) : (
    children
  );
}
