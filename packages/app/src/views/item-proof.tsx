/**
 * Find proof (VAN-3207): the hub reads the reader's own mail and Teams for
 * the messages that best show the item done, and the one they pick is
 * linked as its proof, which closes it or certifies it.
 */
import { useEffect, useState } from 'react';
import { get } from '../lib/api.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import type { Found } from '../../../hub/src/tracking/message-find.ts';

type Asked = { readonly at: 'idle' } | { readonly at: 'reading' } | { readonly at: 'read'; readonly found: Found } | { readonly at: 'failed'; readonly why: string };

export function FindProof({ url, api, lead = false, go = false }: { readonly url: string; readonly api: string; readonly lead?: boolean; /** Opened from the card's menu: it reads at once. */ readonly go?: boolean }) {
  const [asked, setAsked] = useState<Asked>({ at: 'idle' });
  const w = useWrite();
  const look = (): void => {
    setAsked({ at: 'reading' });
    get<Found>(url).then(
      (found) => setAsked({ at: 'read', found }),
      (e: unknown) => setAsked({ at: 'failed', why: e instanceof Error ? e.message : 'Your mail and Teams could not be read just now.' }),
    );
  };
  useEffect(() => {
    if (go) look();
  }, [go]);
  const open = asked.at !== 'idle';
  return (
    <div className="ip">
      <button type="button" className={lead ? 'btn primary' : 'btn'} aria-expanded={open} disabled={asked.at === 'reading'} onClick={open && asked.at !== 'reading' ? () => setAsked({ at: 'idle' }) : look}>
        <Icon name="search" size={14} />
        {asked.at === 'reading' ? 'Reading your mail and Teams' : 'Find proof in mail and Teams'}
      </button>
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
                          <a href={m.href} target="_blank" rel="noreferrer">
                            Open it
                          </a>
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
