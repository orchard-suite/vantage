/**
 * Send back on a ready plan (VAN-5043): a note to the plan's writer that
 * says what to change. It moves nothing; the item stays in Shaping, and the
 * note names its writer so the hub tells them.
 */
import type { FormEvent } from 'react';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';

/** The Band opens this under its buttons, as it opens a move's note. */
export const SEND_BACK = 'send back';

export function SendBackForm({ api, writer, close }: { readonly api: string; readonly writer: string; readonly close: () => void }) {
  const w = useWrite();
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const text = String(new FormData(e.currentTarget).get('change') ?? '').trim();
    if (!text) return;
    void w.run('POST', `${api}/notes`, { text: `@${writer} ${text}` }).then((ok) => ok && close());
  };
  return (
    <form className="work-move it-note" onSubmit={submit}>
      <label className="sr-only" htmlFor="send-back">
        What should change in the plan
      </label>
      <input className="field" id="send-back" name="change" maxLength={4000} placeholder="What should change in the design" required autoFocus />
      <button className="btn sm primary" disabled={w.busy}>
        Send back to {writer}
      </button>
      <button type="button" className="btn sm ghost" onClick={close}>
        Cancel
      </button>
      <WriteError text={w.error} />
    </form>
  );
}
