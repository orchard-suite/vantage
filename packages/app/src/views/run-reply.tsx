/**
 * The box an agent's panel opens with when it stopped on its reader with
 * work still in its hands and asked nothing (VANW-7700): they say what it
 * does next, and the same conversation goes on. Once sent, the box says
 * what was sent. When nothing reaches the agent it says why, with no box.
 */
import { useId, useState, type FormEvent } from 'react';
import type { Reply } from '../../../hub/src/floor/reply.ts';
import { shortWhen, STEER_MAX } from '../../../hub/src/floor/words.ts';
import { whenText } from '../../../hub/src/day.ts';
import { WriteError } from '../kit/controls.tsx';
import { Time } from '../kit/time.tsx';
import { useWrite } from '../lib/write.ts';

const At = ({ at }: { readonly at: string }) => (
  <Time at={at} title={whenText(at)}>
    {shortWhen(at)}
  </Time>
);

export function ReplyBox({ run, r }: { readonly run: string; readonly r: Reply }) {
  const w = useWrite();
  const id = useId();
  const [text, setText] = useState('');
  const send = (e: FormEvent): void => {
    e.preventDefault();
    if (text.trim()) void w.run('POST', `/api/v1/runs/${encodeURIComponent(run)}/reply`, { text: text.trim() });
  };
  const stands = r.holds ? `It still holds ${r.holds} and asked you nothing.` : 'It has not finished what it was handed, and asked you nothing.';
  if (r.sent)
    return (
      <section className="rn-box ended" aria-labelledby={id} role="status">
        <h2 id={id}>Sent to the agent</h2>
        <p>{`"${r.sent}"`}</p>
        <p className="fl-note">It goes on in the same conversation, in a few seconds.</p>
      </section>
    );
  if (r.why)
    return (
      <section className="rn-box ended" aria-labelledby={id}>
        <h2 id={id}>It stopped before it finished</h2>
        <p>{stands}</p>
        <p className="fl-note">{`You cannot write to it from here: ${r.why}. ${r.holds ? `Stop it, then press Start on ${r.holds} to give the work to a new agent.` : 'Press Start on its item to give the work to a new agent.'}`}</p>
      </section>
    );
  return (
    <form className="rn-box ended" aria-labelledby={id} onSubmit={send}>
      <h2 id={id}>It stopped before it finished</h2>
      <p>{`${stands} Tell it what to do next, and it goes on in the same conversation.`}</p>
      {r.missed ? (
        <p className="fl-note">
          Last: your message at <At at={r.missed} /> did not reach it.
        </p>
      ) : r.last ? (
        <p className="fl-note">
          {`Last: ${r.last.what}, `}
          <At at={r.last.at} />
        </p>
      ) : null}
      <textarea className="field" rows={3} maxLength={STEER_MAX} aria-label="Message to the agent" placeholder="Message to the agent" required value={text} onChange={(e) => setText(e.target.value)} />
      <div className="iq-foot">
        <button className="btn primary sm" disabled={w.busy}>
          Send
        </button>
      </div>
      <WriteError text={w.error} />
    </form>
  );
}
