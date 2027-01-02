/**
 * The cases behind a number of a desk (VAN-5108), over its page: each with
 * how it went and what may explain it, what did not go well first.
 */
import { useQuery } from '@tanstack/react-query';
import { ask, percent, type CaseLine, type Cases, type What } from '../../../hub/src/service-desk/numbers/shape.ts';
import { Dialog, DialogDescription, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from '../chat/ui/dialog.tsx';
import { get } from '../lib/api.ts';

/** Which number was pressed: of everything the page counts, of one desk, of one customer, or of one person. */
export interface Ask {
  readonly what: What;
  readonly slug: string;
  readonly all?: boolean;
  readonly who?: string;
  readonly customer?: string;
  readonly before: number;
}

/** Lists that hold no right and wrong, the longest first. */
const LONGEST: ReadonlySet<What> = new Set(['time', 'messages', 'age']);

/** How many there are, and the order they stand in. */
function saysOf(c: Cases, what: What): string {
  const bad = c.total - c.good;
  const shown = c.cases.length < c.total ? ` These are the first ${c.cases.length}.` : '';
  const many = (n: number): string => n.toLocaleString('en-US');
  if (LONGEST.has(what)) return `${many(c.total)} ${c.total === 1 ? 'ticket' : 'tickets'}, the ${what === 'messages' ? 'most messages' : 'longest'} first.${shown}`;
  if (what === 'came' || !bad) return `${what === 'came' ? many(c.total) : `All ${many(c.total)} of ${many(c.total)}`}, the newest first.${shown}`;
  return `${many(c.good)} of ${many(c.total)}${c.total >= 20 ? `, ${percent({ good: c.good, of: c.total })}%` : ''}. The other ${bad === 1 ? 'one comes' : `${many(bad)} come`} first.${shown}`;
}

function Case({ c }: { readonly c: CaseLine }) {
  return (
    <li>
      {c.href ? <a href={c.href}>{c.title}</a> : <b>{c.title}</b>}
      <span>{[c.who ? `${c.who}.` : '', c.line].filter(Boolean).join(' ')}</span>
      {c.why.map((w) => (
        <span key={w} className="dn-why">
          {w}
        </span>
      ))}
    </li>
  );
}

export function CasesDialog({ of, onClose }: { readonly of: Ask; readonly onClose: () => void }) {
  const q = ask({ what: of.what, ...(of.all ? { all: '1' } : {}), ...(of.who ? { who: of.who } : {}), ...(of.customer ? { customer: of.customer } : {}), ...(of.before ? { before: String(of.before) } : {}) });
  const r = useQuery({ queryKey: ['desk-cases', of.slug, q], queryFn: ({ signal }) => get<Cases>(`/api/v1/service-desk/numbers/${encodeURIComponent(of.slug)}/cases${q}`, signal), retry: false });
  const c = r.data;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogPopup className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{c?.title ?? (r.isError ? 'These could not be read' : 'Reading them')}</DialogTitle>
          <DialogDescription>{c ? [c.total ? saysOf(c, of.what) : 'There are none.', c.rule ? `The rule: ${c.rule}` : ''].filter(Boolean).join(' ') : r.isError ? 'Close this and press the number again.' : 'This takes a moment.'}</DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <ul className="dn-cases">{c?.cases.map((x) => <Case key={x.id} c={x} />)}</ul>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
