/**
 * A kind's saved versions on its flow page (VAN-3179 point 6): an author
 * puts any one back, and it saves as the newest version through the same
 * checks a save passes, so one that would strand items or break a board
 * or a saved query is refused with the hub's own words.
 */
import type { FlowVersions as Model } from '../../../hub/src/web/flow-page.ts';
import { WriteError } from '../kit/controls.tsx';
import { useWrite } from '../lib/write.ts';
import { PersonName } from '../kit/marks.tsx';

export function FlowVersions({ m }: { readonly m: Model }) {
  const w = useWrite();
  const putBack = (id: string, when: string): void => {
    if (!window.confirm(`Put back the version saved ${when}? It saves as the newest version; the one here now stays in the history.`)) return;
    void w.run('POST', `/api/v1/documents/${encodeURIComponent(m.document)}/restore`, { version: id, expectedVersion: m.head });
  };
  return (
    <section className="fl-versions" aria-labelledby="fl-versions-h">
      <h2 id="fl-versions-h">Saved versions</h2>
      <WriteError text={w.error} />
      <ol>
        {m.list.map((v) => (
          <li key={v.id}>
            <span title={v.at}>{v.when}</span>
            <div>
              {v.message || 'Saved'} <span>
                by <PersonName who={v.by} />
              </span>
            </div>
            {v.id === m.head ? (
              <span>In use now</span>
            ) : (
              <button className="btn sm" type="button" disabled={w.busy} onClick={() => putBack(v.id, v.when)}>
                Put back
              </button>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
