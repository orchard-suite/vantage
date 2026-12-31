/**
 * A space's own layer of Sprout's instructions (ORC-0080 point 7): what
 * an agent reads where its work is in the space, after the layers it is
 * handed and before a person's own; and who builds the space's items.
 * Owners change both, live at once; members read them.
 */
import { useState } from 'react';
import type { SpaceBuildersModel, SpaceSproutModel } from '../../../hub/src/web/space-settings.ts';
import { Row, Sec, useCall } from '../kit/settings.tsx';
import { Time } from '../kit/time.tsx';
import { PersonName } from '../kit/marks.tsx';

/** The builder a start here takes, and the others a person may pick. */
function Builders({ address, owner, b }: { readonly address: string; readonly owner: boolean; readonly b: SpaceBuildersModel }) {
  const { busy, call } = useCall();
  const save = (head: Readonly<Record<string, string | readonly string[] | null>>): void =>
    void call('POST', '/api/v1/text/write', { writes: [{ address, text: `---\n${Object.entries(head).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join('\n')}\n---\n` }], message: 'Who builds here, from the settings' });
  const above = b.takes && !b.own ? b.takes : undefined;
  const rest = b.all.filter((n) => n !== b.takes?.name);
  return (
    <>
      <Row label={owner ? <label htmlFor="sp-builder">Builder</label> : 'Builder'} small={`Who builds an item here when nobody picks one. It reads its own team's instructions and holds its own tools.${above ? ` This one comes from ${above.from}.` : ''}`}>
        {owner ? (
          <select id="sp-builder" className="field" value={b.own ?? ''} disabled={busy} onChange={(e) => save({ builder: e.currentTarget.value || null })}>
            <option value="">{above ? `${above.name} (from above)` : 'The nearest above'}</option>
            {b.all.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        ) : (
          <span>{b.takes?.name ?? 'None'}</span>
        )}
      </Row>
      {rest.length ? (
        <Row label="Others to pick from" small="A person who starts an item here may pick one of these instead.">
          {owner
            ? rest.map((n) => (
                <label key={n} className="choice">
                  <input type="checkbox" className="check" checked={b.others.includes(n)} disabled={busy} onChange={(e) => save({ builders: e.currentTarget.checked ? [...b.others, n] : b.others.filter((x) => x !== n) })} />
                  {n}
                </label>
              ))
            : <span>{b.others.join(', ') || 'None'}</span>}
        </Row>
      ) : null}
    </>
  );
}

export function SpaceSproutSec({ s }: { readonly s: SpaceSproutModel }) {
  const [text, setText] = useState(s.text);
  const { busy, call } = useCall();
  const save = (): void => void call('POST', '/api/v1/text/write', { writes: [{ address: s.address, text }], message: "The space's instructions for Sprout, from its settings" });
  return (
    <Sec id="sp-sprout" title="Sprout in this space" lead="What agents read where their work is in this space, after the layers handed out with their tools and before a person's own words. It narrows or adds; it never undoes a layer above it.">
      <div className="st-row sp-sprout">
        <div className="st-lab">
          <b>Instructions</b>
          <small>
            {s.version ? (
              <>
                Version {s.version}, saved <Time at={s.at!}>{s.when}</Time>
                {s.by ? (
                  <>
                    {' '}
                    by <PersonName who={s.by} />
                  </>
                ) : null}
                . Live at once, for every conversation that opens from now on.
              </>
            ) : (
              'None yet. Sprout follows the layers above this space alone.'
            )}
            {s.owner ? '' : ' Only the owner and Platform admins change this.'}
          </small>
        </div>
        <textarea className="field" aria-label="Sprout's instructions in this space" rows={8} spellCheck={false} readOnly={!s.owner} value={text} placeholder={s.owner ? 'Plain words. Empty is none.' : ''} onChange={(e) => setText(e.target.value)} />
        {s.owner ? (
          <div className="sp-sprout-acts">
            <small>
              At <code>{s.address}</code>.
            </small>
            <button className="btn sm ghost" type="button" disabled={busy || text === s.text} onClick={() => setText(s.text)}>
              Undo
            </button>
            <button className="btn primary sm" type="button" disabled={busy || text === s.text} onClick={save}>
              Save
            </button>
          </div>
        ) : null}
      </div>
      {s.builders ? <Builders address={s.address} owner={s.owner} b={s.builders} /> : null}
    </Sec>
  );
}
