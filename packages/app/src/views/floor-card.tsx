/**
 * The Floor card (VAN-5017, CONSISTENCY rule 12): one design for an agent's
 * run wherever it shows, on the Floor, on the Desk's Floor column, and on an
 * agent's page. Its face, the item it works, what it did last, how long it
 * has run, what it cost, and the acts on it: Steer and Stop while it works,
 * Resume when a person stopped it and it still beats. The card says what
 * happened in place, then the page reads again.
 */
import { useState, type FormEvent, type ReactNode } from 'react';
import type { FloorRun } from '../../../hub/src/floor/read.ts';
import { agentWords } from '../lib/people.ts';
import { money, runHref, runStatus, shortWhen } from '../../../hub/src/floor/words.ts';
import { tookText } from '../../../hub/src/tracking/took.ts';
import { whenText } from '../../../hub/src/day.ts';
import { AgentLine, KeyChip } from '../kit/marks.tsx';
import { Icon } from '../kit/icon.tsx';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { Time } from '../kit/time.tsx';

const first = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const itemHref = (workspace: string, key: string): string => `/w/${encodeURIComponent(workspace)}/work/${encodeURIComponent(key)}`;

const At = ({ at }: { readonly at: string }) => (
  <Time at={at} title={whenText(at)}>
    {shortWhen(at)}
  </Time>
);

/** What the run is doing or did last. */
function NowLine({ r, href }: { readonly r: FloorRun; readonly href: string | undefined }): ReactNode {
  const s = r.stop;
  if (s) {
    const held = s.heldUntil ? (
      <>
        {' '}
        It can pick it up again until <At at={s.heldUntil} />.
      </>
    ) : null;
    const back = s.handedBack ? (
      <>
        {' '}
        Handed back at <At at={s.handedBack} />; its agent starts on it again next time.
      </>
    ) : null;
    if (s.how === 'stopped')
      return (
        <>
          Stopped by <b>{s.by ?? 'a person'}</b> at <At at={s.at} />.{s.resumable ? ' Resume lets it pick the item up again.' : ' Its session has ended.'}
        </>
      );
    if (s.how === 'lost')
      return (
        <>
          Stopped responding at <At at={s.at} />. It picks up again when it comes back.{held}
          {back}
        </>
      );
    if (s.how === 'exited')
      return (
        <>
          Closed at <At at={s.at} /> before it finished.{held}
          {back}
        </>
      );
    return (
      <>
        Timed out at <At at={s.at} /> before it finished.{held}
        {back}
      </>
    );
  }
  if (r.asks) return <>Paused on {href ? <a href={href}>a question</a> : 'a question'}.</>;
  if (r.resumed) return 'Resumed.';
  // A finished run whose item is still open says who moves it next, so a run that handed its item on never reads as one that quit (VANW-1410).
  const next = r.state === 'finished' && r.next ? ` ${r.next.key} now waits on ${r.next.who}.` : '';
  if (r.state === 'finished' && r.summary) return r.summary.split('\n')[0]!.slice(0, 200) + next;
  if (!r.last) return 'Nothing yet.';
  // The last act may be on another item than the one the card names; then it says which.
  const elsewhere = r.last.key !== r.item?.key;
  return (
    <>
      {elsewhere ? (
        <>
          Last, on <KeyChip k={r.last.key} href={itemHref(r.last.workspace, r.last.key)} />:{' '}
        </>
      ) : null}
      <b>{elsewhere ? r.last.what.slice(0, 160) : first(r.last.what.slice(0, 160))}</b> at <At at={r.last.at} />
      {next ? `.${next}` : null}
    </>
  );
}

export function FloorCard({ r, reader, bare = false, own = false, steers = true }: { readonly r: FloorRun; readonly reader: string; readonly bare?: boolean; /** It sits on the run's own page, so it links to no run. */ readonly own?: boolean; /** Off where the page has a box that writes to it. */ readonly steers?: boolean }) {
  const { refresh } = useActs();
  const [steering, setSteering] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ readonly text: string; readonly bad: boolean } | null>(null);
  const st = runStatus(r, reader);
  const href = r.item ? itemHref(r.item.workspace, r.item.key) : undefined;
  const label = r.item?.key ?? r.name;
  const name = agentWords(r.agent.shown);
  const api = (act: string): string => `/api/v1/runs/${encodeURIComponent(r.id)}/${act}`;
  const ran = (r.state === 'working' ? Date.now() : Date.parse(r.heard)) - Date.parse(r.started);
  const tone = r.state === 'stopped' ? ' stopped' : st.tone === 'wait' ? ' asked' : r.state === 'finished' ? ' done' : '';

  const run = (act: 'stop' | 'resume'): void => {
    setBusy(true);
    send('POST', api(act))
      .then(() => {
        setSaid({ text: act === 'stop' ? 'Stopped.' : 'Resumed.', bad: false });
        return refresh();
      })
      .catch((e: Error) => setSaid({ text: e.message, bad: true }))
      .finally(() => setBusy(false));
  };

  const steer = (e: FormEvent): void => {
    e.preventDefault();
    setBusy(true);
    send('POST', api('steer'), { text })
      .then(() => {
        setText('');
        setSteering(false);
        setSaid({ text: 'Sent. The agent sees it soon.', bad: false });
      })
      .catch((x: Error) => setSaid({ text: x.message, bad: true }))
      .finally(() => setBusy(false));
  };

  const open = own ? null : (
    <a className="btn fc-open" href={runHref(r.id)} aria-label="See the agent's work">
      <Icon name="open" size={14} />
    </a>
  );
  // A steer is heard on an item the run claims, so it is offered while the run works one.
  const acts = r.claimed ? (
    <>
      {steers ? (
        <button className="btn" type="button" aria-expanded={steering} onClick={() => setSteering(!steering)}>
          <Icon name="steer" size={14} />
          Steer
        </button>
      ) : null}
      <button className="btn stop" type="button" disabled={busy} onClick={() => run('stop')}>
        <Icon name="stop" size={14} />
        Stop
      </button>
      {open}
    </>
  ) : r.stop?.resumable ? (
    <>
      <button className="btn" type="button" disabled={busy} onClick={() => run('resume')}>
        <Icon name="play" size={14} />
        Resume
      </button>
      {open}
    </>
  ) : own ? null : (
    <a className="btn" href={runHref(r.id)}>
      <Icon name="open" size={14} />
      See the agent's work
    </a>
  );

  return (
    <article className={`fcard${tone}`} data-run={r.id} aria-label={`${name} on ${label}`}>
      <div className="who">
        {bare ? null : (
          <>
            <AgentLine a={r.agent.shown} live={r.live} />
          </>
        )}
        <span className={`st ${st.tone}`}>{st.text}</span>
      </div>
      <div className="on">
        {r.item ? (
          <>
            <KeyChip k={r.item.key} {...(href ? { href } : {})} />
            {r.item.title}
          </>
        ) : (
          r.name
        )}
      </div>
      <div className="now">
        <NowLine r={r} href={href} />
      </div>
      <div className="meta">
        {r.state === 'finished' ? (
          <>
            <span>
              <At at={r.started} /> to <At at={r.heard} />
            </span>
            <span>
              {r.items} item{r.items === 1 ? '' : 's'}
            </span>
          </>
        ) : (
          <>
            <span className="fc-took">
              <Icon name="clock" size={12} />
              {tookText(Math.max(0, ran))}
            </span>
            <span>
              since <At at={r.started} />
            </span>
            <span>
              last heard <At at={r.heard} />
            </span>
          </>
        )}
      </div>
      {r.spend ? (
        <div className="meter">
          <span className="num">{money(r.spend.amount, r.spend.currency)} spent</span>
        </div>
      ) : null}
      {acts ? <div className="fact">{acts}</div> : null}
      {r.claimed && steers && steering ? (
        <form className="steer" onSubmit={steer}>
          <label className="sr-only" htmlFor={`steer-${r.id}`}>
            Steer {label}
          </label>
          <input className="field" id={`steer-${r.id}`} name="text" maxLength={1000} autoComplete="off" placeholder="Message to the agent" required value={text} onChange={(e) => setText(e.target.value)} autoFocus />
          <button className="btn primary" disabled={busy}>
            Send
          </button>
        </form>
      ) : null}
      {said ? (
        <p className={`fc-say${said.bad ? ' bad' : ''}`} role="status">
          {said.text}
        </p>
      ) : null}
    </article>
  );
}
