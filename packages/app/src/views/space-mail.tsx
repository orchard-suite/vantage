/**
 * The address a space takes requests by mail at, in its settings
 * (VAN-3155). It must reach the one mailbox the hub's mail comes from, so
 * what refuses it is that mailbox's word, shown as it came.
 */
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { spaceApi } from '../../../hub/src/web/space-words.ts';
import { CallButton, CallForm, Note, Row, Sec } from '../kit/settings.tsx';

type Mail = NonNullable<ViewOf<'space-settings'>['mail']>;

export function MailSec({ slug, m }: { readonly slug: string; readonly m: Mail }) {
  const api = spaceApi(slug);
  return (
    <Sec id="sp-mail" title="Requests by mail" lead="A mail to this address becomes a request here, filed for whoever sent it, with its files. Someone who may not file here is told whom to ask. Under Who asks, a group can take people outside.">
      <Row label={m.owner ? <label htmlFor="sp-mail-at">The address</label> : 'The address'} small={m.now ? 'The request form shows it.' : 'Your admin can tell you which addresses reach the mailbox Vantage reads.'}>
        {m.owner ? (
          <CallForm method="PATCH" url={api} button="Save" body={(f) => ({ settings: { mail: String(f.get('mail') ?? '').trim() || null } })}>
            <input className="field" id="sp-mail-at" name="mail" type="email" maxLength={254} defaultValue={m.now ?? ''} placeholder="requests+shop@example.com" autoComplete="off" required={!m.now} />
          </CallForm>
        ) : (
          <span>{m.now ?? 'None'}</span>
        )}
      </Row>
      {m.owner && m.now ? (
        <Row label="Stop taking mail" small="A mail sent there after this files nothing.">
          <CallButton label="Stop" method="PATCH" url={api} body={{ settings: { mail: null } }} confirm={`Stop taking requests at ${m.now}?`} />
        </Row>
      ) : null}
      {m.owner ? null : <Note>Only the owner and Platform admins change this.</Note>}
    </Sec>
  );
}
