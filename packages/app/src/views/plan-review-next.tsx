/**
 * What the owner of a finished sprint may do next (VAN-3211): say what to
 * change, keep a rule every builder is held to from now on, have a page
 * made for people who were not there, and start what is left of its epics.
 * Nothing here starts by itself.
 */
import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { anchorLabel } from '../../../hub/src/page-comments/contract.ts';
import type { ReviewLeft, ReviewPage, RuleKept } from '../../../hub/src/review/contract.ts';
import type { StartAnswer } from '../../../hub/src/tracking/start.ts';
import type { PlanPageModel } from '../../../hub/src/web/plan-page.ts';
import { Icon } from '../kit/icon.tsx';
import { send } from '../lib/api.ts';
import { readStart, useStarted } from '../lib/started.ts';
import { useWrite } from '../lib/write.ts';
import { item, type Oz } from './orchestrate-kit.tsx';
import { CommentOnSprint, useOpenComment, useReview, WriteHere } from './plan-review-comments.tsx';
import { asksFirst, runFix, StartAsk } from './start-ask.tsx';

interface Part {
  readonly m: PlanPageModel;
  readonly run: Oz['run'];
  readonly busy: Oz['busy'];
}

/** The list the header's Comments button goes to. */
export const COMMENTS_ID = 'review-comments';

export function Next({ m, run, busy }: Part) {
  const { r, may, drafts } = useReview();
  const left = r.epics.flatMap((e) => (e.parts?.left ?? []).map((x) => ({ x, e })));
  return (
    <aside className="aar-next" aria-label="What next">
      <div className="aar-stay">
        <h3>What next</h3>
        {r.yours ? (
          <>
            {may || drafts.length ? <Say m={m} /> : null}
            {r.rules ? <Taste m={m} rules={r.rules} run={run} busy={busy} /> : null}
            {r.showcase && (r.showcase.makes || r.showcase.page) ? <Tell s={r.showcase} run={run} busy={busy} /> : null}
            {left.length ? <Left r={r} left={left.map(({ x }) => x)} run={run} busy={busy} /> : null}
          </>
        ) : (
          <section className="aar-nx">
            <p>Only {r.owner ?? 'its owner'}{r.owner ? ', who owns this sprint,' : ''} can comment on it.</p>
          </section>
        )}
      </div>
    </aside>
  );
}

/** The comments so far, each one press from where it was made, and what the send does with them. */
function Say({ m }: { readonly m: PlanPageModel }) {
  const { r, may, drafts } = useReview();
  const open = useOpenComment();
  const listed = useId();
  const pictures = r.epics.some((e) => e.pieces.some((p) => p.screens.length > 0));
  return (
    <section className="aar-nx" id={COMMENTS_ID}>
      <b>Say what to change</b>
      {drafts.map((c, i) => (
        <button key={c.id} type="button" className="aar-cm" onClick={() => open(c, listed)}>
          <b className="aar-n">{i + 1}</b>
          <span>
            {c.body || 'A picture'}
            <small>{anchorLabel(c.anchor)}</small>
            {c.rule ? (
              <small className="aar-rule">
                <Icon name="standard" size={12} /> Kept as a rule
              </small>
            ) : null}
          </span>
        </button>
      ))}
      <WriteHere place={listed} />
      <p>
        {pictures ? 'Press a picture, or drag over a part of it. ' : ''}Each comment becomes work in {r.goes ?? 'the backlog'}. Nothing starts by itself.
      </p>
      {may ? <CommentOnSprint m={m} /> : null}
    </section>
  );
}

/** A rule in the reader's own words, which joins the standard at once, and the way back from it. */
function Taste({ m, rules, run, busy }: Part & { readonly rules: NonNullable<ReviewPage['rules']> }) {
  const [kept, setKept] = useState<RuleKept | undefined>(undefined);
  const box = useRef<HTMLInputElement>(null);
  const keep = (e: FormEvent): void => {
    e.preventDefault();
    const line = box.current?.value.trim();
    if (!line) return;
    void run('Keeping the rule', async () => {
      setKept(await send<RuleKept>('POST', `/api/v1/plans/${encodeURIComponent(m.key)}/rules`, { line }));
      if (box.current) box.current.value = '';
    });
  };
  const undo = (k: RuleKept): void =>
    void run('Taking the rule back', async () => {
      await send('POST', `/api/v1/decisions/${encodeURIComponent(k.ref)}/discard`, {});
      setKept(undefined);
      return `It is no longer in ${rules.of}’s standard.`;
    });
  return (
    <section className="aar-nx">
      <b>Set your taste</b>
      {kept ? (
        <div className="aar-ok" role="status">
          <Icon name={kept.waits ? 'clock' : 'check'} size={14} />
          <span>
            {kept.waits ? `Waiting for a yes from whoever keeps ${rules.of}’s standard` : `Kept in ${rules.of}’s standard`}: <a href={kept.url}><b>{kept.line.replace(/\.$/, '')}</b></a>.{' '}
            <button type="button" className="aar-k" disabled={busy !== undefined} onClick={() => undo(kept)}>
              Undo
            </button>
          </span>
        </div>
      ) : (
        <p>Say what should always hold in {rules.of}, and every builder is held to it from now on.</p>
      )}
      <form className="aar-fld" onSubmit={keep}>
        <input ref={box} aria-label="A rule of taste" maxLength={200} required placeholder={kept ? 'Add another' : 'Such as: a list never hides two rows'} />
        <button type="submit" className="btn" disabled={busy !== undefined}>
          Keep
        </button>
      </form>
      <a className="aar-k" href={rules.url}>
        Read the rules you have
      </a>
    </section>
  );
}

/** A showcase of what shipped, for people who were not there. */
function Tell({ s, run, busy }: Omit<Part, 'm'> & { readonly s: NonNullable<ReviewPage['showcase']> }) {
  const ask = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const who = String(new FormData(e.currentTarget).get('who') ?? '').trim();
    void run('Asking for it', async () => void (await send('POST', `${item(s.item)}/showcase`, { ask: who })));
  };
  return (
    <section className="aar-nx">
      <b>Tell people about it</b>
      <p>{s.page ? 'It has a showcase, one page for people who were not here.' : 'A showcase is one page for people who were not here.'}</p>
      {s.asked ? (
        <div className="aar-ok" role="status">
          <Icon name="clock" size={14} />
          <span>
            Being written{s.asked.for ? <> for <b>{s.asked.for}</b></> : null}. It shows here when it is ready.
          </span>
        </div>
      ) : s.makes ? (
        <form className="aar-fld" onSubmit={ask}>
          <input name="who" aria-label="Who the showcase is for" maxLength={240} placeholder="Who is it for?" />
          <button type="submit" className="btn" disabled={busy !== undefined}>
            Make {s.page ? 'another' : 'one'}
          </button>
        </form>
      ) : null}
      {s.page ? (
        <a className="aar-k" href={s.page}>
          Read the showcase
        </a>
      ) : null}
    </section>
  );
}

/** A list this long shows whole; a longer one shows FEW, and says how many there are. */
const WHOLE = 8;
const FEW = 6;

/** What is left of the epics this sprint worked on. */
function Left({ r, left, run, busy }: Omit<Part, 'm'> & { readonly r: ReviewPage; readonly left: readonly ReviewLeft[] }) {
  const [all, setAll] = useState(false);
  const solo = r.epics.length === 1 ? r.epics[0] : undefined;
  const shown = all || left.length <= WHOLE ? left : left.slice(0, FEW);
  return (
    <section className="aar-nx">
      <b>Finish what is left</b>
      {solo?.epic && solo.parts ? (
        <p>
          {solo.epic.title} has {solo.parts.done} of {solo.parts.of} parts done.
        </p>
      ) : null}
      {shown.map((x) => (
        <StartRow key={x.key} x={x} run={run} busy={busy}>
          {(act, ask) => (
            <>
              <div className="aar-row">
                <a href={x.url}>{x.title}</a>
                {act}
              </div>
              {ask}
            </>
          )}
        </StartRow>
      ))}
      {shown.length < left.length ? (
        <button type="button" className="aar-k" onClick={() => setAll(true)}>
          See all {left.length}
        </button>
      ) : null}
    </section>
  );
}

/** One piece of work still to do, and its Start: what to know first opens under it, as on every list. */
export function StartRow({ x, run, busy, children }: Omit<Part, 'm'> & { readonly x: ReviewLeft; readonly children: (act: ReactNode, ask: ReactNode) => ReactNode }) {
  const w = useWrite();
  const started = useStarted();
  const [asked, setAsked] = useState<StartAnswer | undefined>(undefined);
  const [going, setGoing] = useState(false);
  const start = (): void =>
    void run(`Starting ${x.title}`, async () => {
      const a = await readStart(x.key);
      if (!a) throw new Error('No builder takes this kind of work.');
      if (!a.can) throw new Error(a.not ?? 'It cannot start now.');
      if (asksFirst(a)) return setAsked(a);
      if (!(await runFix(w, a.go, () => started(x.key)))) throw new Error('It did not start. Try again.');
      setGoing(true);
      return `${x.title} started.`;
    });
  return children(
    x.going || going ? (
      <small>{x.going ? 'Building' : 'Started'}</small>
    ) : (
      <button type="button" className="btn s" aria-label={asked ? undefined : `Start ${x.title}`} aria-expanded={asked !== undefined} disabled={busy !== undefined} onClick={() => (asked ? setAsked(undefined) : start())}>
        {asked ? 'Cancel' : 'Start'}
      </button>
    ),
    asked ? <StartAsk a={asked} close={() => setAsked(undefined)} /> : null,
  );
}
