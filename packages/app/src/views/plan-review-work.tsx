/**
 * What a finished sprint changed (VAN-3211): the work its comments became,
 * once it is over; what does not match what was approved, first; what its
 * owner said last time beside what was done; then each piece of work by its
 * epic, with the problem, how it is now, its pictures before and after,
 * what it asked, what its builder measured, and what it had to meet.
 */
import { useId, useState, type CSSProperties, type ReactNode } from 'react';
import { minutesLong, minutesShort, plural, type ReviewAsk, type ReviewEpic, type ReviewFinding, type ReviewMade, type ReviewPage, type ReviewPiece, type ReviewSaid, type ReviewScreen } from '../../../hub/src/review/contract.ts';
import { newCommentId } from '../frame/comments/model.ts';
import { Icon } from '../kit/icon.tsx';
import { CommentOn, Pic, useReview, WriteHere, type Shape } from './plan-review-comments.tsx';

/** A picture this much taller than wide is a phone's; so is a narrow one that stands. */
const PHONE = { ratio: 1.9, width: 600 };
/** A picture alone is drawn at its own width, up to this. */
const ALONE_MAX = 1000;

/** Two pictures side by side, one alone at its own width, and a phone's small enough to see whole. */
function Pictures({ alone, children }: { readonly alone?: boolean; readonly children: (shape: Shape) => ReactNode }) {
  const [size, setSize] = useState<{ readonly w: number; readonly h: number } | undefined>(undefined);
  const phone = size !== undefined && (size.h / size.w >= PHONE.ratio || (size.h > size.w && size.w < PHONE.width));
  return (
    <div className={`aar-pp${alone ? ' one' : ''}${phone ? ' phn' : ''}`} style={size ? ({ '--own': `${Math.min(size.w, ALONE_MAX)}px` } as CSSProperties) : undefined}>
      {children((w, h) => setSize({ w, h }))}
    </div>
  );
}

/** What it did about the comments of a review that is over. */
export function Became({ r }: { readonly r: ReviewPage }) {
  if (!r.made) return null;
  const whose = r.yours || r.ended?.by === 'You' ? 'Your' : r.ended ? `${r.ended.by}’s` : 'Its';
  const rules = r.made.every((x) => !x.work);
  return (
    <section className="aar-sec">
      <div className="aar-lab">
        {whose} comments became {rules ? (r.made.length === 1 ? 'a rule' : 'rules') : 'work'} <span>{r.made.length}</span>
      </div>
      <div>
        {r.made.map((x) => (
          <Made key={x.id} x={x} />
        ))}
      </div>
    </section>
  );
}

const whereNow = (w: NonNullable<ReviewMade['work']>): string => (w.done ? 'Done' : w.plan ? `In ${w.plan}` : 'In the backlog');

function Made({ x }: { readonly x: ReviewMade }) {
  return (
    <div className="aar-bw">
      <span>{x.words || 'A picture'}</span>
      <div>
        {x.work ? (
          <a className="aar-k" href={x.work.url} title={x.work.title}>
            {whereNow(x.work)}
          </a>
        ) : null}
        {x.rule ? (
          <a className="aar-k" href={x.rule.url}>
            Now a rule in {x.rule.standard}’s standard
          </a>
        ) : null}
      </div>
      <small>On {x.place.charAt(0) === 'T' && x.place.startsWith('The ') ? `the ${x.place.slice(4)}` : x.place}</small>
    </div>
  );
}

/** What does not match, first on the page. */
export function Off({ findings }: { readonly findings: readonly ReviewFinding[] }) {
  if (!findings.length) return null;
  const drawn = findings.every((f) => 'drawing' in f.against);
  return (
    <section className="aar-sec">
      <div className="aar-lab off">
        Does not match <span>{drawn ? 'What shipped is not what was drawn.' : 'What shipped is not what was approved.'}</span>
      </div>
      {findings.map((f) => (
        <Finding key={f.id} f={f} />
      ))}
    </section>
  );
}

/** A line of a standard, read on in a sentence. */
const readOn = (line: string): string => line.replace(/^(The|A|An|Every|Each|No|When|Where|Only|All)\b/, (w) => w.toLowerCase());

function Finding({ f }: { readonly f: ReviewFinding }) {
  const { may, drafts, save } = useReview();
  const place = useId();
  const n = drafts.findIndex((c) => c.anchor.kind === 'picture' && c.anchor.finding === f.id) + 1;
  const { against, shipped, region } = f;
  // The words are the check's own, saved as the reader's comment on the part it marks.
  const ask = (): void => save(newCommentId(), { kind: 'picture', item: shipped.item, file: shipped.file, screen: shipped.screen, finding: f.id, ...(region ? { region } : {}) }, { body: f.says, pictures: [] });
  return (
    <div className="aar-c">
      <header>
        <h4>{f.says}</h4>
        {may ? (
          <button type="button" className="btn s" disabled={n > 0} onClick={ask}>
            {n ? `Comment ${n} asks for the fix` : 'Ask for the fix'}
          </button>
        ) : null}
      </header>
      <Pictures>
        {(shape) => (
          <>
            {'drawing' in against ? <Pic label="The approved drawing" p={against.drawing} place={place} region={against.region} /> : null}
            <Pic label="What shipped" p={shipped} place={place} region={region} finding={f.id} onShape={shape} />
            {'drawing' in against ? null : (
              <p>
                The standard of {against.program} says: {readOn(against.line)}
              </p>
            )}
          </>
        )}
      </Pictures>
      <WriteHere place={place} />
      <div className="aar-ft">
        <span>
          From{' '}
          <a href={f.item.url}>
            {f.item.title}
          </a>
        </span>
      </div>
    </div>
  );
}

/** What was said in the review before, beside what was done about it. */
export function Said({ said, r }: { readonly said: readonly ReviewSaid[]; readonly r: ReviewPage }) {
  if (!said.length) return null;
  const who = r.yours ? 'you' : (r.owner ?? 'its owner');
  return (
    <section className="aar-sec">
      <div className="aar-lab">What {who} said last time</div>
      {said.map((s) => (
        <SaidOne key={s.id} s={s} who={who} />
      ))}
    </section>
  );
}

function SaidOne({ s, who }: { readonly s: ReviewSaid; readonly who: string }) {
  const place = useId();
  return (
    <div className="aar-c">
      <header>
        <h4>“{s.words}”</h4>
      </header>
      {s.on || s.now ? (
        <Pictures alone={!s.on || !s.now}>
          {(shape) => (
            <>
              {s.on ? <Pic label={`${who === 'you' ? 'You' : who} said it on this`} p={s.on.picture} place={place} region={s.on.region} {...(s.now ? {} : { onShape: shape })} /> : null}
              {s.now ? <Pic label="Now" p={s.now} place={place} onShape={shape} /> : null}
            </>
          )}
        </Pictures>
      ) : null}
      <WriteHere place={place} />
      <div className="aar-ft">
        <span>
          Done by{' '}
          <a href={s.by.url}>
            {s.by.title}
          </a>
          {s.now ? '' : ', with no picture of it'}
        </span>
      </div>
    </div>
  );
}

/** The work of one epic: a head for it, unless the page's own is about it, then each piece. */
export function Epic({ e, headed }: { readonly e: ReviewEpic; readonly headed: boolean }) {
  const place = useId();
  return (
    <section className="aar-sec">
      {headed ? (
        <div className="aar-ep">
          <h3>{e.epic ? <a href={e.epic.url}>{e.epic.title}</a> : 'On their own'}</h3>
          {e.epic ? <CommentOn anchor={{ kind: 'epic', key: e.epic.key, title: e.epic.title }} place={place} /> : null}
          <div>
            {e.says ? <span>{e.says}</span> : null}
            {e.parts ? (
              <span>
                {e.parts.done} of {plural(e.parts.of, 'part')} done
              </span>
            ) : null}
            {e.page ? (
              <a className="aar-k" href={e.page}>
                Read its showcase
              </a>
            ) : null}
          </div>
          <WriteHere place={place} />
        </div>
      ) : null}
      {e.pieces.map((p) => (
        <Piece key={p.key} p={p} />
      ))}
    </section>
  );
}

function Piece({ p }: { readonly p: ReviewPiece }) {
  const place = useId();
  return (
    <article className="aar-c" id={p.key}>
      <header>
        <h4>
          {p.title}
          {p.kind ? <span>{p.kind}</span> : null}
          {p.added ? <span>Joined later</span> : null}
        </h4>
        <CommentOn anchor={{ kind: 'work', key: p.key, title: p.title }} place={place} />
      </header>
      <WriteHere place={place} />
      {p.was || p.now ? (
        <div className={p.was && p.now ? 'aar-bn' : 'aar-bn one'}>
          {p.was ? (
            <div className="was">
              <small>The problem</small>
              <p>{p.was}</p>
            </div>
          ) : null}
          {p.now ? (
            <div>
              <small>Now</small>
              <p>{p.now}</p>
            </div>
          ) : null}
        </div>
      ) : null}
      {p.screens.map((s) => (
        <Screen key={s.after.file} s={s} />
      ))}
      {p.asked.map((a, i) => (
        <Asked key={i} a={a} />
      ))}
      {p.measured.length ? (
        <div className="aar-nt">
          <small>The builder measured</small>
          {p.measured.map((x) => (
            <span key={x}>{x}</span>
          ))}
        </div>
      ) : null}
      {p.checks.length ? (
        <ul className="aar-pr">
          {p.checks.map((c, i) => (
            <li key={i} className={c.met ? undefined : 'no'}>
              <Icon name={c.met ? 'check' : 'warn'} size={14} />
              <span>
                {c.text}
                {c.met ? null : <span className="sr-only"> (not met)</span>}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="aar-ft">
        {p.out ? (
          <span>
            Out in <b>{p.out}</b>
          </span>
        ) : null}
        {p.built ? (
          <span>
            Built in <b>{minutesShort(p.built)}</b>
          </span>
        ) : null}
        {p.unseen ? <span>{p.unseen.why ? `No picture: ${p.unseen.why}` : 'A screen changed, and the builder gave no picture and no reason'}</span> : null}
        <a className="aar-k" href={p.url}>
          Open it
        </a>
      </div>
    </article>
  );
}

function Asked({ a }: { readonly a: ReviewAsk }) {
  return (
    <div className="aar-nt aar-q">
      <small>
        It asked {a.who}, and waited {minutesLong(a.minutes)}
      </small>
      <span>
        {a.question} <b>{/[.?!]$/.test(a.answer) ? a.answer : `${a.answer}.`}</b>
      </span>
    </div>
  );
}

function Screen({ s }: { readonly s: ReviewScreen }) {
  const place = useId();
  return (
    <div className="aar-scr">
      <b>{s.name}</b>
      <Pictures alone={!s.before}>
        {(shape) => (
          <>
            {s.before ? <Pic label="Before" p={s.before} place={place} /> : null}
            <Pic label={s.before ? 'After' : 'After. The builder took no picture before'} p={s.after} place={place} onShape={shape} />
          </>
        )}
      </Pictures>
      <WriteHere place={place} />
    </div>
  );
}
