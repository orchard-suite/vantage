/**
 * Mail from people outside whom no list of the space knows (VAN-3163): a
 * short list for its team, under the desk's queue and under a space's
 * requests. Someone says who the sender is, by a thing on the list, and the
 * mail becomes a request; or they drop it. Nothing waiting, nothing shown.
 */
import { useDeferredValue, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { dayOf, rowTime } from '../../../hub/src/day.ts';
import type { ListThing } from '../../../hub/src/catalog/lane-list.ts';
import type { HeldRow, Tied } from '../../../hub/src/events/held-mail.ts';
import { Icon } from '../kit/icon.tsx';
import { useActs } from '../lib/acts.tsx';
import { get, send } from '../lib/api.ts';
import { navigate } from '../lib/router.ts';

const AGAIN_MS = 120_000;
const KEY = 'held-mail';

const wrong = (err: unknown): string => (err instanceof Error && err.message ? err.message : 'That did not work. Try again.');
const at = (id: string): string => `/api/v1/held-mail/${encodeURIComponent(id)}`;

/** Why it waits, in one sentence. */
function Why({ r }: { readonly r: HeldRow }) {
  if (r.tied)
    return (
      <span>
        It is filed once the catalog adds this address.{' '}
        {r.tied.run ? (
          <a className="link" href={r.tied.run} target="_blank" rel="noreferrer">
            See where that stands
          </a>
        ) : null}
      </span>
    );
  if (r.failed)
    return (
      <span>
        The catalog did not add this address.{' '}
        <a className="link" href={r.failed} target="_blank" rel="noreferrer">
          See why
        </a>
      </span>
    );
  return r.why === 'unanswered' ? <span>The catalog has not answered yet. We ask it again.</span> : null;
}

/** Finds the thing the sender belongs to, and files their mail with one press. */
function Who({ r, busy, pick }: { readonly r: HeldRow; readonly busy: boolean; readonly pick: (t: ListThing) => void }) {
  const [q, setQ] = useState('');
  const asked = useDeferredValue(q.trim());
  const found = useQuery({ queryKey: [KEY, r.id, asked], queryFn: ({ signal }) => get<{ things: readonly ListThing[] }>(`${at(r.id)}/things?q=${encodeURIComponent(asked)}`, signal), placeholderData: (had) => had, retry: false });
  const things = found.data?.things;
  const many = new Set(things?.map((t) => t.lane)).size > 1;
  return (
    <div className="qd-who-is">
      <input className="field" type="search" aria-label={`Who ${r.from} belongs to`} placeholder="Find by name" value={q} autoFocus onChange={(e) => setQ(e.target.value)} />
      {found.isError ? <p>{wrong(found.error)}</p> : !things ? <p>Reading the list.</p> : !things.length ? <p>{asked ? 'Nothing on the list has that name.' : 'The list is empty for you.'}</p> : null}
      {things?.length ? (
        <ul>
          {things.map((t) => (
            <li key={`${t.lane}:${t.key}`}>
              <button type="button" disabled={busy} onClick={() => pick(t)}>
                {t.title}
                {many ? <small>{t.lane}</small> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <p>The address is added to the one you pick, and everything it sent becomes a request.</p>
    </div>
  );
}

function Mail({ r, named, again }: { readonly r: HeldRow; readonly named: boolean; readonly again: () => Promise<unknown> }) {
  const { say } = useActs();
  const [open, setOpen] = useState<'words' | 'who' | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const act = async (what: () => Promise<void>): Promise<void> => {
    setBusy(true);
    try {
      await what();
    } catch (err) {
      say(wrong(err));
    } finally {
      await again();
      setBusy(false);
    }
  };
  const tie = (t: ListThing): Promise<void> =>
    act(async () => {
      const got = await send<Tied>('POST', `${at(r.id)}/tie`, { lane: t.lane, key: t.key });
      if ('href' in got) return navigate(got.href);
      setOpen(undefined);
      say(got.waits);
    });
  const drop = (): void => {
    if (window.confirm(`Delete this email from ${r.from}? They are not told.`)) void act(() => send('POST', `${at(r.id)}/drop`).then(() => say('It is gone.')));
  };
  const facts = [`${r.from}, ${rowTime(r.at, dayOf())}`, ...(named ? [r.space.name] : []), ...(r.files ? [r.files === 1 ? '1 file' : `${r.files} files`] : [])];
  return (
    <li>
      <span className="qd-ic">
        <Icon name="mail" size={16} />
      </span>
      <span className="qd-t">
        <button type="button" aria-expanded={open === 'words'} onClick={() => setOpen(open === 'words' ? undefined : 'words')}>
          {r.subject}
        </button>
        <span>{facts.join('. ')}.</span>
        <Why r={r} />
      </span>
      <span className="qd-acts">
        {r.tied ? null : (
          <button type="button" className="btn sm" disabled={busy} aria-expanded={open === 'who'} aria-label={`Say who it is: ${r.from}`} onClick={() => setOpen(open === 'who' ? undefined : 'who')}>
            Say who it is
          </button>
        )}
        <button type="button" className="btn sm" disabled={busy} aria-label={`Drop: ${r.subject}`} onClick={drop}>
          Drop
        </button>
      </span>
      {open === 'words' ? <p className="qd-words">{r.words || 'It has no words.'}</p> : open === 'who' ? <Who r={r} busy={busy} pick={(t) => void tie(t)} /> : null}
    </li>
  );
}

/** What waits for the team of one space, or of every desk the reader works. */
export function HeldMail({ space }: { readonly space?: string }) {
  const client = useQueryClient();
  const key = [KEY, 'list', space ?? ''];
  const { data } = useQuery({ queryKey: key, queryFn: ({ signal }) => get<{ mail: readonly HeldRow[]; more: number }>(`/api/v1/held-mail${space ? `?space=${encodeURIComponent(space)}` : ''}`, signal), refetchInterval: AGAIN_MS, retry: false });
  if (!data?.mail.length) return null;
  const named = new Set(data.mail.map((r) => r.space.slug)).size > 1;
  return (
    <section className="qd-held" aria-label="Mail from people we do not know">
      <h2 className="qd-h">Mail from people we do not know</h2>
      <ul className="qd-list">
        {data.mail.map((r) => (
          <Mail key={r.id} r={r} named={named} again={() => client.invalidateQueries({ queryKey: key })} />
        ))}
      </ul>
      {data.more ? <p className="qd-miss">{data.more} more wait after these.</p> : null}
    </section>
  );
}
