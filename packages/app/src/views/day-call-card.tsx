/**
 * The card of a call to a queue (`day-calls.tsx`): how it went, what the
 * catalog knows of who called, and what the reader's own mail and calendar
 * say of them, each read as the reader when the card opens and never kept.
 * A caller nobody knows is named here, once: the likeliest customers first,
 * and the catalog keeps the answer for the number.
 */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Activity } from '../../../hub/src/day/activity.ts';
import type { DayModel } from '../../../hub/src/day/model.ts';
import type { CallCard as Card, CallMine } from '../../../hub/src/day/calls/card.ts';
import type { Candidate } from '../../../hub/src/day/calls/name.ts';
import { reachedText } from '../../../hub/src/day/phone.ts';
import { get, send } from '../lib/api.ts';
import { Alert } from '../kit/alert.tsx';
import { Icon } from '../kit/icon.tsx';
import { Fact, Head, whenOn } from './day-cards.tsx';
import { plural, waitWord } from './day-bits.tsx';

const callUrl = (part: string, key: string, more: Readonly<Record<string, string>> = {}): string => `/api/v1/day/call${part}?${new URLSearchParams({ key, ...more })}`;
/** Opens a call to a number in Teams, which asks before it dials. */
const dial = (number: string): string => `https://teams.microsoft.com/l/call/0/0?users=${encodeURIComponent(`4:${number}`)}`;
const times = (n: number): string => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

/** Who a caller was: a pick of the likely ones, a search for any other, or none of them. */
function WhoWasThis({ callKey, noun, done, back }: { readonly callKey: string; readonly noun: string; readonly done: (said: string) => void; readonly back: () => void }) {
  const [pick, setPick] = useState<Candidate | undefined>();
  const [find, setFind] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');
  const likely = useQuery({ queryKey: ['day-call-who', callKey], queryFn: ({ signal }) => get<{ candidates: readonly Candidate[] }>(callUrl('/who', callKey), signal), staleTime: 60_000, retry: false });
  const words = find?.trim() ?? '';
  const found = useQuery({ queryKey: ['day-call-who', callKey, words], queryFn: ({ signal }) => get<{ candidates: readonly Candidate[] }>(callUrl('/who', callKey, { q: words }), signal), enabled: words.length > 1, staleTime: 60_000, retry: false });
  const list = find === undefined ? (likely.data?.candidates ?? []) : (found.data?.candidates ?? []);
  const chosen = pick ?? (find === undefined && list.length === 1 ? list[0] : undefined);
  const save = (body: Readonly<Record<string, unknown>>): void => {
    setBusy(true);
    setFailed('');
    send<{ message: string }>('POST', '/api/v1/day/call/who', { key: callKey, ...body })
      .then((r) => done(r.message))
      .catch((e: Error) => setFailed(e.message))
      .finally(() => setBusy(false));
  };
  const reading = find === undefined ? likely.isPending : words.length > 1 && found.isPending;
  const error = (find === undefined ? likely.error : found.error) as Error | null;
  return (
    <>
      <Head k="phone" icon="phone" word="Who was this?" />
      <div className="rb-picks" role="radiogroup" aria-label="Who was this?">
        {list.map((c) => (
          <button key={c.key} type="button" role="radio" aria-checked={chosen?.key === c.key} className="rb-pick" onClick={() => setPick(c)}>
            {chosen?.key === c.key ? <Icon name="check" size={11} /> : <i aria-hidden="true" />}
            <span>{c.title}</span>
            {c.why ? <em>{c.why}</em> : null}
          </button>
        ))}
      </div>
      {reading ? <p className="rb-while">Looking…</p> : null}
      {error ? <p className="rb-while">{error.message}</p> : null}
      {!reading && !error && !list.length && (find === undefined || words.length > 1) ? <p className="rb-while">{find === undefined ? `No ${noun} shares this number yet.` : `No ${noun} by that name.`}</p> : null}
      {find === undefined ? (
        <button type="button" className="rb-pick" onClick={() => (setPick(undefined), setFind(''))}>
          <Icon name="search" size={11} />
          <span>Find another {noun}</span>
        </button>
      ) : (
        <input className="field rb-find" type="search" autoFocus aria-label={`Find a ${noun}`} placeholder={`Find a ${noun}`} value={find} onChange={(e) => (setPick(undefined), setFind(e.target.value))} />
      )}
      <p className="rb-while">Their older calls get the name too.</p>
      {failed ? <Alert tone="bad" live>{failed}</Alert> : null}
      <div className="rb-pa">
        <button type="button" className="btn primary" disabled={!chosen || busy} onClick={() => chosen && save({ customer: chosen.key, ...(chosen.contact ? { contact: chosen.contact } : {}) })}>
          Save
        </button>
        <button type="button" className="btn" disabled={busy} onClick={() => save({ none: true })}>
          Not a {noun}
        </button>
        <button type="button" className="btn" disabled={busy} onClick={back}>
          Back
        </button>
      </div>
    </>
  );
}

export function QueueCall({ a, m, now }: { readonly a: Activity; readonly m: DayModel; readonly now: string | undefined }) {
  const p = a.phone!;
  const key = a.key ?? '';
  const when = whenOn(m);
  const qc = useQueryClient();
  const [naming, setNaming] = useState(false);
  const [said, setSaid] = useState('');
  const card = useQuery({ queryKey: ['day-call', key], queryFn: ({ signal }) => get<Card>(callUrl('', key), signal), staleTime: 60_000, retry: false });
  const mine = useQuery({ queryKey: ['day-call-mine', key], queryFn: ({ signal }) => get<CallMine>(callUrl('/mine', key), signal), staleTime: 60_000, retry: false });
  const c = card.data;
  if (naming && c)
    return (
      <WhoWasThis
        callKey={key}
        noun={c.noun}
        back={() => setNaming(false)}
        done={(words) => {
          setSaid(words);
          setNaming(false);
          for (const queryKey of [['day'], ['day-call'], ['day-call-mine']]) void qc.invalidateQueries({ queryKey });
        }}
      />
    );
  const missed = p.how === 'missed';
  const word = missed ? 'Missed' : p.how === 'took' ? 'You took it' : `${p.by ?? 'A teammate'} took it`;
  const owedFor = p.owed && now ? `owed for ${waitWord((Date.parse(now) - Date.parse(a.at)) / 60_000)}` : '';
  const number = c?.number ?? p.number;
  const ask = p.who && !said;
  return (
    <>
      <Head k={missed ? 'missed' : 'phone'} icon="phone" word={`${word}, ${when(a.at)}`} />
      <h3 className="rb-pt">{c?.title ?? a.title}</h3>
      <p className="rb-pm">{[c?.contact, p.minutes ? `${p.minutes} min` : '', p.lineName, owedFor].filter(Boolean).join(' · ')}</p>
      <ul className="rb-facts" aria-busy={card.isPending || mine.isPending}>
        {missed ? <Fact icon="users">{p.rang ? 'It rang, and nobody took it' : 'Rang no one'}</Fact> : null}
        {p.reached ? <Fact icon="check" {...(p.reached.at ? { at: when(p.reached.at) } : {})}>{reachedText(p.reached).replace(/^./, (x) => x.toUpperCase())}</Fact> : null}
        {p.voicemail ? <Fact icon="mic">Left a voicemail</Fact> : null}
        {c?.facts.map((f) => (
          <Fact key={f.label} icon={f.icon} bad={f.bad} {...(f.at ? { at: when(f.at) } : {})}>
            {f.href ? <a href={f.href} target="_blank" rel="noreferrer">{f.text ? `${f.label}: ${f.text}` : f.label}</a> : f.text ? `${f.label}: ${f.text}` : f.label}
            {f.n ? `, and ${f.n - 1} more` : ''}
          </Fact>
        ))}
        {mine.data?.wrote ? <Fact icon="mail" at={when(mine.data.wrote.at)}>{mine.data.wrote.href ? <a href={mine.data.wrote.href} target="_blank" rel="noreferrer">Wrote about {mine.data.wrote.title}, no answer yet</a> : `Wrote about ${mine.data.wrote.title}, no answer yet`}</Fact> : null}
        {mine.data?.meets ? <Fact icon="calendar" at={when(mine.data.meets.at)}>{mine.data.meets.href ? <a href={mine.data.meets.href} target="_blank" rel="noreferrer">Next meeting with them</a> : 'Next meeting with them'}</Fact> : null}
        {c?.before ? <Fact icon="phone" at={when(c.before.at)}>Called {times(c.before.n)} before</Fact> : null}
        {c?.last ? <Fact icon="users" at={when(c.last.at)}>{c.last.by} talked with them{c.last.minutes ? `, ${plural(c.last.minutes, 'min', 'min')}` : ''}</Fact> : null}
      </ul>
      {card.isPending ? <p className="rb-while">Reading what we know…</p> : null}
      {card.error ? <p className="rb-while">{(card.error as Error).message}</p> : null}
      {said ? <p className="rb-while" role="status">{said}</p> : null}
      <div className="rb-pa">
        {number && missed ? (
          <a className={`btn${p.owed ? ' primary' : ''}`} href={dial(number)} target="_blank" rel="noreferrer">
            <Icon name="phone" size={13} />
            Call back
          </a>
        ) : null}
        {ask ? (
          <button type="button" className={`btn${missed && p.owed ? '' : ' primary'}`} disabled={!c} onClick={() => setNaming(true)}>
            Who was this?
          </button>
        ) : null}
        {c?.href ? <a className="btn" href={c.href} target="_blank" rel="noreferrer">Open in Orrery</a> : null}
      </div>
    </>
  );
}
