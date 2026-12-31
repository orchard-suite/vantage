/**
 * Find proof (VAN-3207): the hub reads the reader's own mail and Teams for
 * the messages that best show the item done, and the one they pick is
 * linked as its proof, which closes it or certifies it.
 */
import { useEffect, useState } from 'react';
import { WebLink } from '../kit/web-link.tsx';
import { get } from '../lib/api.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import type { Found } from '../../../hub/src/tracking/message-find.ts';

type Asked = { readonly at: 'reading' } | { readonly at: 'read'; readonly found: Found } | { readonly at: 'failed'; readonly why: string };

/** What the hub found, read once when the card opens it: each message with the press that names it the proof. */
export function ProofSheet({ url, api }: { readonly url: string; readonly api: string }) {
  const [asked, setAsked] = useState<Asked>({ at: 'reading' });
  const w = useWrite();
  useEffect(() => {
    let live = true;
    get<Found>(url).then(
      (found) => live && setAsked({ at: 'read', found }),
      (e: unknown) => live && setAsked({ at: 'failed', why: e instanceof Error ? e.message : 'Your mail and Teams could not be read just now.' }),
    );
    return () => {
      live = false;
    };
  }, [url]);
  return (
    <div className="ip" role="status">
      {asked.at === 'reading' ? <p className="ip-none">Reading your mail and Teams</p> : null}
      {asked.at === 'failed' ? <p className="ip-none">{asked.why}</p> : null}
      {asked.at === 'read' ? (
        <div className="ip-sheet">
          {asked.found.candidates.length ? (
            <ul className="ip-list">
              {asked.found.candidates.map((m) => (
                <li key={m.target} className="ip-row">
                  <div className="ip-text">
                    <p className="ip-title">
                      {m.dir === 'out' ? 'You wrote' : 'You got'}
                      {m.who.length ? ` ${m.dir === 'out' ? 'to' : 'from'} ${m.who.slice(0, 3).join(', ')}` : ''}: <b>{m.title}</b>
                    </p>
                    <p className="ip-meta">
                      {m.when}
                      {m.href ? (
                        <>
                          {' · '}
                          <WebLink href={m.href}>
                            Open it
                          </WebLink>
                        </>
                      ) : null}
                    </p>
                    {m.preview ? <p className="ip-preview">{m.preview}</p> : null}
                  </div>
                  <button type="button" className="btn sm primary" disabled={w.busy} onClick={() => void w.run('POST', `${api}/links`, { rel: 'proof', target: m.target })}>
                    This proves it
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="ip-none">{asked.found.gap ?? 'Nothing in your mail or Teams since it was filed looks like its proof.'}</p>
          )}
          {asked.found.candidates.length && asked.found.gap ? <p className="ip-none">{asked.found.gap}</p> : null}
          <WriteError text={w.error} />
        </div>
      ) : null}
    </div>
  );
}
