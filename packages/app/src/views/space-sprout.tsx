/**
 * A space's own layer of Sprout's instructions (VAN-5042): what Sprout
 * reads in every conversation opened in the space, under the
 * organization's and a persona's, and above each person's. Owners change
 * it, and it is live at once; members read it.
 */
import { useState } from 'react';
import type { SpaceSproutModel } from '../../../hub/src/web/space-settings.ts';
import { Sec, useCall } from '../kit/settings.tsx';
import { Time } from '../kit/time.tsx';
import { PersonName } from '../kit/marks.tsx';

export function SpaceSproutSec({ s }: { readonly s: SpaceSproutModel }) {
  const [text, setText] = useState(s.text);
  const { busy, call } = useCall();
  const save = (): void => void call('POST', '/api/v1/text/write', { writes: [{ address: s.address, text }], message: "The space's instructions for Sprout, from its settings" });
  return (
    <Sec id="sp-sprout" title="Sprout in this space" lead="What Sprout reads in every conversation in this space, under the organization's instructions and above each person's own. It narrows or adds; it never undoes a layer above it.">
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
    </Sec>
  );
}
