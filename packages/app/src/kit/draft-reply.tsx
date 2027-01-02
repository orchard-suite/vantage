/**
 * What a person does with a draft reply (VAN-3163 point 4): send it as it
 * reads, change its words first, or throw it away. Nothing of it reaches
 * whoever asked before Send. One that waits for its approvers says whom,
 * and has no Send until each said yes. The notes of a request and a desk's
 * ticket draw the same one.
 */
import { useState } from 'react';
import type { DraftReply } from '../../../hub/src/web/notes-model.ts';
import { useActs } from '../lib/acts.tsx';
import { useWrite } from '../lib/write.ts';
import { WriteError } from './controls.tsx';
import { EditBox, LineBox, type NotePlace } from './note-box.tsx';

export function DraftActs({ at, id, d }: { readonly at: NotePlace; /** The note's id. */ readonly id: string; readonly d: DraftReply }) {
  const w = useWrite();
  const { say, refresh } = useActs();
  const [doing, setDoing] = useState<'edit' | 'drop'>();
  const done = (): void => setDoing(undefined);
  const note = `${at.api}/notes/${encodeURIComponent(id)}`;
  const send = (): void =>
    void w.run('POST', `${note}/send`, { text: d.words }, async () => {
      say('Sent.');
      await (at.after ?? refresh)();
    });
  return (
    <div className="dr">
      {d.waits ? <p>{d.waits}</p> : null}
      {doing === 'edit' ? <EditBox at={at} call={['PATCH', note]} id={id} text={d.edit.text} names={d.edit.names} onClose={done} /> : null}
      {doing === 'drop' ? <LineBox after={at.after} draft={`drop:${note}`} label="Why it goes (you can leave this empty)" max={300} need={false} button="Throw it away" callOf={(why) => ['POST', `${note}/retract`, why ? { reason: why } : {}]} onClose={done} /> : null}
      {doing || !d.may ? null : (
        <div className="nt-two">
          {d.waits ? null : (
            <button type="button" className="btn sm primary" disabled={w.busy} onClick={send}>
              Send
            </button>
          )}
          <button type="button" className="btn sm" disabled={w.busy} onClick={() => setDoing('edit')}>
            Change the words
          </button>
          <button type="button" className="btn sm ghost" disabled={w.busy} onClick={() => setDoing('drop')}>
            Throw it away
          </button>
        </div>
      )}
      <WriteError text={w.error} />
    </div>
  );
}
