/**
 * The box that writes on a request (VAN-3155 point 10). Whoever works it
 * says each time who the note is for, by the button they press: neither
 * comes first and neither is picked for them. Its asker has one button,
 * since what they write there is public. Files go up first and the note
 * names them, so a file is read by whoever reads its note.
 */
import { useRef, useState, type FormEvent } from 'react';
import { sendBytes } from '../lib/api.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';

/** How many files one note takes, as the hub holds it. */
const MOST = 10;

export function ReplyForm({ api, notes, reach }: { readonly api: string; readonly notes: 'asks' | 'own'; readonly reach?: string | undefined }) {
  const w = useWrite();
  const [files, setFiles] = useState<readonly File[]>([]);
  const [busy, setBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  // A file that went up is not sent again when the note itself is refused.
  const up = useRef(new Map<File, string>());
  const submit = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    const form = e.currentTarget;
    const by = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const text = String(new FormData(form).get('text') ?? '');
    const audience = notes === 'own' ? undefined : by?.value;
    if (notes === 'asks' && !audience) return;
    setBusy(true);
    try {
      for (const f of files) {
        if (up.current.has(f)) continue;
        const a = await sendBytes<{ file?: string }>(`${api}/files?name=${encodeURIComponent(f.name)}`, f, f.type || undefined);
        if (a.file) up.current.set(f, a.file);
      }
      const ids = files.flatMap((f) => up.current.get(f) ?? []);
      if (await w.run('POST', `${api}/notes`, { text, ...(audience ? { audience } : {}), ...(ids.length ? { files: ids } : {}) })) {
        form.reset();
        setFiles([]);
        up.current.clear();
      }
    } catch (x) {
      w.fail(x instanceof Error ? x.message : 'The file did not go up. Try again.');
    } finally {
      setBusy(false);
    }
  };
  const off = busy || w.busy;
  const words = notes === 'own' ? 'Write to the people who work on it' : 'Write a note';
  return (
    <form className="work-note item-say rp" onSubmit={(e) => void submit(e)}>
      <label className="sr-only" htmlFor="work-reply">
        {words}
      </label>
      <textarea className="field" id="work-reply" name="text" rows={3} maxLength={4000} placeholder={words} required {...(reach ? { 'aria-describedby': 'work-reply-reach' } : {})} />
      {files.length ? (
        <ul className="rp-files" aria-label="Files on this note">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`}>
              {f.name}
              <button type="button" className="ib" aria-label={`Leave out ${f.name}`} disabled={off} onClick={() => setFiles(files.filter((x) => x !== f))}>
                <Icon name="close" size={12} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="rp-acts">
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            setFiles([...files, ...(e.currentTarget.files ?? [])].slice(0, MOST));
            e.currentTarget.value = '';
          }}
        />
        <button type="button" className="btn sm ghost" disabled={off || files.length >= MOST} onClick={() => picker.current?.click()}>
          Add files
        </button>
        {notes === 'own' ? (
          <button className="btn sm primary" disabled={off}>
            Send
          </button>
        ) : (
          <>
            <button className="btn sm" name="audience" value="team" disabled={off}>
              Note for the team
            </button>
            <button className="btn sm" name="audience" value="public" disabled={off}>
              Reply to the asker
            </button>
          </>
        )}
      </div>
      {reach ? (
        <p className="work-note-reach" id="work-reply-reach">
          {reach}
        </p>
      ) : null}
      <WriteError text={w.error} />
    </form>
  );
}
