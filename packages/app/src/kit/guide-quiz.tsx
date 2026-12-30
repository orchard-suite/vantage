/**
 * The questions of a guide (VAN-5102; hub's guide/quiz.ts draws and checks
 * them): the ones a page asks at its end, and the quiz that ends a part.
 * Which answer is right is not here until the reader picks one. A wrong
 * pick costs nothing: it says why, and the question waits for another.
 */
import { useState, type ReactNode } from 'react';
import type { Answered, Asked, QuizEnd, QuizView } from '../../../hub/src/guide/quiz.ts';
import type { GuideQuiz } from '../../../hub/src/web/guide-model.ts';
import { send } from '../lib/api.ts';
import { BadgeButton } from './badge-parts.tsx';
import { Icon } from './icon.tsx';
import { BarTitle } from './marks.tsx';

type Answer = (question: string, choice: string) => Promise<Answered>;

/** One question and its answers. `once` takes one answer and shows nothing more to press; without it a wrong one leaves the rest open. */
function Question({ q, answer, once, had, next }: { readonly q: Asked; readonly answer: Answer; readonly once?: boolean; readonly had?: boolean; readonly next?: ReactNode }) {
  const [picked, setPicked] = useState<Readonly<Record<string, boolean>>>({});
  const [told, setTold] = useState<Answered | undefined>();
  const [failed, setFailed] = useState<string>();
  const [busy, setBusy] = useState(false);
  const done = told?.right === true || (once === true && told !== undefined);
  const pick = (choice: string): void => {
    if (busy || done || picked[choice] !== undefined) return;
    setBusy(true);
    setFailed(undefined);
    answer(q.id, choice)
      .then((a) => {
        setPicked((was) => ({ ...was, [choice]: a.right }));
        setTold(a);
      })
      .catch((e: unknown) => setFailed(e instanceof Error ? e.message : 'That did not go through. Pick it again.'))
      .finally(() => setBusy(false));
  };
  return (
    <div className="gq-q">
      <p className="gq-ask">
        {q.ask}
        {had && !told ? (
          <span className="gq-had">
            <Icon name="check" size={13} />
            You have this right
          </span>
        ) : null}
      </p>
      <div className="gq-choices" role="group" aria-label={q.ask}>
        {q.choices.map((c) => {
          const was = picked[c];
          return (
            <button key={c} type="button" className={was === undefined ? undefined : was ? 'ok' : 'no'} disabled={done || was !== undefined} onClick={() => pick(c)}>
              {was === undefined ? <i aria-hidden="true" /> : <Icon name={was ? 'check' : 'close'} size={14} />}
              <span>{c}</span>
              {was === undefined ? null : <span className="sr-only">{was ? ', right' : ', not this one'}</span>}
            </button>
          );
        })}
      </div>
      <div className="gq-why" aria-live="polite">
        {told ? (
          <p>
            <b>{told.right ? 'That is it.' : 'Not that one.'}</b> {told.why} {once ? null : <a href={told.href}>Read that part again</a>}
          </p>
        ) : null}
        {failed ? <p className="bad">{failed}</p> : null}
        {done ? next : null}
      </div>
    </div>
  );
}

/** What a page asks at its end, one question at a time. */
export function PageCheck({ guide, page, check }: { readonly guide: string; readonly page: string; readonly check: { readonly questions: readonly Asked[]; readonly right: readonly string[] } }) {
  const [right, setRight] = useState<ReadonlySet<string>>(() => new Set(check.right));
  const [at, setAt] = useState(() => Math.max(0, check.questions.findIndex((q) => !check.right.includes(q.id))));
  const q = check.questions[at];
  if (!q) return null;
  const all = check.questions.length;
  const answer: Answer = async (question, choice) => {
    const a = await send<Answered>('POST', '/api/v1/help/answers', { guide, page, question, choice });
    if (a.right) setRight((was) => new Set([...was, question]));
    return a;
  };
  return (
    <section className="gq" aria-label="Check what you know">
      <header>
        <h2>Check what you know</h2>
        <div className="gq-dots" role="group" aria-label="The questions of this page">
          {check.questions.map((x, i) => (
            <button key={x.id} type="button" className={`${i === at ? 'on' : ''}${right.has(x.id) ? ' ok' : ''}`} aria-label={`Question ${i + 1} of ${all}${right.has(x.id) ? ', right' : ''}`} aria-pressed={i === at} onClick={() => setAt(i)}>
              {right.has(x.id) ? <Icon name="check" size={11} /> : i + 1}
            </button>
          ))}
        </div>
      </header>
      <Question
        key={q.id}
        q={q}
        had={right.has(q.id)}
        answer={answer}
        next={
          at + 1 < all ? (
            <button type="button" className="btn" onClick={() => setAt(at + 1)}>
              Next question
            </button>
          ) : right.size === all ? (
            <p className="gq-all">
              <Icon name="check" size={14} />
              You have all {all} right.
            </p>
          ) : null
        }
      />
    </section>
  );
}

/** The way to the quiz that ends a part, on the part's last page and on the guide's home. */
export const QuizLink = ({ quiz: q }: { readonly quiz: GuideQuiz }) => (
  <a className="gq-link" href={q.href}>
    <Icon name={q.passed ? 'check' : 'help'} size={16} />
    <span>
      <b>{q.title === 'The words' ? 'Match the words' : `The ${q.title} quiz`}</b>
      <small>{q.passed ? 'You passed it. Take it again any time.' : 'Up to ten questions. A wrong answer costs nothing.'}</small>
    </span>
    <Icon name="right" size={16} />
  </a>
);

const COUNTS = ['None', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const word = (n: number): string => COUNTS[n] ?? String(n);

/** How a quiz went: what was right is kept, and what was not comes back when the reader asks. */
function End({ end, home, again }: { readonly end: QuizEnd; readonly home: string; readonly again: () => void }) {
  const wrong = end.of - end.right;
  const { read, of } = end.pages;
  return (
    <section className="gq-end">
      <h2>{end.passed ? `All ${end.of} right.` : `${end.right} of ${end.of} right. ${word(wrong)} to look at again.`}</h2>
      {end.look.map((x) => (
        <a key={`${x.page} ${x.ask}`} href={x.href}>
          <Icon name="book" size={16} />
          <span>
            <b>{x.ask}</b>
            <small>{x.title}</small>
          </span>
        </a>
      ))}
      {end.badge ? (
        <div className="gq-badge">
          <BadgeButton art={end.badge} size={60} />
          <span>
            <b>{end.badge.name}</b>
            <small>{end.badge.does}</small>
            <small>{end.badge.level ? 'It is yours.' : `${read} of ${of} pages read. ${end.right} of ${end.of} right.`}</small>
          </span>
        </div>
      ) : null}
      {end.passed ? <p>{read < of ? `You passed. You have read ${read} of its ${of} pages: read the rest to finish this part.` : of ? 'You passed, and you have read every page of it.' : 'You passed.'}</p> : <p>You keep the {word(end.right).toLowerCase()}. The {wrong === 1 ? 'other comes' : `${word(wrong).toLowerCase()} come`} back with new words, as soon as you want.</p>}
      <div className="gq-acts">
        {end.passed ? null : (
          <button type="button" className="btn primary" onClick={again}>
            {wrong === 1 ? 'Try the one' : `Try the ${word(wrong).toLowerCase()}`}
          </button>
        )}
        <a className="btn" href={home}>
          {end.passed ? 'Back to the guide' : 'Later'}
        </a>
      </div>
    </section>
  );
}

/** A quiz, from its start to how it went. */
export function QuizPage({ guide, home, quiz }: { readonly guide: string; readonly home: string; readonly quiz: GuideQuiz }) {
  const [run, setRun] = useState<QuizView>();
  const [at, setAt] = useState(0);
  const [end, setEnd] = useState<QuizEnd>();
  const [held, setHeld] = useState<QuizEnd>();
  const [failed, setFailed] = useState<string>();
  const words = quiz.id === 'words';
  const open = (ask: Promise<QuizView>): void =>
    void ask
      .then((v) => {
        setRun(v);
        setAt(0);
        setEnd(undefined);
        setHeld(undefined);
      })
      .catch((e: unknown) => setFailed(e instanceof Error ? e.message : 'The quiz did not open. Try again.'));
  const answer: Answer = async (question, choice) => {
    const a = await send<Answered>('POST', `/api/v1/help/quizzes/${run!.id}/answers`, { guide, question, choice });
    if (a.end) setHeld(a.end);
    return a;
  };
  const q = run?.questions[at];
  return (
    <div className="gq-page">
      <p className="g-kick">
        <a href={home}>The guide</a>
      </p>
      <BarTitle title={words ? 'Match the words' : `The ${quiz.title} quiz`} />
      {end ? (
        <End end={end} home={home} again={() => open(send<QuizView>('POST', `/api/v1/help/quizzes/${run!.id}/again`, { guide }))} />
      ) : q ? (
        <section className="gq" aria-label={`Question ${at + 1} of ${run!.questions.length}`}>
          <header>
            <h2>
              {at + 1} of {run!.questions.length}
            </h2>
            <progress max={run!.questions.length} value={at + (held ? 1 : 0)} aria-label="How far you are" />
          </header>
          <Question
            key={`${run!.id} ${q.id}`}
            q={q}
            once
            answer={answer}
            next={
              <button type="button" className="btn primary" onClick={() => (held ? setEnd(held) : setAt(at + 1))}>
                {at + 1 < run!.questions.length ? 'Next' : 'See how it went'}
              </button>
            }
          />
        </section>
      ) : (
        <section className="gq-end">
          <p>{words ? 'Ten words that Vantage uses. Pick what each one means.' : 'Up to ten questions, drawn from the pages of this part.'} A wrong answer costs nothing, and every try draws new questions.</p>
          <div className="gq-acts">
            <button type="button" className="btn primary" onClick={() => open(send<QuizView>('POST', '/api/v1/help/quizzes', { guide, quiz: quiz.id }))}>
              Start
            </button>
          </div>
        </section>
      )}
      {failed ? <p className="bad">{failed}</p> : null}
    </div>
  );
}
