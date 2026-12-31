/**
 * A space's settings (VAN-5017): its name, owner, and where it sits, how
 * it keeps diagrams, its members, kinds of work, connectors, and
 * publications, where its notices go, its journal, who rules its records,
 * its source and access, and what happened in it. The hub's model says
 * which parts the reader sees and which they may change; a restricted area
 * keeps only its name and place, its journal, and its activity (VAN-2025).
 */
import { Alert } from '../kit/alert.tsx';
import type { ReactNode } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { spaceApi } from '../../../hub/src/web/space-words.ts';
import { Icon } from '../kit/icon.tsx';
import { PageHeader, PersonLine } from '../kit/marks.tsx';
import { Segmented } from '../kit/controls.tsx';
import { Time } from '../kit/time.tsx';
import { CallButton, CallForm, Note, Row, Sec, useCall, type Again } from '../kit/settings.tsx';
import { BuildersSec, LimitReached } from './space-builders.tsx';
import { FoldInto, foldLine } from './space-fold.tsx';
import { MoveReportSec } from './move-report.tsx';
import { HelpSec } from './space-help.tsx';
import { MailSec } from './space-mail.tsx';
import { LanesSec } from './space-lanes.tsx';
import { SpaceSproutSec } from './space-sprout.tsx';
import { ACTIVITY_COLS, AuthoritySec, ConnectorsSec, KindsSec, MembersSec, PublicationsSec } from './space-settings-parts.tsx';
import { toWho } from '../../../hub/src/auth/address.ts';

type Space = ViewOf<'space-settings'>;
type Place = Space['general']['place'];

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
/** A field's value, or null for an empty one: a picker's first choice that names none. */
const orNull = (v: FormDataEntryValue | null): string | null => (typeof v === 'string' && v !== '' ? v : null);
const numOf = (v: FormDataEntryValue | null): number | null => (typeof v === 'string' && v !== '' ? Number(v) : null);
/** A code that named items once is taken again only on the reader's yes, which ends its old keys (VAN-3144). */
const takeRetired: Again = (r, body) => (r.status === 409 && typeof r.details?.['ends'] === 'number' ? { body: { ...(body as Record<string, unknown>), release: true } } : undefined);

/** A row whose control is a one-field form, sent as JSON. */
function FormRow({ label, small, method, url, body, confirm, again, button = 'Save', children }: { readonly label: string; readonly small: ReactNode; readonly method: string; readonly url: string; readonly body: (f: FormData) => unknown; readonly confirm?: string; readonly again?: Again; readonly button?: string; readonly children: ReactNode }) {
  return (
    <div className="st-row">
      <div className="st-lab">
        <b>{label}</b>
        <small>{small}</small>
      </div>
      <CallForm method={method} url={url} body={body} button={button} {...(confirm ? { confirm } : {})} {...(again ? { again } : {})}>
        {children}
      </CallForm>
    </div>
  );
}

function ScopeSelect({ id, name, none, p, current }: { readonly id: string; readonly name: string; readonly none: string; readonly p: Extract<Place, { area: false }>; readonly current: string | null }) {
  return (
    <>
      <label className="sr-only" htmlFor={id}>
        {name}
      </label>
      <select className="field" id={id} name={name} defaultValue={current ?? ''}>
        <option value="">{none}</option>
        {p.scopes.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name} ({s.kind})
          </option>
        ))}
      </select>
    </>
  );
}

const LevelPill = ({ level }: { readonly level: string }) => <span className={`pill${level === 'restricted' ? ' warn' : ''}`}>{cap(level)}</span>;

/** What an area is part of, and who reads it. */
const PART_OF = {
  person: 'Your own space. Only you and your own agents see what is here, and nothing in it leaves you.',
  cleared: 'Its space. Only the people it clears see what is here, and nothing in it leaves the hub.',
  everyone: 'Its space. The whole organization reads what is here, and the authors of the space write it.',
} as const;

function PlaceRows({ slug, p }: { readonly slug: string; readonly p: Place }) {
  const { call } = useCall();
  if (p.area)
    return (
      <Row label="Part of" small={PART_OF[p.readers]}>
        <LevelPill level={p.level} />
      </Row>
    );
  if (!p.edit)
    return (
      <>
        <Row label="Part of" small={p.scope ? `${p.scope}. People who can see that area can see this space.` : 'The whole organization.'} />
        {p.program ? <Row label="Serves" small={`${p.program}.`} /> : null}
        <Row label="Level" small={`Who can see it: ${p.levelWho}${p.workKind ? `. Its work goes in ${p.workKind}` : ''}.`}>
          <LevelPill level={p.level} />
        </Row>
      </>
    );
  const url = `${spaceApi(slug)}/scope`;
  return (
    <>
      <FormRow label="Part of" small={`${p.scope ? `${p.scope}.` : 'The whole organization.'} People who can see that area can see this space.`} method="PUT" url={url} body={(f) => ({ scope: orNull(f.get('scope')) })}>
        <ScopeSelect id="sp-scope" name="scope" none="The whole organization" p={p} current={p.scopeId} />
      </FormRow>
      <FormRow label="Serves" small={`${p.program ? `${p.program}.` : 'No program.'} A program this space works for, beside the area it belongs to.`} method="PUT" url={url} body={(f) => ({ program: orNull(f.get('program')) })}>
        <ScopeSelect id="sp-program" name="program" none="No program" p={p} current={p.programId} />
      </FormRow>
      <Row label="Level" small={`Who can see it: ${p.levelWho}.`}>
        <Segmented label="Level" options={p.levels.map((l) => ({ label: cap(l), value: l, pressed: l === p.level }))} onPick={(v) => void call('PUT', url, { level: v })} />
      </Row>
      {p.kinds.length ? (
        <FormRow label="Work kind" small={`${p.workKind ? `Its work goes in ${p.workKind}.` : 'No work kind.'} The kind of work this space holds.`} method="PUT" url={url} body={(f) => ({ workKind: orNull(f.get('workKind')) })}>
          <label className="sr-only" htmlFor="sp-work">
            Work kind
          </label>
          <select className="field" id="sp-work" name="workKind" defaultValue={p.workKind ?? ''}>
            <option value="">None</option>
            {p.kinds.map((k) => (
              <option key={k.address} value={k.address}>
                {k.address} {k.name}
              </option>
            ))}
          </select>
        </FormRow>
      ) : (
        <Row label="Work kind" small={`${p.workKind ? `Its work goes in ${p.workKind}.` : 'No work kind.'} The kind of work this space holds.`}>
          <span className="st-note">Add a work type first.</span>
        </Row>
      )}
    </>
  );
}

const missed = (n: number): string => (n ? `The steward hears of words that found nothing ${n === 1 ? 'once' : `${n} times`} here.` : 'The steward never hears of them.');

function KeepingRows({ slug, k }: { readonly slug: string; readonly k: Space['general']['keeping'] }) {
  const { call } = useCall();
  const kept = k.keep ? `The last ${k.keep} versions of each diagram.` : 'As many as the hub keeps.';
  const searches = k.searchDays ? `${k.searchDays} days.` : 'As long as the hub keeps its history.';
  if (!k.edit)
    return (
      <>
        <Row label="Versions kept" small={kept} />
        {k.misses === undefined ? null : <Row label="Searches that find nothing" small={missed(k.misses)} />}
        <Row label="Searches kept" small={searches} />
        <Row label="Guest links" small={k.hubGuest ? (k.guest ? 'Allowed.' : 'Off in this space.') : 'Off on this hub.'} />
      </>
    );
  const api = spaceApi(slug);
  return (
    <>
      <FormRow label="Versions kept" small={`${kept} Older ones are cleared.`} method="PATCH" url={api} body={(f) => ({ settings: { retentionVersions: numOf(f.get('keep')) } })}>
        <label className="sr-only" htmlFor="sp-keep">
          Versions kept
        </label>
        <input className="field" id="sp-keep" name="keep" type="number" min={1} max={1000} step={1} defaultValue={k.keep ?? ''} placeholder="Versions" required />
      </FormRow>
      <FormRow label="Values go out of date after" small={`${k.fresh ? `${k.fresh} days.` : 'The hub default.'} A value read from a source dims in every picture after this many days.`} method="PATCH" url={api} body={(f) => ({ settings: { freshnessDays: numOf(f.get('fresh')) } })}>
        <label className="sr-only" htmlFor="sp-fresh">
          Days before a value goes out of date
        </label>
        <input className="field" id="sp-fresh" name="fresh" type="number" min={1} max={365} step={1} defaultValue={k.fresh ?? ''} placeholder="Days" required />
      </FormRow>
      {k.misses === undefined ? null : (
        <FormRow label="Searches that find nothing" small={`${missed(k.misses)} Set 0 for never.`} method="PATCH" url={api} body={(f) => ({ settings: { searchMisses: numOf(f.get('misses')) } })}>
          <label className="sr-only" htmlFor="sp-misses">
            Times words find nothing before the steward hears
          </label>
          <input className="field" id="sp-misses" name="misses" type="number" min={0} max={1000} step={1} defaultValue={k.misses} placeholder="Times" required />
        </FormRow>
      )}
      <FormRow label="Searches kept" small={`${searches} Older ones are cleared.`} method="PATCH" url={api} body={(f) => ({ settings: { searchDays: numOf(f.get('searches')) } })}>
        <label className="sr-only" htmlFor="sp-searches">
          Days a search is kept
        </label>
        <input className="field" id="sp-searches" name="searches" type="number" min={1} max={365} step={1} defaultValue={k.searchDays ?? ''} placeholder="Days" required />
      </FormRow>
      {k.area ? (
        <Row label="Guest links" small={k.area === 'person' ? 'Never. Nothing in a restricted area leaves you.' : 'Never. Nothing in an area leaves the hub.'} />
      ) : k.hubGuest ? (
        <Row label="Guest links" small="Let authors share a diagram with someone who has no account.">
          <Segmented
            label="Guest links"
            options={[
              { label: 'Allowed', value: 'true', pressed: k.guest },
              { label: 'Off', value: 'false', pressed: !k.guest },
            ]}
            onPick={(v) => void call('PATCH', api, { settings: { guestLinks: v === 'true' } }, { then: { say: 'Saved.' } })}
          />
        </Row>
      ) : (
        <Row label="Guest links" small="Off on this hub. A Platform admin turns them on for the whole hub." />
      )}
    </>
  );
}

function General({ m }: { readonly m: Space }) {
  const g = m.general;
  const api = spaceApi(m.slug);
  return (
    <Sec id="sp-general" title="General">
      {g.rename !== undefined ? (
        <FormRow label="Name" small="" method="PATCH" url={api} button="Rename" body={(f) => ({ name: f.get('name') })}>
          <label className="sr-only" htmlFor="sp-name">
            Space name
          </label>
          <input className="field" id="sp-name" name="name" maxLength={200} defaultValue={g.rename} required />
        </FormRow>
      ) : (
        <Row label="Name">
          <b>{g.name}</b>
        </Row>
      )}
      {g.code?.edit ? (
        <FormRow label="Key code" small={`Every item here is ${g.code.code} and a number. A new code renames them all at once, and each old key still opens its item.`} method="PUT" url={`${api}/code`} button="Rename" confirm={`Rename every ${g.code.code} key in ${g.name}?`} again={takeRetired} body={(f) => ({ code: f.get('code') })}>
          <label className="sr-only" htmlFor="sp-code">
            Key code
          </label>
          <input className="field" id="sp-code" name="code" maxLength={12} pattern="[A-Za-z][A-Za-z0-9]{1,11}" defaultValue={g.code.code} autoComplete="off" required />
        </FormRow>
      ) : g.code ? (
        <Row label="Key code" small={g.code.fixed ?? 'Its owner and Platform admins rename it.'}>
          <b>{g.code.code}</b>
        </Row>
      ) : null}
      {g.owner.handOver ? (
        <FormRow label="Owner" small={`${g.owner.who}. Hand it to someone who has signed in here; you keep it as an editor.`} method="PUT" url={`${api}/owner`} button="Hand over" confirm={`Hand ${g.name} to someone else? Only they and Platform admins can set its rules after this.`} body={(f) => ({ owner: f.get('owner') })}>
          <label className="sr-only" htmlFor="sp-owner">
            New owner
          </label>
          <input className="field" id="sp-owner" name="owner" type="email" placeholder="New owner's email" autoComplete="off" required />
        </FormRow>
      ) : (
        <Row label="Owner" small={`${g.owner.who}. The owner and Platform admins set this space's rules${g.owner.team ? ' and can hand it to someone else' : ''}.`} />
      )}
      <PlaceRows slug={m.slug} p={g.place} />
      <KeepingRows slug={m.slug} k={g.keeping} />
    </Sec>
  );
}

/** Who gets the notices, as the field reads: emails, group:<slug>, chain:<slug>, split by commas or spaces. */
const targets = (v: string): Record<string, string>[] =>
  v
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((t) => {
      const g = /^(group|chain):(.+)$/.exec(t);
      return g ? { [g[1]!]: g[2]! } : { person: t };
    });

function NotifySec({ slug, n }: { readonly slug: string; readonly n: NonNullable<Space['notify']> }) {
  const lead = 'Notices about this space go to Dispatch. Name who gets them here, or leave it empty to let Dispatch route them.';
  if (!n.edit)
    return (
      <Sec id="sp-notify" title="Notifications" lead={lead}>
        <Row label="Sent to" small={n.to || 'Whoever Dispatch routes them to.'} />
        <Row label="Kinds" small={n.kinds
          .filter((k) => k.on)
          .map((k) => k.words)
          .join('. ') || 'None.'} />
      </Sec>
    );
  return (
    <Sec id="sp-notify" title="Notifications" lead={lead}>
      <CallForm className="st-notify" method="PATCH" url={spaceApi(slug)} button="Save notifications" body={(f) => ({ settings: { notifications: { to: targets(String(f.get('to') ?? '')), kinds: f.getAll('kinds') } } })}>
        <Row label="Sent to" small="People by email, group:<slug>, or chain:<slug>, split by commas.">
          <label className="sr-only" htmlFor="sp-notify-to">
            Sent to
          </label>
          <input className="field" id="sp-notify-to" name="to" defaultValue={n.to} placeholder="Dispatch routes them" autoComplete="off" />
        </Row>
        <div className="st-row" role="group" aria-labelledby="sp-notify-kinds">
          <div className="st-lab">
            <b id="sp-notify-kinds">Kinds</b>
            <small>What this space sends.</small>
          </div>
          <div className="st-ctl">
            {n.kinds.map((k) => (
              <label key={k.kind} className="choice">
                <input type="checkbox" className="check" name="kinds" value={k.kind} defaultChecked={k.on} />
                {k.words}
              </label>
            ))}
          </div>
        </div>
      </CallForm>
    </Sec>
  );
}

function JournalSec({ slug, j }: { readonly slug: string; readonly j: NonNullable<Space['journal']> }) {
  const { call } = useCall();
  const words = j.team ? "One page a day, written by the space's agent and whoever you let in below." : 'Let agents running in the background write your journal too.';
  return (
    <Sec id="sp-journal" title="Journal">
      <Row label={j.team ? 'Keep a journal' : 'Background writers'} small={`${words}${j.owner ? '' : ' Only the owner and Platform admins change this.'}`}>
        {j.owner ? (
          <Segmented
            label={j.team ? 'Journal' : 'Background writers'}
            options={[
              { label: 'Off', value: 'off', pressed: !j.on },
              { label: 'On', value: 'on', pressed: j.on },
            ]}
            onPick={(v) => void call('PATCH', spaceApi(slug), { settings: { [j.setting]: v } }, { then: { say: 'Saved.' } })}
          />
        ) : (
          <span className="pill">{j.on ? 'On' : 'Off'}</span>
        )}
      </Row>
      {j.writers?.map((w) => (
        <Row key={w.setting} label={w.label} small={w.words}>
          {j.owner ? (
            <Segmented
              label={w.label}
              options={[
                { label: 'Off', value: 'off', pressed: !w.on },
                { label: 'On', value: 'on', pressed: w.on },
              ]}
              onPick={(v) => void call('PATCH', spaceApi(slug), { settings: { [w.setting]: v } }, { then: { say: 'Saved.' } })}
            />
          ) : (
            <span className="pill">{w.on ? 'On' : 'Off'}</span>
          )}
        </Row>
      ))}
    </Sec>
  );
}

const PLAN_LEVELS = [
  { label: 'The agent', value: 'agent' },
  { label: 'A person', value: 'person' },
] as const;
const CHECK_LEVELS = [
  { label: 'Proof', value: 'proof' },
  { label: 'A second agent', value: 'agent' },
  { label: 'A person', value: 'person' },
] as const;

/** Who does each step of the space's work (VAN-3134, VAN-3135): triage, the plan, and the check read as one kind of setting. */
function StepsSec({ slug, s }: { readonly slug: string; readonly s: NonNullable<Space['steps']> }) {
  const { call } = useCall();
  const set = (step: 'plan' | 'check', v: string) => void call('PATCH', spaceApi(slug), { settings: { steps: { ...s.levels, [step]: v } } }, { then: { say: 'Saved.' } });
  const pick = (step: 'plan' | 'check', levels: readonly { readonly label: string; readonly value: string }[], label: string) =>
    s.owner ? (
      <Segmented label={label} options={levels.map((l) => ({ label: l.label, value: l.value, pressed: s.levels[step] === l.value }))} onPick={(v) => set(step, v)} />
    ) : (
      <span className="pill">{levels.find((l) => l.value === s.levels[step])?.label}</span>
    );
  const only = s.owner ? '' : ' Only the owner and Platform admins change this.';
  return (
    <Sec id="sp-steps" title="Who does each step" lead="An agent does each step unless you turn one up here. A work type may turn a step up too.">
      <Row label="New requests" small={s.triage === 'agent' ? 'An agent installed here sorts each new request.' : 'A person sorts each new request. Install the sorting job to hand it to an agent.'}>
        <span className="pill">{s.triage === 'agent' ? 'The agent' : 'A person'}</span>
      </Row>
      <Row label="Design approved by" small={`Your agent approves the design when you tell it to work, or when it may work alone. Pick a person to make someone press approve.${only}`}>
        {pick('plan', PLAN_LEVELS, 'Design approved by')}
      </Row>
      <Row label="Built work checked by" small={`Proof passes work once every line is ticked with its evidence, the commits landed, and the pipeline is green. A second agent that never held it, or a person, adds a check.${only}`}>
        {pick('check', CHECK_LEVELS, 'Built work checked by')}
      </Row>
    </Sec>
  );
}

function AccessSec({ a }: { readonly a: NonNullable<Space['access']> }) {
  const s = a.source;
  return (
    <Sec id="sp-access" title="Source and access">
      {s ? (
        <Row
          label={`${s.live ? 'Copied from' : 'Moved from'} ${s.tracker} project ${s.project}`}
          small={
            <>
              {s.line}
              {s.fold && foldLine(s.fold) ? <span className="block">{foldLine(s.fold)}</span> : null}
              {s.notCopied ? <span className="block">{s.notCopied}</span> : null}
              {s.notCarried.length ? (
                <details className="ws-setup">
                  <summary>
                    Setup from {s.tracker} that did not copy ({s.notCarried.length})
                  </summary>
                  <ul>
                    {s.notCarried.map((l) => (
                      <li key={l}>{l}</li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </>
          }
        >
          {s.switchOver ? <CallButton label="Switch over" method="DELETE" url={`${a.api}/mirror`} confirm={s.switchOver} primary /> : null}
        </Row>
      ) : null}
      {s?.fold && (!s.fold.moving || s.fold.error) ? <FoldInto api={a.api} f={s.fold} /> : null}
      {a.sister ? (
        <FormRow label="Sits under" small={`${a.sister.current?.name ?? 'No space'}. The space where this copy's team works now.`} method="PUT" url={`${a.api}/sister`} body={(f) => ({ sister: orNull(f.get('sister')) })}>
          <label className="sr-only" htmlFor="sp-sister">
            Sits under
          </label>
          <select className="field" id="sp-sister" name="sister" defaultValue={a.sister.current?.slug ?? ''}>
            <option value="">No space</option>
            {a.sister.options.map((x) => (
              <option key={x.slug} value={x.slug}>
                {x.name}
              </option>
            ))}
          </select>
        </FormRow>
      ) : null}
      <Row label="Read-only" small={a.readOnly.why}>
        <CallButton label={a.readOnly.on ? 'Turn off read-only' : 'Make read-only'} method="PUT" url={`${a.api}/read-only`} body={{ on: !a.readOnly.on }} pressed={a.readOnly.on} disabled={!a.readOnly.usable} />
      </Row>
      {a.archive ? (
        <Row label="Archive" small={a.archive.why}>
          <CallButton label="Archive" method="POST" url={`${a.api}/archive`} confirm={a.archive.confirm} then={{ go: '/' }} disabled={!a.archive.usable} />
        </Row>
      ) : null}
    </Sec>
  );
}

function ActivitySec({ list }: { readonly list: Space['activity'] }) {
  return (
    <Sec id="sp-activity" title="Activity" lead="Saves, comments, publications, and access changes, newest first.">
      {list.length ? (
        <div className="st-tbl" style={ACTIVITY_COLS}>
          {list.map((a, i) => (
            <div key={i} className="st-tr">
              <div className="st-td">
                <span>
                  <b>
                    <PersonLine who={toWho(a.who)} />
                  </b>{' '}
                  {a.verb}
                  {a.subject ? (
                    <>
                      {' '}
                      <b>{a.subject}</b>
                    </>
                  ) : null}
                </span>
              </div>
              <div className="st-td end">
                <Time at={a.at}>{a.when}</Time>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <Note>Nothing has happened here yet.</Note>
      )}
    </Sec>
  );
}

/** Why a locked space takes no change: a live copy from a tracker, or read-only. */
function Lock({ l }: { readonly l: NonNullable<Space['lock']> }) {
  return (
    <Alert tone="info" icon="lock" closable={false}>
      {'mirror' in l ? (
        <>
          Copied from {l.mirror.tracker} project <b>{l.mirror.project}</b>. Edit it there until you switch over.
          {l.mirror.sister ? (
            <>
              {' '}
              New work goes in <a href={`/w/${encodeURIComponent(l.mirror.sister.slug)}`}>{l.mirror.sister.name}</a>.
            </>
          ) : null}
        </>
      ) : (
        'Read-only. Its owner or a Platform admin can turn this off in Settings.'
      )}
    </Alert>
  );
}

export function SpaceSettingsView({ view: m }: { readonly view: Space }) {
  return (
    <>
      <PageHeader tile={{ form: 'space', name: m.name, slug: m.slug }} title={m.name} about={m.sub} />
      {m.lock ? <Lock l={m.lock} /> : null}
      {m.builders?.full ? <LimitReached b={m.builders} /> : null}
      <General m={m} />
      {m.members ? <MembersSec slug={m.slug} m={m.members} /> : null}
      {m.kinds ? <KindsSec slug={m.slug} k={m.kinds} /> : null}
      {m.steps ? <StepsSec slug={m.slug} s={m.steps} /> : null}
      {m.lanes ? <LanesSec slug={m.slug} l={m.lanes} /> : null}
      {m.help ? <HelpSec slug={m.slug} h={m.help} /> : null}
      {m.mail ? <MailSec slug={m.slug} m={m.mail} /> : null}
      {m.builders ? <BuildersSec slug={m.slug} b={m.builders} /> : null}
      {m.sprout ? <SpaceSproutSec key={m.sprout.version} s={m.sprout} /> : null}
      {m.voice ? (
        <Sec id="sp-voice" title="Publishing voice">
          <Row label="How this team sounds" small="For anything it puts out for many people to read: docs, blog posts, and news.">
            <a className="btn sm" href={m.voice}>
              Open
            </a>
          </Row>
        </Sec>
      ) : null}
      {m.connectors ? <ConnectorsSec c={m.connectors} /> : null}
      {m.publications ? <PublicationsSec p={m.publications} /> : null}
      {m.notify ? <NotifySec slug={m.slug} n={m.notify} /> : null}
      {m.journal ? <JournalSec slug={m.slug} j={m.journal} /> : null}
      {m.authority ? <AuthoritySec a={m.authority} /> : null}
      {m.access ? <AccessSec a={m.access} /> : null}
      {m.move ? <MoveReportSec m={m.move} /> : null}
      <ActivitySec list={m.activity} />
    </>
  );
}
