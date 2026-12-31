/**
 * What an agent asks its reader in the app it runs in, first on its panel
 * (VANW-7789): the same question that is open there, with its own choices.
 * One question is answered here in one press, or in the reader's words, and
 * closes in both places. A card of several questions, a plan, a secret, and
 * a session in a terminal are read here and answered there. A computer that
 * sleeps says so: the answer waits here and goes once it wakes.
 */
import { Fragment, useId, useState, type FormEvent, type ReactNode } from 'react';
import type { RunAsk, RunAsks } from '../../../hub/src/floor/run-ask.ts';
import type { AskedQuestion } from '../../../hub/src/tracking/run-asks.ts';
import { shortWhen, STEER_MAX } from '../../../hub/src/floor/words.ts';
import { whenText } from '../../../hub/src/day.ts';
import { afterSentence, sentenceOf } from '../../../hub/src/tracking/card-box.ts';
import { WriteError } from '../kit/controls.tsx';
import { Time } from '../kit/time.tsx';
import { useWrite } from '../lib/write.ts';
import { ChatMarkdown } from '../chat/markdown/chat-markdown.tsx';

/** The app and the computer it is open on. */
const placeOf = (m: RunAsks): string => `${m.t3 ? 'T3 Code' : 'a terminal'}${m.machine ? ` on ${m.machine}` : ''}`;

/** Where else it is open, and where it is answered. */
export function footOf(m: RunAsks, a: RunAsk): string {
  const place = placeOf(m);
  if (a.plan) return `The same plan is open in ${place}. Read it here, and approve it there.`;
  if (a.questions.length > 1) return `It asks ${a.questions.length} things on one card, open in ${place}. Answer them there, and it closes here.`;
  if (!m.reaches) return `The same question is open in ${place}. Answer it there, and it closes here.`;
  if (m.asleep) return `The same question is open in ${place}, which is asleep. Answer here, and it goes once ${m.machine ?? 'the computer'} wakes.`;
  return `The same question is open in ${place}. Answer in either place, and it closes in both.`;
}

const Words = ({ text }: { readonly text: string }) => (
  <div className="iq-text">
    <ChatMarkdown text={text} lineBreaks />
  </div>
);

/** A question's own words after its sentence, and what each choice means. */
function Asked({ q }: { readonly q: AskedQuestion }) {
  const rest = afterSentence(q.text);
  const says = q.choices.filter((c) => c.line);
  return (
    <>
      {rest ? <Words text={rest} /> : null}
      {says.length ? (
        <ul className="iq-does">
          {says.map((c) => (
            <li key={c.label}>
              <b>{c.label}:</b> {c.line}
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

const nameOf = (q: AskedQuestion): string => sentenceOf(q.text) ?? q.header ?? 'It asks you a question';

/** One question, answered here: a press for a choice, or words. Several picks go together with Send. */
function Answer({ run, id, q }: { readonly run: string; readonly id: string; readonly q: AskedQuestion }) {
  const w = useWrite();
  const [other, setOther] = useState(!q.choices.length);
  const [text, setText] = useState('');
  const [picks, setPicks] = useState<readonly string[]>([]);
  const send = (said: string): void => void w.run('POST', `/api/v1/runs/${encodeURIComponent(run)}/answer`, { question: id, text: said });
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (text.trim()) send(text.trim());
  };
  const press = (label: string): void => (q.multi ? setPicks(picks.includes(label) ? picks.filter((x) => x !== label) : [...picks, label]) : send(label));
  return (
    <>
      <div className="iq-go">
        {q.choices.map((c, i) => (
          <button key={c.label} type="button" className={`btn${i || q.multi ? '' : ' primary'}`} disabled={w.busy} aria-pressed={q.multi ? picks.includes(c.label) : undefined} onClick={() => press(c.label)}>
            {c.label}
          </button>
        ))}
        {q.multi && picks.length ? (
          <button type="button" className="btn primary" disabled={w.busy} onClick={() => send(q.choices.flatMap((c) => (picks.includes(c.label) ? [c.label] : [])).join(', '))}>
            Send
          </button>
        ) : null}
        {q.choices.length ? (
          <button type="button" className="btn" aria-expanded={other} onClick={() => setOther(!other)}>
            Say something else
          </button>
        ) : null}
      </div>
      {other ? (
        <form className="rn-say" onSubmit={submit}>
          <textarea className="field" rows={3} maxLength={STEER_MAX} aria-label="Your answer" placeholder="Your answer, in your own words" required value={text} onChange={(e) => setText(e.target.value)} />
          <button className="btn primary" disabled={w.busy}>
            Send
          </button>
        </form>
      ) : null}
      <WriteError text={w.error} />
    </>
  );
}

/** When it was asked and where else it is open, with the way there. */
const Foot = ({ at, link, children }: { readonly at: string; readonly link?: string | undefined; readonly children: ReactNode }) => (
  <p className="fl-note">
    Asked at{' '}
    <Time at={at} title={whenText(at)}>
      {shortWhen(at)}
    </Time>
    . {children}
    {link ? (
      <>
        <br />
        <a href={link} target="_blank" rel="noreferrer">
          Open in T3 Code
        </a>
      </>
    ) : null}
  </p>
);

function AskBox({ run, m, a, secrets }: { readonly run: string; readonly m: RunAsks; readonly a: RunAsk; readonly secrets: ReactNode }) {
  const id = useId();
  const [one] = a.questions;
  const single = a.questions.length === 1 ? one : undefined;
  return (
    <section className="rn-box rn-ask" aria-labelledby={id}>
      <h2 id={id}>{a.plan ? 'Is this plan right?' : single ? nameOf(single) : `It asks you ${a.questions.length} things`}</h2>
      {a.plan ? (
        <div className="nw-plan">
          <Words text={a.plan} />
        </div>
      ) : null}
      {single ? (
        <Asked q={single} />
      ) : (
        a.questions.map((q, i) => (
          <Fragment key={i}>
            <h3>{nameOf(q)}</h3>
            <Asked q={q} />
            {q.choices.some((c) => !c.line) ? <p className="fl-note">{`Choices: ${q.choices.map((c) => c.label).join(', ')}`}</p> : null}
          </Fragment>
        ))
      )}
      {a.questions.some((q) => q.choices.some((c) => c.preview)) ? <p className="fl-note">Its choices have pictures or code to compare, which T3 Code shows.</p> : null}
      {a.sent ? (
        <p role="status">
          <b>{`Sent: ${a.sent}`}</b>
        </p>
      ) : (
        <>
          {a.missed ? <p className="fl-note">{`Your last answer did not reach it: ${a.missed.replace(/[.\s]+$/, '')}. Try again, or answer it there.`}</p> : null}
          {single && m.reaches ? <Answer key={a.id} run={run} id={a.id} q={single} /> : null}
        </>
      )}
      <Foot at={a.at} link={a.link}>
        {a.sent ? (m.asleep ? `${m.machine ?? 'Its computer'} is asleep. Your answer goes to the agent once it wakes.` : 'Your answer is on its way to the agent. It takes up to half a minute.') : footOf(m, a)}
      </Foot>
      {secrets}
    </section>
  );
}

/** Everything the agent has open in its app, a card each; a secret is a line on the last of them, or a card alone. */
export function RunAskCards({ run, m }: { readonly run: string; readonly m: RunAsks }) {
  const id = useId();
  const t3 = placeOf(m);
  const secrets = m.secrets.map((label) => (
    <p key={label} className="fl-note rn-secret">
      {`It ${m.asks.length ? 'also ' : ''}needs a secret: ${label.replace(/[.\s]+$/, '')}. Type that in ${m.t3 ? 'T3 Code' : 'the terminal'} only. Vantage never sees it.`}
    </p>
  ));
  if (!m.asks.length)
    return (
      <section className="rn-box rn-ask" aria-labelledby={id}>
        <h2 id={id}>It needs a secret from you</h2>
        <Foot at={m.at} link={m.link}>{`It is open in ${t3}.`}</Foot>
        {secrets}
      </section>
    );
  return m.asks.map((a, i) => <AskBox key={a.id} run={run} m={m} a={a} secrets={i === m.asks.length - 1 ? secrets : null} />);
}
