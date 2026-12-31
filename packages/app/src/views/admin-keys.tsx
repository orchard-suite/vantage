/**
 * The Keys and secrets room (VAN-5048 point 4): every credential the hub
 * holds or gave out, and when each ends. The tokens beside the hub's default
 * end, with a preview of what a new default dates and whom it tells; one
 * token's end set in place; the secrets and what names each, the model
 * key's state, and the modules' apps; the live guest links; and the move to
 * space key codes, with what it will touch.
 */
import { Alert } from '../kit/alert.tsx';
import { useState, type FormEvent } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { KeysModel, TokenLine } from '../../../hub/src/web/keys-room.ts';
import type { EndsPlan } from '../../../hub/src/auth/token-ends.ts';
import { PageHeader } from '../kit/marks.tsx';
import { Time } from '../kit/time.tsx';
import { ViewTabs } from '../kit/view-tabs.tsx';
import { AdmSec, AdminAct, Pill } from '../kit/admin.tsx';
import { useWrite } from '../lib/write.ts';
import { useActs } from '../lib/acts.tsx';

const day = (d: string): string => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { dateStyle: 'medium' });
const when = (at: string): string => new Date(at).toLocaleDateString(undefined, { dateStyle: 'medium' });

/** What saving the end policy does, line by line. */
function PlanLines({ plan, told }: { readonly plan: EndsPlan; readonly told: number }) {
  return (
    <ul>
      <li>
        {plan.tokens.length ? (
          <>
            {plan.tokens.length === 1 ? '1 token gets' : `${plan.tokens.length} tokens get`} an end date of <b>{day(plan.ends!)}</b>.{' '}
            {told ? `${told === 1 ? 'Its maker is' : `Their ${told} makers are`} told today: ${plan.makers.map((m) => m.label).join(', ')}.` : ''}
          </>
        ) : (
          'Every live token already has an end date.'
        )}
      </li>
      {plan.tokens.some((t) => t.job) ? <li>{plan.tokens.filter((t) => t.job).length} job tokens are among them. Their jobs stop on that day unless someone makes a new token.</li> : null}
      {plan.kept.length ? <li>Job tokens keep no end: {plan.kept.join(', ')}.</li> : null}
      <li>Tokens made from now on end after {plan.days} days. Nothing stops today.</li>
    </ul>
  );
}

function Plan({ plan, onSave, onCancel, busy }: { readonly plan: EndsPlan; readonly onSave: () => void; readonly onCancel: () => void; readonly busy: boolean }) {
  const told = plan.makers.length;
  return (
    <Alert
      tone="warn"
      closable={false}
      label="What saving does"
      {...(plan.days !== null ? { more: <PlanLines plan={plan} told={told} /> } : {})}
      act={
        <>
          <button type="button" className="btn primary sm" disabled={busy} onClick={onSave}>
            {told ? `Save, and tell ${told === 1 ? '1 maker' : `${told} makers`}` : 'Save'}
          </button>
          <button type="button" className="btn sm ghost" onClick={onCancel}>
            Cancel
          </button>
        </>
      }
    >
      {plan.days === null ? 'New tokens will never end unless their maker picks a date.' : 'Here is what saving does. Nothing has changed yet.'}
    </Alert>
  );
}

function Policy({ m }: { readonly m: NonNullable<KeysModel['tokens']> }) {
  const w = useWrite();
  const [days, setDays] = useState(m.days === null ? '' : String(m.days));
  const [keepJobs, setKeepJobs] = useState(m.keepJobs);
  const [plan, setPlan] = useState<EndsPlan | null>(null);
  const ask = (dryRun: boolean): void => {
    const body = { days: days ? Number(days) : null, keepJobs, dryRun };
    void w.run<EndsPlan>('POST', '/api/v1/admin/token-ends', body, dryRun ? (r) => setPlan(r) : undefined);
    if (!dryRun) setPlan(null);
  };
  const preview = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    ask(true);
  };
  return (
    <div className={`ky-policy${m.forever ? ' warn' : ''}`}>
      <p>
        <b>{m.policy}</b> {m.forever ? <span className="warn">{m.forever === 1 ? '1 token has' : `${m.forever} tokens have`} no end date.</span> : null}
      </p>
      <form className="ky-row" onSubmit={preview}>
        <label htmlFor="ky-days">A new token ends after</label>
        <select className="field" id="ky-days" value={days} onChange={(e) => setDays(e.target.value)}>
          <option value="">never</option>
          {[30, 60, 90, 180, 365].map((d) => (
            <option key={d} value={d}>
              {d} days
            </option>
          ))}
        </select>
        <label className="ky-check">
          <input type="checkbox" checked={keepJobs} onChange={(e) => setKeepJobs(e.target.checked)} /> Keep job tokens without an end
        </label>
        <button className="btn sm" disabled={w.busy}>
          Preview
        </button>
      </form>
      {plan ? <Plan plan={plan} busy={w.busy} onSave={() => ask(false)} onCancel={() => setPlan(null)} /> : null}
      {w.error ? <small className="bad">{w.error}</small> : null}
    </div>
  );
}

function SetEnd({ t }: { readonly t: TokenLine }) {
  const w = useWrite();
  const { refresh } = useActs();
  const [open, setOpen] = useState(false);
  const done = async (): Promise<void> => {
    setOpen(false);
    await refresh();
  };
  if (!open)
    return (
      <button type="button" className="btn sm" onClick={() => setOpen(true)}>
        {t.ends ? 'Change end' : 'Set an end'}
      </button>
    );
  const save = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const ends = String(new FormData(e.currentTarget).get('ends') ?? '');
    if (ends) void w.run('PATCH', `/api/v1/tokens/${encodeURIComponent(t.id)}`, { ends }, done);
  };
  return (
    <form className="ky-row" onSubmit={save}>
      <label className="sr-only" htmlFor={`end-${t.id}`}>
        Last day of {t.name}
      </label>
      <input className="field" type="date" id={`end-${t.id}`} name="ends" defaultValue={t.ends ?? ''} required />
      <button className="btn sm primary" disabled={w.busy}>
        Save
      </button>
      {t.ends ? (
        <button type="button" className="btn sm ghost" disabled={w.busy} onClick={() => void w.run('PATCH', `/api/v1/tokens/${encodeURIComponent(t.id)}`, { ends: null }, done)}>
          Never
        </button>
      ) : null}
      {w.error ? <small className="bad">{w.error}</small> : null}
    </form>
  );
}

function Tokens({ m }: { readonly m: NonNullable<KeysModel['tokens']> }) {
  return (
    <>
      <AdmSec title="When tokens end" about="A token's maker hears of an end date an admin sets.">
        <Policy m={m} />
      </AdmSec>
      <AdmSec title="Tokens" count={m.rows.length} note="Every token that can call the hub now, the ones with no end first. An app's own sign-in renews itself and is not listed.">
        {m.rows.length ? (
          <ul className="ky-list">
            {m.rows.map((t) => (
              <li key={t.id} className="ky-token">
                <span className="ky-who">
                  <b>{t.name}</b>
                  <small>{t.what}</small>
                </span>
                <span className="ky-facts">
                  <small>Made by {t.maker}</small>
                  <small>{t.reach}</small>
                </span>
                <small className="ky-seen">{t.seen ? <Time at={t.seen}>Used {when(t.seen)}</Time> : 'Never used'}</small>
                <span className="ky-end">
                  <Pill p={{ text: t.ends ? `Ends ${day(t.ends)}` : 'No end date', tone: t.tone }} />
                  <SetEnd t={t} />
                </span>
                <AdminAct label="Revoke" method="DELETE" url={`/api/v1/tokens/${encodeURIComponent(t.id)}`} tone="danger" confirm={`Revoke ${t.name}? Whatever uses it stops now.`} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="none-line">No token can call the hub.</p>
        )}
      </AdmSec>
    </>
  );
}

function Secrets({ m }: { readonly m: NonNullable<KeysModel['secrets']> }) {
  return (
    <>
      <AdmSec title="The model key" note="The one key Sprout and the writing helpers use. Its value never shows here.">
        <div className={`ky-model ${m.model.tone}`}>
          <Pill p={{ text: m.model.text, tone: m.model.tone }} />
          <span>{m.model.detail}</span>
        </div>
      </AdmSec>
      <AdmSec title="Secrets" count={m.rows.length} note="Connectors and publications name a secret; its value never leaves the hub.">
        {m.rows.length ? (
          <ul className="ky-list">
            {m.rows.map((s) => (
              <li key={s.name} className="ky-secret">
                <span className="ky-who">
                  <b>{s.name}</b>
                  <small>Changed {day(s.changed)}</small>
                </span>
                <span className="ky-facts">{s.usedBy.length ? s.usedBy.map((u) => <small key={u}>Used by {u}</small>) : <small className="warn">Nothing names it</small>}</span>
                <AdminAct label="Delete" method="DELETE" url={`/api/v1/secrets/${encodeURIComponent(s.name)}`} tone="danger" confirm={`Delete ${s.name}?${s.usedBy.length ? ` ${s.usedBy.join(', ')} will fail the next time they read.` : ''}`} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="none-line">No secret is stored.</p>
        )}
      </AdmSec>
      <AdmSec title="Module apps" count={m.apps.length} note="An app a module signs in as, with the kinds it works.">
        {m.apps.length ? (
          <ul className="ky-list">
            {m.apps.map((a) => (
              <li key={a.id} className="ky-secret">
                <span className="ky-who">
                  <b>{a.name}</b>
                  <small>{a.clientId}</small>
                </span>
                <span className="ky-facts">
                  <small>{a.line}</small>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="none-line">No module app is registered.</p>
        )}
      </AdmSec>
    </>
  );
}

function Links({ m }: { readonly m: NonNullable<KeysModel['links']> }) {
  return (
    <AdmSec title="Guest links" count={m.rows.length} note="Anyone with one of these links reads its document without signing in, until it ends.">
      {m.rows.length ? (
        <ul className="ky-list">
          {m.rows.map((g) => (
            <li key={g.id} className="ky-secret">
              <span className="ky-who">
                <a className="link" href={g.href}>
                  <b>{g.title}</b>
                </a>
                <small>Made by {g.maker}</small>
              </span>
              <span className="ky-facts">
                <small>{g.line}</small>
                <small>
                  <Time at={g.ends}>Ends {when(g.ends)}</Time>
                </small>
              </span>
              <AdminAct label="Revoke" method="DELETE" url={`/api/v1/documents/${encodeURIComponent(g.documentId)}/guest-links/${encodeURIComponent(g.id)}`} tone="danger" confirm={`Revoke the guest link to ${g.title}? Anyone who has it can no longer open it.`} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="none-line">No guest link is open.</p>
      )}
    </AdmSec>
  );
}

function Rekey({ m }: { readonly m: NonNullable<KeysModel['rekey']> }) {
  return (
    <AdmSec title="Space key codes" note={m.say}>
      {m.faults.length ? (
        <ul className="ky-faults">
          {m.faults.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      ) : null}
      {m.spaces.length ? (
        <>
          <ul className="ky-list">
            {m.spaces.map((s) => (
              <li key={s.workspace} className="ky-secret">
                <span className="ky-who">
                  <b>{s.workspace}</b>
                  <small>Takes the code {s.code}</small>
                </span>
                <span className="ky-facts">
                  <small>{s.line}</small>
                  {s.sample.map((x) => (
                    <small key={x}>{x}</small>
                  ))}
                </span>
              </li>
            ))}
          </ul>
          <div className="ky-acts">
            <AdminAct label={`Move ${m.spaces.length === 1 ? '1 space' : `${m.spaces.length} spaces`}`} method="POST" url="/api/v1/admin/rekey" body={{ dryRun: false }} tone="primary" confirm={`Give every item in ${m.spaces.map((s) => s.workspace).join(', ')} its space's code? Every old key still finds its item.`} />
          </div>
        </>
      ) : (
        <p className="none-line">Nothing waits to move.</p>
      )}
    </AdmSec>
  );
}

export function AdminKeys({ view: m }: { readonly view: ViewOf<'admin-keys'> }) {
  return (
    <div className="adm ky">
      <PageHeader tile={{ form: 'icon', icon: 'key' }} title="Keys and secrets" sub={[m.sum]} actions={<ViewTabs label="Keys and secrets" tabs={m.tabs} most={3} />} />
      {m.tokens ? <Tokens m={m.tokens} /> : null}
      {m.secrets ? <Secrets m={m.secrets} /> : null}
      {m.links ? <Links m={m.links} /> : null}
      {m.rekey ? <Rekey m={m.rekey} /> : null}
    </div>
  );
}
