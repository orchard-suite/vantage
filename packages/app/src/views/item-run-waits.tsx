/**
 * What an item's run holds for the reader in its own conversation, on the
 * item's card (ORC-0069 point 6): each act that waits for their Send, the
 * question it stopped on, or its plan. Every answer goes to the run's
 * conversation, as it does when it is answered there, so its page, the
 * panel in the chat that started it, and its conversation show one answer.
 * A secret is typed only in the conversation, which the card's button opens.
 */
import { useState, type FormEvent } from 'react';
import { SPROUT_API, type ActOutcome, type Answer, type Ask, type HeldAct, type Question } from '../../../hub/src/sprout/contract.ts';
import type { RunWaits } from '../../../hub/src/sprout/run-waits.ts';
import { ChatMarkdown } from '../chat/markdown/chat-markdown.tsx';
import { AskWords } from './ask-words.tsx';
import { HeldActCard } from '../chat/timeline/held-act-row.tsx';
import { WriteError } from '../kit/controls.tsx';
import { useActs } from '../lib/acts.tsx';
import { send } from '../lib/api.ts';
import { useWrite } from '../lib/write.ts';
import { askAt } from '../lib/anchor.ts';

const sendPath = (conversation: string): string => `${SPROUT_API}/${encodeURIComponent(conversation)}/send`;

interface Sent {
  readonly id: string;
  readonly body: HeldAct;
  readonly settled: { readonly outcome: ActOutcome; readonly text: string };
}

export function RunWaitsCards({ waits }: { readonly waits: RunWaits | undefined }) {
  const { refresh } = useActs();
  // One the reader answered here says how it went, though the item no longer holds it.
  const [sent, setSent] = useState<readonly Sent[]>([]);
  const open = (waits?.sends ?? []).filter((a) => !sent.some((s) => s.id === a.id));
  const ask = waits?.ask;
  const asks = ask && ask.body.kind !== 'secret' ? ask : undefined;
  if (!sent.length && !open.length && !asks) return null;
  const onAct = async (id: string, go: boolean): Promise<void> => {
    const act = open.find((a) => a.id === id);
    if (!waits || !act) return;
    const settled = await send<Sent['settled']>('POST', sendPath(waits.conversation), { type: 'act', act: id, send: go });
    setSent((was) => [...was, { id, body: act.body, settled }]);
    await refresh();
  };
  const onVoice = async (id: string, to: string): Promise<void> => {
    if (!waits) return;
    await send('POST', sendPath(waits.conversation), { type: 'voice', act: id, to });
    await refresh();
  };
  return (
    <div className="nw-held">
      {sent.map((s) => (
        <HeldActCard key={s.id} id={s.id} body={s.body} settled={s.settled} onAct={null} />
      ))}
      {open.map((a) => (
        <div key={a.id} {...askAt(a.id)}>
          <HeldActCard id={a.id} body={a.body} onAct={onAct} onVoice={onVoice} />
        </div>
      ))}
      {waits && asks ? <RunAsk key={asks.id} conversation={waits.conversation} id={asks.id} ask={asks.body} /> : null}
    </div>
  );
}

function RunAsk({ conversation, id, ask }: { readonly conversation: string; readonly id: string; readonly ask: Ask }) {
  const w = useWrite({ once: true });
  const answer = (a: Answer): void => void w.run('POST', sendPath(conversation), { type: 'answer', ask: id, answer: a });
  if (ask.kind === 'secret') return null;
  return (
    <div {...askAt(id)}>
      {ask.kind === 'plan' ? <PlanAsk id={id} plan={ask.plan} busy={w.busy} answer={answer} /> : <Questions id={id} questions={ask.questions} busy={w.busy} answer={answer} />}
      <WriteError text={w.error} />
    </div>
  );
}

function PlanAsk({ id, plan, busy, answer }: { readonly id: string; readonly plan: string; readonly busy: boolean; readonly answer: (a: Answer) => void }) {
  const [note, setNote] = useState('');
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (note.trim()) answer({ allow: false, note: note.trim() });
  };
  return (
    <form className="iq-short" onSubmit={submit}>
      <div className="nw-plan">
        <ChatMarkdown text={plan} />
      </div>
      <label className="sr-only" htmlFor={`rw-${id}`}>
        What should change in the plan
      </label>
      <textarea className="field" id={`rw-${id}`} rows={2} maxLength={4000} placeholder="Or say what should change" value={note} onChange={(e) => setNote(e.currentTarget.value)} />
      <div className="iq-go">
        <button type="button" className="btn primary" disabled={busy || note.trim() !== ''} onClick={() => answer({ allow: true })}>
          Approve the plan
        </button>
        <button className="btn" disabled={busy || !note.trim()}>
          Ask for the change
        </button>
      </div>
    </form>
  );
}

interface Draft {
  readonly picks: readonly string[];
  readonly words: string;
}
const EMPTY: Draft = { picks: [], words: '' };
const said = (d: Draft | undefined): string => d?.words.trim() || (d?.picks.join(', ') ?? '');

/** The questions, all at once. One question with one pick is answered by the press; any other goes with Send. */
function Questions({ id, questions, busy, answer }: { readonly id: string; readonly questions: readonly Question[]; readonly busy: boolean; readonly answer: (a: Answer) => void }) {
  const [drafts, setDrafts] = useState<Readonly<Record<string, Draft>>>({});
  const go = (now: Readonly<Record<string, Draft>>): void => answer({ answers: Object.fromEntries(questions.map((q) => [q.question, said(now[q.question])])) });
  const whole = questions.every((q) => said(drafts[q.question]));
  const pick = (q: Question, label: string): void => {
    const was = drafts[q.question] ?? EMPTY;
    const picks = q.multiSelect ? (was.picks.includes(label) ? was.picks.filter((x) => x !== label) : [...was.picks, label]) : [label];
    const now = { ...drafts, [q.question]: { picks, words: '' } };
    setDrafts(now);
    if (questions.length === 1 && !q.multiSelect) go(now);
  };
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (whole) go(drafts);
  };
  return (
    <form className="iq-short" onSubmit={submit}>
      {questions.map((q, i) => (
        <div key={q.question} className="iq-short" role="group" aria-label={q.question}>
          <div className="iq-text">
            <AskWords text={q.question} />
          </div>
          <div className="iq-opts">
            {q.options.map((o) => (
              <button key={o.label} type="button" className="iq-opt" disabled={busy} aria-pressed={!drafts[q.question]?.words && !!drafts[q.question]?.picks.includes(o.label)} onClick={() => pick(q, o.label)}>
                <b>{o.label}</b>
                {o.description && o.description !== o.label ? <span className="iq-line">{o.description}</span> : null}
              </button>
            ))}
          </div>
          <label className="sr-only" htmlFor={`rw-${id}-${i}`}>
            Your answer, in your words
          </label>
          <textarea className="field" id={`rw-${id}-${i}`} rows={1} maxLength={4000} placeholder="Or answer in your words" value={drafts[q.question]?.words ?? ''} onChange={(e) => { const words = e.currentTarget.value; setDrafts((d) => ({ ...d, [q.question]: { picks: d[q.question]?.picks ?? [], words } })); }} />
        </div>
      ))}
      <div className="iq-go">
        <button className="btn primary" disabled={busy || !whole}>
          Send
        </button>
      </div>
    </form>
  );
}
