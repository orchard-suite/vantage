/**
 * Customer mail in the Desk's queue (VAN-3224): the one it came to brings
 * it to the desk in one press, where it is a ticket with its words, or says
 * it needs no answer. Under the list they choose whether theirs becomes a
 * ticket by itself.
 */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { DeskRow } from '../../../hub/src/service-desk/rows.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { MenuButton } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { useActs } from '../lib/acts.tsx';
import { get, send } from '../lib/api.ts';
import { navigate } from '../lib/router.ts';

const KEY = ['desk-mail'];
const AGAIN_MS = 120_000;
const DONE = 'done';
const MYSELF = 'myself';

export interface DeskMail {
  readonly mail: readonly DeskRow[];
  /** The desk whose tickets the reader's own customer mail becomes by itself. */
  readonly own: string | null;
}

export const useDeskMail = (on: boolean) => useQuery({ queryKey: KEY, queryFn: ({ signal }) => get<DeskMail>('/api/v1/service-desk/mail', signal), enabled: on, refetchInterval: AGAIN_MS, retry: false });

/** A mail the reader may act on: one of their own, or one that is the whole desk's. */
export const canBring = (r: DeskRow): boolean => r.kind === 'mail' && (r.mine === true || r.owner === undefined);

const idOf = (r: DeskRow): string => r.id.slice('mail:'.length);

/** Makes a mail a ticket and opens it. */
export async function bringToDesk(r: DeskRow, desk?: string): Promise<void> {
  const got = await send<{ href: string }>('POST', '/api/v1/service-desk/mail/bring', { mail: idOf(r), ...(desk ? { desk } : {}) });
  navigate(got.href);
}

export function MailActs({ r, desks, primary }: { readonly r: DeskRow; readonly desks: ViewOf<'service-desk'>['desks']; readonly primary?: boolean }) {
  const client = useQueryClient();
  const { say } = useActs();
  const [busy, setBusy] = useState(false);
  if (!canBring(r)) return null;
  const act = async (what: () => Promise<void>): Promise<void> => {
    setBusy(true);
    try {
      await what();
    } catch (err) {
      say(err instanceof Error ? err.message : 'That did not work. Try again.');
    } finally {
      await client.invalidateQueries({ queryKey: KEY });
      setBusy(false);
    }
  };
  const done = (): Promise<void> => send('POST', '/api/v1/service-desk/mail/done', { mail: idOf(r) }).then(() => say('It left the list.'));
  return (
    <span className="qd-acts">
      <button type="button" className={`btn sm${primary ? ' primary' : ''}`} disabled={busy} aria-label={`Bring to desk: ${r.title}`} onClick={() => void act(() => bringToDesk(r))}>
        Bring to desk
      </button>
      <MenuButton
        label="More"
        ariaLabel={`More for ${r.title}`}
        align="right"
        className="btn sm"
        current={<Icon name="more" size={15} />}
        items={[...(desks.length > 1 ? desks.map((d) => ({ label: `Bring to ${d.name}`, value: `to:${d.slug}` })) : []), { label: 'No answer needed', value: DONE }]}
        onPick={(v) => void act(v === DONE ? done : () => bringToDesk(r, v.slice('to:'.length)))}
      />
    </span>
  );
}

/** Whether the reader's own customer mail becomes a ticket by itself, and on which desk. */
export function OwnMail({ own, desks }: { readonly own: string | null; readonly desks: ViewOf<'service-desk'>['desks'] }) {
  const client = useQueryClient();
  const { say } = useActs();
  const to = (name: string): string => (desks.length > 1 ? `It becomes a ${name} ticket by itself` : 'It becomes a ticket by itself');
  const pick = async (v: string): Promise<void> => {
    const desk = v === MYSELF ? null : v;
    try {
      const got = await send<{ own: string | null }>('PUT', '/api/v1/service-desk/mail/own', { desk });
      client.setQueryData<DeskMail>(KEY, (had) => (had ? { ...had, own: got.own } : had));
      say(desk ? 'From now on it becomes a ticket by itself.' : 'You bring each one yourself.');
    } catch (err) {
      say(err instanceof Error ? err.message : 'That did not work. Try again.');
    }
  };
  return (
    <div className="qd-own">
      <span>Customer mail in your own mailbox:</span>
      <MenuButton label="I bring it myself" ariaLabel="What happens to customer mail in your own mailbox" align="left" items={[{ label: 'I bring it myself', value: MYSELF, checked: own === null }, ...desks.map((d) => ({ label: to(d.name), value: d.slug, checked: own === d.slug }))]} onPick={(v) => void pick(v)} />
    </div>
  );
}
