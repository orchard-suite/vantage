/**
 * A space's help pages, in its settings (VAN-3155): the one document
 * everyone who may ask here reads, and the page they ask from searches.
 */
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { spaceApi } from '../../../hub/src/web/space-words.ts';
import { Note, Row, Sec, useCall } from '../kit/settings.tsx';

type Help = NonNullable<ViewOf<'space-settings'>['help']>;

export function HelpSec({ slug, h }: { readonly slug: string; readonly h: Help }) {
  const { busy, call } = useCall();
  const link = h.now ? <a href={h.now.href}>{h.now.name}</a> : null;
  return (
    <Sec id="sp-help" title="Help pages" lead="One document that answers what people ask most. Its pages show beside a request as a person writes it.">
      <Row label={h.owner ? <label htmlFor="sp-help-doc">The document</label> : 'The document'} small={h.now ? <>Everyone who may send a request here can read {link}, and nothing else because of it.</> : 'Everyone who may send a request here will be able to read it, and nothing else because of it.'}>
        {h.owner ? (
          h.from.length ? (
            <select className="field" id="sp-help-doc" value={h.now?.slug ?? ''} disabled={busy} onChange={(e) => void call('PATCH', spaceApi(slug), { settings: { help: e.target.value || null } })}>
              <option value="">None</option>
              {h.from.map((d) => (
                <option key={d.slug} value={d.slug}>
                  {d.name}
                </option>
              ))}
            </select>
          ) : (
            <span>This space has no document with pages yet.</span>
          )
        ) : (
          (link ?? <span>None</span>)
        )}
      </Row>
      {h.owner ? null : <Note>Only the owner and Platform admins change this.</Note>}
    </Sec>
  );
}
