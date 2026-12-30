/**
 * What a person does next about a row of work (VAN-5084), at the row's
 * end: Start, with how many items it frees; what a blocked row comes
 * after, each a link to the work to start first; who is on it, with the
 * way into their conversation; or the order it is in line in. Start asks the hub what starting it
 * would do, as the item's own page does, so a start from the list is the
 * same start.
 */
import type { Cell } from '../../../../hub/src/web/list/model.ts';
import { toWho } from '../../../../hub/src/auth/address.ts';
import { Icon } from '../../kit/icon.tsx';
import { WriteError } from '../../kit/controls.tsx';
import { AgentFace, NobodyFace, PersonFace, PersonName } from '../../kit/marks.tsx';
import { nameOf } from '../../lib/people.ts';
import { useWrite } from '../../lib/write.ts';
import { useStart } from '../start-ask.tsx';

type Next = Extract<Cell, { kind: 'next' }>;

/** How many things a chip names before it counts the rest. */
const NAMED = 2;

function RowStart({ s }: { readonly s: NonNullable<Next['start']> }) {
  const w = useWrite();
  const go = useStart(s.key, () => void w.run('POST', `${s.api}/start`, {}));
  return (
    <>
      <button type="button" className="btn sm ls-start" aria-expanded={go.open} disabled={go.busy || w.busy} aria-label={go.open ? `Do not start ${s.key}` : `${s.asks ? 'Ask to start' : 'Start'} ${s.key}`} onClick={() => void go.press()}>
        {go.open ? null : <Icon name="play" size={12} />}
        {go.open ? 'Cancel' : s.asks ? 'Ask to start' : 'Start'}
      </button>
      <WriteError text={go.error ?? w.error} />
      {go.ask}
    </>
  );
}

function On({ m }: { readonly m: NonNullable<Next['on']> }) {
  if (m.kind === 'agent')
    return (
      <span className="who-line">
        <AgentFace label={m.who} live={m.live} size="sm" />
        <span>{m.who}</span>
      </span>
    );
  if (m.kind === 'person')
    return (
      <span className="who-line">
        <PersonFace who={toWho(m.who)} size="sm" />
        <PersonName who={m.who} />
      </span>
    );
  return <NobodyFace size="sm" />;
}

export function NextCell({ c }: { readonly c: Next }) {
  const after = c.after ?? [];
  const rest = after.length - NAMED;
  return (
    <span className="ls-next">
      {c.frees ? (
        <span className="ls-frees" title={`${c.frees === 1 ? 'One item waits' : `${c.frees} items wait`} on this and on nothing else`}>
          frees {c.frees}
        </span>
      ) : null}
      {after.length || c.day ? (
        <span className="ls-after">
          {after.length ? 'after ' : null}
          {after.slice(0, NAMED).map((a, i) => (
            <span key={a.text}>
              {i ? ', ' : ''}
              {a.href ? (
                <a href={a.href} {...(a.title ? { title: a.title } : {})}>
                  {a.text}
                </a>
              ) : (
                a.text
              )}
            </span>
          ))}
          {rest > 0 ? ` and ${rest} more` : null}
          {c.day ? `${after.length ? ', ' : ''}starts ${c.day}` : null}
        </span>
      ) : null}
      {c.on ? <On m={c.on} /> : null}
      {c.line ? (
        <>
          <span className="ls-frees">In line</span>
          <a className="btn sm" href={c.line.href} title={c.line.title}>
            Open {c.line.key}
          </a>
        </>
      ) : null}
      {c.talk ? (
        <a className="btn sm" href={c.talk}>
          Open the conversation
        </a>
      ) : null}
      {c.start ? <RowStart s={c.start} /> : null}
    </span>
  );
}
