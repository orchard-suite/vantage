/**
 * A finished sprint's review, as its owner approved it drawn (VAN-3211):
 * what does not match what was approved first, then what they said last time
 * beside what was done, then each finished epic with its screens before and
 * after, what changed with no picture, and how the sprint went, folded. Once
 * it ended, the work its comments became leads. Anyone else reads the same
 * page with nothing to press.
 */
import { useEffect, type ReactNode } from 'react';
import type { ReviewEpic, ReviewFinding, ReviewPage, ReviewSaid, ReviewScreen } from '../../../hub/src/review/contract.ts';
import type { PlanPageModel } from '../../../hub/src/web/plan-page.ts';
import { useActs } from '../lib/acts.tsx';
import { Icon } from '../kit/icon.tsx';
import type { Oz } from './orchestrate-kit.tsx';
import { Close, EpicComment, onEpic, Pic, ReviewTray, sendWords, useEndReview, useReview } from './plan-review-comments.tsx';
import { Pair } from './screen-pair.tsx';
import { SprintReview } from './sprint-review.tsx';

/** How often the page reads itself again while an agent holds its pictures against what was approved. */
const CHECK_MS = 20_000;

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

/** The acts on the page's header line: skip or finish it, or the comments and the one send that ends it with them. */
export function ReviewActs({ m, run, busy }: { readonly m: PlanPageModel; readonly run: Oz['run']; readonly busy: Oz['busy'] }) {
  const { r, may, drafts } = useReview();
  const end = useEndReview(m);
  const n = drafts.length;
  const act = (how: 'finish' | 'skip') => (): void => void run(how === 'finish' ? 'Finishing the review' : 'Skipping the review', () => end(how));
  if (!may && !(r.ended?.how === 'skipped' && n)) return null;
  return n ? (
    <>
      <ReviewTray busy={busy} onSend={act('finish')} />
      <button type="button" className="btn p" disabled={busy !== undefined} onClick={act('finish')}>
        {sendWords(n)}
      </button>
    </>
  ) : (
    <>
      <button type="button" className="btn" disabled={busy !== undefined} onClick={act('skip')}>
        Skip it
      </button>
      <button type="button" className="btn p" disabled={busy !== undefined} onClick={act('finish')}>
        Finish review
      </button>
    </>
  );
}

/** The sprint in its numbers, then how to comment, or how the review ended. */
export function ReviewFacts({ m }: { readonly m: PlanPageModel }) {
  const { r, may } = useReview();
  const s = m.sprint.review;
  return (
    <div className="facts">
      <span>
        Finished <b>{r.finished}</b>
      </span>
      <span>
        <b>{r.shipped}</b> shipped
      </span>
      <span>
        <b>{r.screens}</b> {r.screens === 1 ? 'screen' : 'screens'} changed
      </span>
      {s && !s.never && s.moved ? (
        <span>
          <b>{s.moved}</b> moved {s.next ? `to ${s.next}` : 'on'}
        </span>
      ) : null}
      {r.ended ? (
        <span>
          {r.ended.by} {r.ended.how === 'finished' ? 'reviewed it' : 'skipped its review'} <b>{r.ended.when}</b>
        </span>
      ) : may ? (
        <span className="rq-hint">Press a picture, or drag over a part of it, to comment</span>
      ) : null}
    </div>
  );
}

export function PlanReview({ m }: { readonly m: PlanPageModel }) {
  const { r } = useReview();
  const { refresh } = useActs();
  useEffect(() => {
    if (!r.checking) return;
    const t = setInterval(() => void refresh(), CHECK_MS);
    return () => clearInterval(t);
  }, [r.checking]);
  return (
    <div className="rq" data-own-comments="">
      <Became r={r} />
      <Off r={r} />
      {r.said.length && !r.ended ? <Said said={r.said} who={r.yours ? 'you' : (r.owner ?? 'its owner')} /> : null}
      {r.epics.map((e) => (
        <Epic key={e.key} e={e} />
      ))}
      {r.unseen.length ? (
        <Part name="Changed with no picture" n={r.unseen.length}>
          <div className="rq-np">
            {r.unseen.map((u) => (
              <div key={u.item.key}>
                <a href={u.item.url}>{u.item.title}</a>
                <span>{u.why ?? 'The builder gave no reason.'}</span>
              </div>
            ))}
          </div>
        </Part>
      ) : null}
      <Went m={m} />
    </div>
  );
}

function Part({ name, n, says, children }: { readonly name: string; readonly n?: number; readonly says?: string; readonly children?: ReactNode }) {
  return (
    <section className="rq-s" aria-label={name}>
      <header>
        <h3>{name}</h3>
        {n === undefined ? null : <span className="kc">{n}</span>}
        {says ? <p>{says}</p> : null}
      </header>
      {children}
    </section>
  );
}

/** The work the comments of an ended review became. */
function Became({ r }: { readonly r: ReviewPage }) {
  if (!r.made) return null;
  return (
    <Part name={`${r.ended?.by === 'You' || !r.ended ? 'Your' : `${r.ended.by}'s`} comments became work`} n={r.made.rows.length} says={r.made.where}>
      <div>
        {r.made.rows.map((x) => (
          <div key={x.id} className="rq-was">
            <Close on={x.on ?? onEpic(x.epic, r)} />
            <span>
              <b>{x.words || x.item.title}</b>
              <small>{x.place}</small>
            </span>
            <a className="k" href={x.item.url} title={x.item.title}>
              {x.item.key}
            </a>
          </div>
        ))}
      </div>
    </Part>
  );
}

/** What does not match, first on the page; while an agent still looks, a line that says so, and one for what it could not check. */
function Off({ r }: { readonly r: ReviewPage }) {
  return (
    <>
      {r.checking ? (
        <Part name="Checking the screens" says={`An agent is holding each picture against its approved drawing. What does not match shows here in a few minutes.${r.yours && !r.ended ? ' You can start now.' : ''}`} />
      ) : r.unchecked ? (
        <Part name="Checking the screens" says={`${plural(r.unchecked, 'screen')} could not be held against what was approved. Look at ${r.unchecked === 1 ? 'it' : 'them'} below.`} />
      ) : null}
      {r.findings.length ? (
        <Part name="Does not match" n={r.findings.length} says="What shipped is not what was approved.">
          {r.findings.map((f) => (
            <Finding key={f.id} f={f} />
          ))}
        </Part>
      ) : null}
    </>
  );
}

/** A line of a standard, read on in a sentence. */
const readOn = (line: string): string => line.replace(/^(The|A|An|Every|Each|No|When|Where|Only|All)\b/, (w) => w.toLowerCase());

function Finding({ f }: { readonly f: ReviewFinding }) {
  const { may, drafts, ask } = useReview();
  const n = drafts.findIndex((c) => c.anchor.kind === 'picture' && c.anchor.finding === f.id) + 1;
  const from = (
    <>
      From <a href={f.item.url}>{f.item.title}</a>
    </>
  );
  const { against } = f;
  return (
    <div className="rq-c">
      <div className="rq-say">
        <b>{f.says}</b>
        <span className="sp" />
        {may ? (
          <button type="button" className="btn s" disabled={n > 0} onClick={() => ask({ kind: 'picture', item: f.shipped.item, file: f.shipped.file, screen: f.shipped.screen, finding: f.id, ...(f.region ? { region: f.region } : {}) }, f.says)}>
            {n ? `Comment ${n} asks for the fix` : 'Ask for the fix'}
          </button>
        ) : null}
      </div>
      {'drawing' in against ? (
        <>
          <Pair>
            {(tall) => (
              <>
                <Pic label="Approved drawing" p={against.drawing} region={against.region} />
                <Pic label="Shipped" p={f.shipped} region={f.region} finding={f.id} tall={tall} />
              </>
            )}
          </Pair>
          <span className="rq-why">{from}</span>
        </>
      ) : (
        <Pair>
          {(tall) => (
            <>
              <Pic label="Shipped" p={f.shipped} region={f.region} finding={f.id} tall={tall} />
              <span className="rq-why rq-line">
                The standard of {against.program} says: {readOn(against.line)}
                <span>{from}</span>
              </span>
            </>
          )}
        </Pair>
      )}
    </div>
  );
}

/** What was said in the review before, beside what was done about it. */
function Said({ said, who }: { readonly said: readonly ReviewSaid[]; readonly who: string }) {
  return (
    <Part name={`What ${who} said last time`} n={said.length}>
      {said.map((s) => (
        <div key={s.id} className="rq-c">
          <p className="rq-q">{s.words}</p>
          {s.on || s.now ? (
            <Pair alone={!s.on || !s.now}>
              {(tall) => (
                <>
                  {s.on ? <Pic label={`${who === 'you' ? 'You' : who} commented on this`} p={s.on.picture} region={s.on.region} tall={tall} /> : null}
                  {s.now ? <Pic label="Now" p={s.now} tall={tall} /> : null}
                </>
              )}
            </Pair>
          ) : null}
          <span className="rq-why">
            Done by <a href={s.by.url}>{s.by.title}</a>
            {s.now ? '' : ', with no picture of it'}
          </span>
        </div>
      ))}
    </Part>
  );
}

/** A finished epic: its sentence, its page, and each screen it changed. */
function Epic({ e }: { readonly e: ReviewEpic }) {
  const says = [e.says, e.alone ? 'It is part of no epic.' : ''].filter(Boolean).join(' ');
  return (
    <section className="rq-s rq-e" aria-label={e.title}>
      <header>
        <h3 className="ep">{e.title}</h3>
        <span className="sp" />
        {e.page ? (
          <a className="btn s" href={e.page}>
            Read its page
          </a>
        ) : null}
        <EpicComment e={e} />
        {says ? <p>{says}</p> : null}
      </header>
      {e.screens.map((s) => (
        <Screen key={`${s.after.item}:${s.after.file}`} s={s} alone={e.alone} />
      ))}
    </section>
  );
}

function Screen({ s, alone }: { readonly s: ReviewScreen; readonly alone: true | undefined }) {
  return (
    <div className="rq-c">
      <div className="rq-say">
        <b>{s.name}</b>
        {s.before && alone ? null : <span className="rq-why">{s.before ? s.item.title : 'New'}</span>}
      </div>
      <Pair alone={!s.before}>
        {(tall) => (
          <>
            {s.before ? <Pic label="Before" p={s.before} /> : null}
            <Pic label="After" p={s.after} tall={tall} />
          </>
        )}
      </Pair>
    </div>
  );
}

/** How the sprint went, folded: its counts, where the time went, and all its work. */
function Went({ m }: { readonly m: PlanPageModel }) {
  const s = m.sprint.review;
  if (!s) return null;
  const line = [...(s.never ? [] : [`${s.promised} at the start`, ...(s.added ? [`${s.added} added`] : []), ...(s.removed ? [`${s.removed} taken out`] : [])]), ...(m.charts ? ['the work left each day'] : []), ...(s.time ? ['where the time went'] : [])];
  return (
    <details className="rq-fold">
      <summary>
        <Icon name="right" size={12} />
        <b>How the sprint went</b>
        <span>
          {line.join(', ')}
          {line.length ? ', and ' : ''}all {plural(s.work.length, 'item')}
        </span>
      </summary>
      <div className="oz-review">
        <SprintReview m={m} />
      </div>
    </details>
  );
}
