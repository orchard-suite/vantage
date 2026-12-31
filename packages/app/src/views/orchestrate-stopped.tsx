/**
 * Started work no builder is at, on At work now (VAN-3211): what stops until
 * the reader acts, the one that frees the most work first, each with the act
 * that frees it, then what waits on anything else. A question opens beside
 * the page; work nobody started goes into the plan it holds up in one press.
 */
import type { AtWorkNow, AtWorkRow, WaitingPlan } from '../../../hub/src/web/orchestrate-page-model.ts';
import { WriteError } from '../kit/controls.tsx';
import { navigate } from '../lib/router.ts';
import { count, sizeWord, typeWord } from './orchestrate-model.ts';
import { Dot, hrefOf, putAll, useOz } from './orchestrate-kit.tsx';
import { useStart } from './start-ask.tsx';

/** Started work no builder is at: what needs the reader, then what waits on anything else. */
export function StoppedWork({ now: { you, waiting }, onAnswer }: { readonly now: AtWorkNow; readonly onAnswer: (href: string) => void }) {
  const { p } = useOz();
  const yours = you.rows.length + (you.more ?? 0);
  const others = waiting.rows.length + (waiting.more ?? 0) + waiting.plans.reduce((t, x) => t + x.n, 0);
  const starts = waiting.plans.some((x) => x.behind) || waiting.rows.some((r) => r.next);
  const itself = others === 1 ? 'Starts by itself' : 'Each starts by itself';
  return (
    <>
      {yours ? (
        <section>
          <h3 className="gh">
            <Dot c="you" />
            <b>Needs you {yours}</b>
            <span>
              Stopped until you {you.rows.every((r) => r.asks) ? 'answer' : 'act'}.{you.rows.length > 1 && you.rows.some((r) => r.frees) ? <span className="wide"> The one that frees the most work is first.</span> : null}
            </span>
          </h3>
          <Lines rows={you.rows} onAnswer={onAnswer} />
          {you.more ? <p className="none pad">{you.more} more need you.</p> : null}
        </section>
      ) : null}
      {others ? (
        <section>
          <h3 className="gh">
            <Dot c="waiting" />
            <b>Waiting {others}</b>
            {starts ? <span>{waiting.plans.some((x) => x.behind) && yours ? `${itself} once the work above it is done` : itself}</span> : null}
          </h3>
          <Lines rows={waiting.rows} />
          {waiting.more ? <p className="none pad">{waiting.more} more started and waiting.</p> : null}
          {waiting.plans.map((x) => (
            <p key={x.key} className="none pad">
              {x.n} {waiting.rows.length ? 'more ' : ''}
              {x.n === 1 ? 'waits' : 'wait'} in{' '}
              <a className="olink" href={hrefOf(p, { at: x.key })}>
                {x.title}
              </a>
              <Behind x={x} />.
            </p>
          ))}
        </section>
      ) : null}
    </>
  );
}

/** The most ends a plan's line names before it counts the rest. */
const NAMED = 3;

/** What a plan's waiting work is behind, the one that holds the most first. */
function Behind({ x }: { readonly x: WaitingPlan }) {
  if (!x.behind) return null;
  const named = x.behind.slice(0, NAMED);
  const rest = x.n - named.reduce((t, b) => t + b.n, 0);
  return (
    <>
      :{' '}
      {named.map((b, i) => (
        <span key={b.key}>
          {i ? (i === named.length - 1 && !rest ? ', and ' : ', ') : ''}
          {b.n} {i ? 'more ' : ''}behind{' '}
          <a href={b.href}>{b.key}</a>
        </span>
      ))}
      {rest ? `, and ${rest} more behind other work` : ''}
    </>
  );
}

/** Started work, a row each. `onAnswer` opens a question beside the page: in the panel of the agent that asked it, else on its item. */
export function Lines({ rows, onAnswer }: { readonly rows: readonly AtWorkRow[]; readonly onAnswer?: (href: string) => void }) {
  return rows.map((r, i) => (r.start ? <ToStart key={r.key} r={r} n={i + 1} /> : <Line key={r.key} r={r} n={i + 1} act={onAnswer ? <Act r={r} onAnswer={onAnswer} /> : null} />));
}

function Line({ r, n, act }: { readonly r: AtWorkRow; readonly n: number; readonly act: React.ReactNode }) {
  return (
    <div className="row">
      <span className="n">{n}</span>
      <a className="k" href={r.href}>
        {r.key}
      </a>
      <span className="t">
        <a href={r.href}>{r.title}</a>
        <Under r={r} />
      </span>
      <span className={`m${r.next ? ' nxt' : ''}${act ? ' you act' : ''}`}>
        {r.says}
        {act}
      </span>
      <span className="m el">{typeWord(r.type)}</span>
      <span className="sz" title={sizeWord(r.size)}>
        {r.size}
      </span>
    </div>
  );
}

/** Why the row is here: nobody started it and what it holds up, or what it asks and whose work it is. */
function Under({ r }: { readonly r: AtWorkRow }) {
  if (r.idle)
    return (
      <>
        <span className="j">
          {r.idle.aside ? 'It was set aside. Bring it back on its page.' : 'Nobody started it.'}
          {r.idle.plan && !r.idle.aside ? (
            <>
              {' '}
              It is in a plan that is not running<span className="wide">: {r.idle.plan}</span>
              <span className="slim">.</span>
            </>
          ) : null}
        </span>
        {r.holds ? <span className="j">Holds up {r.holds}</span> : null}
      </>
    );
  const from = r.waits ?? (r.plan ? `In ${r.plan}` : r.by ? `Started by ${r.by}` : undefined);
  return (
    <>
      {r.asks ? <span className="j">Asks: {r.asks}</span> : null}
      {from ? <span className={`j${r.asks ? ' wide' : ''}`}>{from}</span> : null}
    </>
  );
}

/** The one act that frees a row. */
function Act({ r, onAnswer }: { readonly r: AtWorkRow; readonly onAnswer: (href: string) => void }) {
  const { run, busy } = useOz();
  const { add } = r;
  // An ask on the Inbox opens there: it is answered beside the reader's other asks.
  const answer = (to: string): void => (to.startsWith('/?') ? navigate(to) : onAnswer(to));
  if (add)
    return (
      <button
        type="button"
        className="btn s"
        disabled={!!busy}
        aria-label={`Add ${r.key} to ${add.title}`}
        onClick={() =>
          void run('Adding', async () => {
            await putAll(add.keys.map((k) => ({ item: k, plan: add.plan, place: { before: add.before } })));
            return `${count(add.keys.length, 'item')} joined ${add.title}. ${add.keys.length === 1 ? 'It starts' : 'They start'} when a builder is free.`;
          })
        }
      >
        Add it to the plan
      </button>
    );
  if (r.asks)
    return (
      <button type="button" className="btn s" aria-label={`Answer ${r.key}`} onClick={() => answer(r.run ?? r.href)}>
        Answer
      </button>
    );
  return r.idle?.aside ? (
    <a className="btn s" href={r.href}>
      Open
    </a>
  ) : null;
}

/** Work nobody started that holds up work in no plan of the reader's: a press starts it, on its own. */
function ToStart({ r, n }: { readonly r: AtWorkRow; readonly n: number }) {
  const { press, busy, error, open, ask } = useStart(r.key);
  return (
    <>
      <Line
        r={r}
        n={n}
        act={
          <button type="button" className="btn s" disabled={busy} aria-label={`${open ? 'Cancel the start of' : 'Start'} ${r.key}`} onClick={() => void press()}>
            {open ? 'Cancel' : 'Start'}
          </button>
        }
      />
      {ask}
      <WriteError text={error} />
    </>
  );
}
