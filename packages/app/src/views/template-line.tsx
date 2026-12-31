/** How a page template stands (VAN-3046), said on one line under its title: who may use it, its edition, and the press that publishes the next one. */
import { useState } from 'react';
import type { TemplateStanding } from '../../../hub/src/documents/page-templates.ts';
import { useActs } from '../lib/acts.tsx';
import { send } from '../lib/api.ts';
import { said } from './file-parts.tsx';

export function TemplateLine({ standing }: { readonly standing: TemplateStanding }) {
  const { say } = useActs();
  const [t, setT] = useState(standing);
  const [busy, setBusy] = useState(false);
  const publish = (): void => {
    setBusy(true);
    send<{ template: TemplateStanding }>('POST', `/api/v1/documents/${encodeURIComponent(t.id)}/template`, {})
      .then((r) => {
        setT(r.template);
        say(`Published for ${r.template.reach}.`);
      }, (e: unknown) => say(said(e)))
      .finally(() => setBusy(false));
  };
  const owed = t.edition === undefined || t.changed;
  return (
    <p className="fc-line">
      <span>
        Page template for {t.reach}
        {t.edition === undefined ? ', not published yet' : `, edition ${t.edition}${t.changed ? '. It changed since' : ''}`}
      </span>
      {owed && t.mayPublish ? (
        <button type="button" className="btn sm" disabled={busy} onClick={publish}>
          {t.edition === undefined ? 'Publish it' : `Publish edition ${t.edition + 1}`}
        </button>
      ) : null}
    </p>
  );
}
