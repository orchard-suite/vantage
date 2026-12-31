/**
 * A finished sprint's review, as its owner approved it drawn (VAN-3211):
 * what it did and how long it took, its time on one clock, then each piece
 * of work with the problem and how it is now, beside what to do next. One
 * that never ran shows the work it left and what shipped without it. Anyone
 * who may see the sprint reads the same page; only its owner acts on it.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { minutesLong, plural, type ReviewCounts, type ReviewPage } from '../../../hub/src/review/contract.ts';
import { mentionSource } from '../chat/composer/menu-items.ts';
import { AskChief } from '../frame/ask-chief.tsx';
import { Icon, type IconName } from '../kit/icon.tsx';
import { useActs } from '../lib/acts.tsx';
import { send } from '../lib/api.ts';
import { Line } from './orchestrate-kit.tsx';
import { About, Rename } from './plan-edit.tsx';
import { bringBack, More, type PlanProps } from './plan-more.tsx';
import { Clock } from './plan-review-clock.tsx';
import { ReviewProvider, sendWords, useEndReview, useReview } from './plan-review-comments.tsx';
import { COMMENTS_ID, Next, StartRow } from './plan-review-next.tsx';
import { Became, Epic, Off, Said } from './plan-review-work.tsx';

/** How often the page reads itself again while the hub holds its pictures against what was approved. */
const CHECK_MS = 20_000;

type Props = PlanProps & { readonly r: ReviewPage };

export function PlanReview(o: Props) {
  const { m, r } = o;
  const { refresh } = useActs();
  useEffect(() => {
    if (!r.checking) return;
    const t = setInterval(() => void refresh(), CHECK_MS);
    return () => clearInterval(t);
  }, [r.checking]);
  // One epic named as its sprint is what the page's own head is about.
  const headed = (e: ReviewPage['epics'][number]): boolean => (r.epics.length === 1 ? e.epic !== undefined && e.epic.title !== m.title : true);
  const nexts = r.yours || r.state === 'open';
  return (
    <ReviewProvider m={m} r={r}>
      <div className="aar" data-own-comments="">
        <Head {...o} />
        {r.never ? (
          <Never r={r} never={r.never} run={o.run} busy={o.busy} />
        ) : (
          <>
            {r.clock ? <Clock r={r} clock={r.clock} charts={m.charts} /> : null}
            <div className={nexts ? 'aar-cols' : 'aar-cols one'}>
              <div>
                <Became r={r} />
                {r.ended ? null : <Off findings={r.findings} />}
                {r.ended ? null : <Said said={r.said} r={r} />}
                {r.epics.map((e) => (
                  <Epic key={e.epic?.key ?? ''} e={e} headed={headed(e)} />
                ))}
              </div>
              {nexts ? <Next m={m} run={o.run} busy={o.busy} /> : null}
            </div>
          </>
        )}
      </div>
    </ReviewProvider>
  );
}

function Head({ m, r, run, busy, open }: Props) {
  const [edit, setEdit] = useState<'name' | 'about' | undefined>(undefined);
  const { may, drafts } = useReview();
  const end = useEndReview(m);
  const finish = (how: 'finish' | 'skip') => (): void => void run(how === 'finish' ? 'Finishing the review' : 'Skipping the review', () => end(how));
  const n = drafts.length;
  // Comments left on a review its owner skipped are still theirs to send.
  const sends = n > 0 && (may || r.ended?.how === 'skipped');
  const says = r.says ?? (r.state === 'past' ? m.goal : undefined);
  return (
    <header className="aar-hd">
      <div className="aar-ttl">
        {edit === 'name' ? <Rename m={m} run={run} close={() => setEdit(undefined)} /> : <h2>{m.title}</h2>}
        {r.state === 'open' ? <span className="rq-tag">In review</span> : null}
        <span className="sp" />
        <div className="aar-acts">
          <AskChief className="btn" ask={`About the plan ${mentionSource(m.key)}:`} says="Say what to change in this plan, and your chief of staff changes it." />
          {sends ? (
            <button type="button" className="btn" onClick={() => document.getElementById(COMMENTS_ID)?.scrollIntoView({ block: 'center' })}>
              Comments {n}
            </button>
          ) : may ? (
            <button type="button" className="btn" disabled={busy !== undefined} onClick={finish('skip')}>
              Skip it
            </button>
          ) : null}
          {sends || may ? (
            <button type="button" className="btn p" disabled={busy !== undefined} onClick={finish('finish')}>
              {sends ? sendWords(n) : 'Finish review'}
            </button>
          ) : null}
          <More
            m={m}
            run={run}
            open={open}
            edit={setEdit}
            total={0}
            className="btn ic"
            first={
              <>
                {may && n ? <Line text="Skip it" small="Your comments stay here, unsent" onPick={finish('skip')} /> : null}
                {m.moves.includes('back') ? <Line text="Bring it back" small="Its open work can start again" onPick={() => bringBack(m, run)} /> : null}
              </>
            }
          />
        </div>
      </div>
      {edit === 'about' ? <About m={m} run={run} close={() => setEdit(undefined)} /> : says ? <p className="aar-says">{says}</p> : null}
      <Facts r={r} again={() => void run('Asking for another look', async () => void (await send('POST', `/api/v1/plans/${encodeURIComponent(m.key)}/review/check`)))} />
    </header>
  );
}

function Fact({ icon, look, children }: { readonly icon: IconName; readonly look?: 'good' | 'off' | 'left'; readonly children: ReactNode }) {
  return (
    <span className={look}>
      <Icon name={icon} size={14} />
      <span>{children}</span>
    </span>
  );
}

/** How the work ended, when some of it did not ship: `, 1 moved to Sprint 9, 1 taken out`. */
const restSays = (c: ReviewCounts): string => `${c.moved ? `, ${c.moved} moved ${c.next ? `to ${c.next}` : 'on'}` : ''}${c.removed ? `, ${c.removed} taken out` : ''}${c.dropped ? `, ${c.dropped} dropped` : ''}${c.open ? `, ${c.open} still open` : ''}`;

/** The sprint in a line or two: how much shipped, how long it took, what changed on a screen, and what does not match. */
function Facts({ r, again }: { readonly r: ReviewPage; readonly again: () => void }) {
  if (r.never)
    return (
      <div className="aar-fx">
        <Fact icon="warn" look="left">
          <b>It never ran</b>, so there is nothing to review
        </Fact>
        {r.never.shipped.length ? (
          <Fact icon="check" look="good">
            <b>{plural(r.never.shipped.length, 'piece')}</b> of its work shipped without it
          </Fact>
        ) : null}
      </div>
    );
  const { counts: c, clock, findings, unchecked } = r;
  const all = c.shipped + c.moved + c.removed + c.dropped + c.open;
  const pieces = r.epics.flatMap((e) => e.pieces);
  const screens = pieces.reduce((n, p) => n + p.screens.length, 0);
  // A builder that changed a screen and said nothing of it is told on its own piece, so the page claims nothing here.
  const silent = pieces.some((p) => p.unseen && !p.unseen.why);
  const whom = r.yours ? 'you' : (r.owner ?? 'its owner');
  const drawn = findings.every((f) => 'drawing' in f.against);
  return (
    <div className="aar-fx">
      {c.shipped === all ? (
        <Fact icon="check" look="good">
          <b>{all === 1 ? 'Shipped' : `All ${all} shipped`}</b>
        </Fact>
      ) : (
        <Fact icon="warn" look="left">
          <b>
            {c.shipped} of {all} shipped
          </b>
          {restSays(c)}
        </Fact>
      )}
      {clock ? (
        <Fact icon="clock">
          <b>{minutesLong(clock.minutes.total)}</b> from {clock.from} to {clock.to}
        </Fact>
      ) : null}
      {findings.length && !r.ended ? (
        <Fact icon="warn" look="off">
          <b>{findings.length}</b> {findings.length === 1 ? 'does' : 'do'} not match {drawn ? (findings.length === 1 ? 'its drawing' : 'their drawings') : `what ${whom} approved`}
        </Fact>
      ) : null}
      {screens ? (
        <Fact icon="eye">
          <b>{plural(screens, 'screen')}</b> changed
        </Fact>
      ) : silent || !pieces.length ? null : (
        <Fact icon="eyeoff">
          <b>No screen changed.</b> All of this works behind the screens, so there are no pictures
        </Fact>
      )}
      {r.checking ? (
        <Fact icon="clock">Checking the pictures against what {whom} approved</Fact>
      ) : unchecked && !r.ended ? (
        <Fact icon="warn" look="left">
          {unchecked.n >= screens ? 'The pictures' : plural(unchecked.n, 'picture')} could not be checked against what {whom} approved.{' '}
          {unchecked.again ? (
            <button type="button" className="aar-k" onClick={again}>
              Check again
            </button>
          ) : null}
        </Fact>
      ) : null}
      {r.ended ? (
        <Fact icon="check" look="good">
          <b>
            {r.ended.by} {r.ended.how === 'finished' ? 'reviewed it' : 'skipped its review'}
          </b>{' '}
          {r.ended.when}
        </Fact>
      ) : null}
    </div>
  );
}

/** One that closed without running: the work still to do, and what shipped without it. */
function Never({ r, never, run, busy }: Pick<Props, 'r' | 'run' | 'busy'> & { readonly never: NonNullable<ReviewPage['never']> }) {
  const lab = (name: string, n: number) => (
    <div className="aar-lab">
      {name} <span>{n}</span>
    </div>
  );
  return (
    <div className="aar-cols two">
      {never.todo.length ? (
        <section className="aar-sec">
          {lab('Still to do', never.todo.length)}
          <ul className="aar-nl">
            {never.todo.map((x) => (
              <StartRow key={x.key} x={x} run={run} busy={busy}>
                {(act, ask) => (
                  <li className="todo">
                    <Icon name="clock" size={14} />
                    <a href={x.url}>{x.title}</a>
                    {r.yours ? act : null}
                    {ask}
                  </li>
                )}
              </StartRow>
            ))}
          </ul>
        </section>
      ) : null}
      {never.shipped.length ? (
        <section className="aar-sec">
          {lab('Shipped without it', never.shipped.length)}
          <ul className="aar-nl">
            {never.shipped.map((x) => (
              <li key={x.key}>
                <Icon name="check" size={14} />
                <a href={x.url}>{x.title}</a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
