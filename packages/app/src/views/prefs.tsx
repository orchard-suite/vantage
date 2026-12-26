/**
 * Preferences: how the hub looks and behaves for the reader, saved to their
 * account. Each pick saves at once and reads the page and the frame again,
 * so the look, the rows, the dates, and the names change everywhere,
 * samples included. Each row marks which value applies, with a way back. An
 * admin switches to the organization's defaults, where the same rows set
 * what everyone who never chose follows. Where the hub runs Sprout, the
 * reader writes the standing instructions their own Sprout follows, and
 * picks how Sprout's chat draws a conversation. Where
 * the reader starts, the Inbox, Today, and Orchestrate come first
 * (prefs-home.tsx).
 */
import { useState, type FormEvent, type ReactNode } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { ReaderTheme } from '../../../hub/src/theme.ts';
import { dayOf, formText, type DateForm } from '../../../hub/src/day.ts';
import { Icon } from '../kit/icon.tsx';
import { AgentFace, KeyChip, PageHeader, PersonLine, Ring } from '../kit/marks.tsx';
import { MenuButton, Segmented, Switch, WriteError } from '../kit/controls.tsx';
import { cols } from '../kit/admin.tsx';
import { Note, Revoke, Row, Sec } from '../kit/settings.tsx';
import { DeskReadRow, HostRow, PersonaRow } from './prefs-desk-read.tsx';
import { FactsRow } from './prefs-facts.tsx';
import { StandingRow } from './prefs-standing.tsx';
import { ModelRow, Tools } from './prefs-holds.tsx';
import { Mark, Pick, Radios, useSaver, type Choice, type Saver } from './prefs-kit.tsx';
import { CHAT_FOLDS_WORDS, CHAT_TOOLS_WORDS } from '../../../hub/src/sprout/chat-view.ts';
import { Inbox, OrchestratePref, Start, TodayWidgetsPref } from './prefs-home.tsx';
import { wearTheme } from '../frame/rail.tsx';
import { useFrame } from '../lib/frame.ts';
import { useWrite, type Write } from '../lib/write.ts';
import { toWho } from '../../../hub/src/auth/address.ts';

type Prefs = ViewOf<'prefs'>;

const SHOW_HIDE = [
  ['show', 'Show'],
  ['hide', 'Hide'],
] as const;
const APPLIES = [['applies', 'Once it applies'], ['show', 'Show'], ['hide', 'Hide']] as const;

function ThemeCard({ t, on, pick }: { readonly t: ReaderTheme; readonly on: boolean; readonly pick: (t: ReaderTheme) => void }) {
  const sk = (look: 'light' | 'dark', half = false): ReactNode => (
    <span className={`sk st-skin-${look}${half ? ' half' : ''}`}>
      <i />
      <i>
        <b />
        <b />
        <b />
      </i>
      <i>
        <b className="h" />
        <b />
        <b />
        <b className="a" />
      </i>
    </span>
  );
  return (
    <button type="button" className="st-theme" aria-pressed={on} onClick={() => pick(t)}>
      <span className="st-mini">
        {t === 'system' ? (
          <>
            {sk('light')}
            {sk('dark', true)}
          </>
        ) : (
          sk(t)
        )}
      </span>
      <span className="lbl">
        {t === 'system' ? (
          <>
            Auto<small>Follows your system</small>
          </>
        ) : t === 'light' ? (
          'Light'
        ) : (
          'Dark'
        )}
      </span>
    </button>
  );
}

function Theme({ m, w }: { readonly m: Prefs; readonly w: Write }) {
  const pick = (t: ReaderTheme): void => {
    wearTheme(t);
    void w.run('PUT', '/api/v1/me/theme', { theme: t }).then((ok) => ok || wearTheme(m.theme));
  };
  return (
    <>
      <Row label="Theme" small="Auto follows your system: light by day, dark by night." mark={m.theme === 'system' ? <span className="st-def">default</span> : <span className="st-yours">yours <button type="button" onClick={() => pick('system')}>Use the default</button></span>} />
      <div className="st-themes" role="group" aria-label="Theme">
        {(['system', 'light', 'dark'] as const).map((t) => (
          <ThemeCard key={t} t={t} on={t === m.theme} pick={pick} />
        ))}
      </div>
    </>
  );
}

function Sample({ m }: { readonly m: Prefs }) {
  if (!m.sample.length) return null;
  return (
    <div className="st-sample" {...(m.prefs['look.density'] === 'compact' ? { 'data-density': 'compact' } : {})}>
      <div className="cap">A sample, from your work</div>
      {m.sample.map((r) => (
        <div key={r.key} className="st-srow">
          <Ring cls={r.cls} />
          <KeyChip k={r.key} href={r.href} />
          <span>{r.title}</span>
          <span>
            {r.agent ? (
              <span className="who-line">
                <AgentFace label={r.agent.label} live={r.agent.live} size="sm" />
                <span>{r.agent.label}</span>
              </span>
            ) : r.owner ? (
              <PersonLine who={toWho(r.owner)} />
            ) : null}
          </span>
        </div>
      ))}
    </div>
  );
}

function Appearance({ m, s, w }: { readonly m: Prefs; readonly s: Saver; readonly w: Write }) {
  const p = m.prefs;
  return (
    <Sec id="appearance" title="Appearance">
      {m.tier === 'you' ? <Theme m={m} w={w} /> : null}
      <Row label="Density" small="Comfortable rows are 40px tall, compact rows 28px. Lists across Vantage follow it on a wide screen." mark={<Mark m={m} s={s} name="look.density" />}>
        <Pick s={s} name="look.density" label="Density" options={[['comfortable', 'Comfortable'], ['compact', 'Compact']]} current={p['look.density']} />
      </Row>
      <Sample m={m} />
      <Row label="Reading width" small="How wide a page of text grows on a large screen: docs, records, and text pages. It stays centered." mark={<Mark m={m} s={s} name="look.read" />}>
        <Pick s={s} name="look.read" label="Reading width" options={[['comfortable', 'Comfortable'], ['wide', 'Wide'], ['full', 'Full']]} current={p['look.read']} />
      </Row>
      <Row
        label="Spaces panel"
        small={
          <>
            Open or folded when a page opens.
            <span className="st-hint">
              {' '}
              <kbd>[</kbd> folds it anywhere.
            </span>
          </>
        }
        mark={<Mark m={m} s={s} name="spaces.open" />}
      >
        <Pick s={s} name="spaces.open" label="Spaces panel" options={[['true', 'Open'], ['false', 'Folded']]} current={String(p['spaces.open'])} bool />
      </Row>
      <Row label={<><Icon name="clock" size={14} />My work in the rail</>} small="Once it applies shows it when you first hold work." mark={<Mark m={m} s={s} name="rail.mine" />}>
        <Pick s={s} name="rail.mine" label="My work in the rail" options={APPLIES} current={p['rail.mine']} />
      </Row>
      <Row label={<><Icon name="target" size={14} />Goals in the rail</>} small="Once it applies shows it when a goal you may see is set this year." mark={<Mark m={m} s={s} name="rail.goals" />}>
        <Pick s={s} name="rail.goals" label="Goals in the rail" options={APPLIES} current={p['rail.goals']} />
      </Row>
      <Row label={<><Icon name="road" size={14} />Orchestrate in the rail</>} small="Once it applies shows it when you lead a program or an agent works for you." mark={<Mark m={m} s={s} name="rail.orchestrate" />}>
        <Pick s={s} name="rail.orchestrate" label="Orchestrate in the rail" options={APPLIES} current={p['rail.orchestrate']} />
      </Row>
      <Row label={<><Icon name="book" size={14} />Library in the rail</>} mark={<Mark m={m} s={s} name="rail.library" />}>
        <Pick s={s} name="rail.library" label="Library in the rail" options={SHOW_HIDE} current={p['rail.library']} />
      </Row>
      <Row label={<><Icon name="star" size={14} />Starred in the Spaces panel</>} mark={<Mark m={m} s={s} name="panel.starred" />}>
        <Pick s={s} name="panel.starred" label="Starred in the Spaces panel" options={SHOW_HIDE} current={p['panel.starred']} />
      </Row>
    </Sec>
  );
}

const DATE_FORMS: readonly (readonly ['relative' | DateForm, string])[] = [
  ['relative', 'Relative'],
  ['month', 'Month and day'],
  ['year', 'Year first'],
  ['day', 'Day first'],
];

function Dates({ m, s }: { readonly m: Prefs; readonly s: Saver }) {
  const p = m.prefs;
  const h24 = p['dates.clock'] === '24';
  const form = p['dates.form'];
  const example = (f: 'relative' | DateForm): string => (f === 'relative' ? '3h ago, Yesterday, Nov 28' : formText(m.at, f, h24));
  const me = useFrame().user;
  const first = m.sample[0];
  const z = p['time.zone'];
  return (
    <Sec id="time" title="Language and time">
      <Row label="Dates" small="Pick the form you read fastest. Every date in Vantage follows it." mark={<Mark m={m} s={s} name="dates.form" />} />
      <div className="st-ex" role="group" aria-label="Dates">
        {DATE_FORMS.map(([v, label]) => (
          <button key={v} type="button" aria-pressed={v === form} onClick={() => s.save('dates.form', v)}>
            <b>{label}</b>
            <span>{example(v)}</span>
          </button>
        ))}
      </div>
      <div className="st-live">
        {first ? (
          <>
            <KeyChip k={first.key} href={first.href} />
            <span>last changed</span>
          </>
        ) : (
          <span>This page opened</span>
        )}
        <b>
          <time dateTime={m.at}>{form === 'relative' ? dayOf(m.at) : formText(m.at, form, h24)}</time>
        </b>
        <span>by</span>
        <span>
          <PersonLine who={me.who} />
        </span>
      </div>
      <Row label="Clock" small="For times of day." mark={<Mark m={m} s={s} name="dates.clock" />}>
        <Pick s={s} name="dates.clock" label="Clock" options={[['12', '12 hour'], ['24', '24 hour']]} current={p['dates.clock']} />
      </Row>
      <Row label="Time zone" small={`Every time in Vantage shows in it. Vantage's own is ${m.hubZone}. A due day stays the same day.`} mark={<Mark m={m} s={s} name="time.zone" />}>
        <span className="st-pick">
          <MenuButton
            label="Vantage's zone"
            ariaLabel="Time zone"
            items={[{ label: `Vantage's zone, ${m.hubZone}`, value: 'hub', checked: z === 'hub' }, { label: "Your device's zone", value: 'device', checked: z === 'device' }, ...m.zones.map((x) => ({ label: x.replace(/_/g, ' '), value: x, checked: z === x }))]}
            onPick={(v) => s.save('time.zone', v)}
          />
        </span>
      </Row>
      <Row label="Week starts" small="For calendars, such as a journal month." mark={<Mark m={m} s={s} name="week.start" />}>
        <Pick s={s} name="week.start" label="Week starts" options={[['monday', 'Monday'], ['sunday', 'Sunday']]} current={p['week.start']} />
      </Row>
      <Row label="Names" small="How people read in rows and in the Inbox. Headers keep the full name." mark={<Mark m={m} s={s} name="names.show" />}>
        <Pick s={s} name="names.show" label="Names" options={[['full', 'Full name'], ['first', 'First name'], ['face', 'Face only']]} current={p['names.show']} />
      </Row>
    </Sec>
  );
}

function Keys({ m, s }: { readonly m: Prefs; readonly s: Saver }) {
  const on = m.prefs['keys.hints'];
  return (
    <Sec id="keys" title="Keyboard" className="st-keys">
      <Row label="Show key hints" small="Puts the key beside each act, like the buttons below. The keys work either way." mark={<Mark m={m} s={s} name="keys.hints" />}>
        <Switch on={on} label="Show key hints" onFlip={(v) => s.save('keys.hints', v)} />
      </Row>
      <div className="st-pad st-hint">
        <span className="btn sm">
          Search<kbd>⌘K</kbd>
        </span>{' '}
        <span className="btn sm">
          New<kbd>C</kbd>
        </span>{' '}
        <span className="btn sm">
          Fold the panel<kbd>[</kbd>
        </span>
      </div>
    </Sec>
  );
}

const TOOL_CHOICES: readonly Choice[] = [
  ['showAll', CHAT_TOOLS_WORDS.showAll, 'Every step. Once the turn ends, they fold into one line.'],
  ['hideSuccessful', CHAT_TOOLS_WORDS.hideSuccessful, 'Only the steps that failed.'],
  ['hideAll', CHAT_TOOLS_WORDS.hideAll, "No steps. Sprout's notes along the way still show."],
  ['zen', CHAT_TOOLS_WORDS.zen, "Your messages and Sprout's answers. While Sprout works, its newest line shows."],
];

const FOLD_CHOICES: readonly Choice[] = [
  ['notes', CHAT_FOLDS_WORDS.notes, "The steps, and Sprout's short notes between them. Answers stay in view."],
  ['steps', CHAT_FOLDS_WORDS.steps, 'The steps. Every reply stays in view.'],
  ['off', CHAT_FOLDS_WORDS.off, 'The whole turn stays open.'],
];

/** How Sprout's chat draws a conversation, in the dock and on Sprout's page. */
function Chat({ m, s }: { readonly m: Prefs; readonly s: Saver }) {
  return (
    <Sec id="chat" title="Chat" lead="How Sprout's conversations show, in the dock and on Sprout's page.">
      <Row label="Steps in the chat" small="The searches, reads, and changes Sprout makes on its way to an answer. Questions, approvals, what Sprout made, and errors always show." mark={<Mark m={m} s={s} name="sprout.tools" />}>
        <Radios s={s} name="sprout.tools" label="Steps in the chat" choices={TOOL_CHOICES} current={m.prefs['sprout.tools']} />
      </Row>
      <Row label="When a turn ends" small="What folds behind the line that says how long Sprout worked. One press opens it." mark={<Mark m={m} s={s} name="sprout.fold" />}>
        <Radios s={s} name="sprout.fold" label="When a turn ends" choices={FOLD_CHOICES} current={m.prefs['sprout.fold']} />
      </Row>
    </Sec>
  );
}

/** The reader's own layer of instructions and what goes with it. A new conversation's session reads it, so the words here are an order only from the reader, signed in. */
function Sprout({ m, s, w }: { readonly m: Prefs; readonly s: Saver; readonly w: Write }) {
  const busy = w.busy;
  return (
    <Sec id="sprout" title="Sprout" lead="Sprout is the agent in Vantage. It works as you, with your access.">
      <StandingRow kept={m.prefs['sprout.instructions']} s={s} w={w} />
      <FactsRow facts={m.prefs['person.facts']} s={s} busy={busy} />
      {m.sprout ? <ModelRow mine={m.prefs['sprout.model']} admin={m.sprout.model.admin} locked={m.sprout.model.locked} onPick={(v) => (v ? s.save('sprout.model', v) : s.reset('sprout.model'))} /> : null}
      {m.sprout ? <HostRow machines={m.sprout.machines} mine={m.prefs['sprout.host']} onPick={(v) => (v ? s.save('sprout.host', v) : s.reset('sprout.host'))} /> : null}
      {m.sprout ? <PersonaRow open={m.sprout.personas.open} org={m.sprout.personas.org} mine={m.prefs['sprout.persona']} onPick={(v) => (v ? s.save('sprout.persona', v) : s.reset('sprout.persona'))} /> : null}
      <DeskReadRow allowed={m.sprout?.deskRead ?? false} on={m.prefs['sprout.desk-read']} onFlip={(v) => s.save('sprout.desk-read', v)} />
    </Sec>
  );
}

/** The reader's saved views: each by name, where it shows, and a way to remove it. */
function Views({ views }: { readonly views: NonNullable<Prefs['views']> }) {
  const w = useWrite();
  return (
    <Sec id="views" title="Saved views" count={views.length} lead="Views you saved from a Work tab. A shared one shows on its space's Work tab for everyone.">
      <WriteError text={w.error} />
      {views.length ? (
        <div className="st-tbl" style={cols('minmax(0,1fr) 200px 90px')}>
          {views.map((v) => (
            <div key={v.api} className="st-tr">
              <div className="st-td">
                <a className="link" href={v.href}>
                  {v.name}
                </a>
              </div>
              <div className="st-td" data-l="Shows">
                {v.where}
              </div>
              <div className="st-td end">
                <button type="button" className="btn ghost sm" disabled={w.busy} onClick={() => void w.run('PUT', v.api, { query: '' })}>
                  Remove
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <Note>No saved views. Save one from a Work tab with Save view.</Note>
      )}
    </Sec>
  );
}

function Away({ m }: { readonly m: Prefs }) {
  const w = useWrite();
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const f = e.currentTarget;
    const value = (n: string): string => (f.elements.namedItem(n) as HTMLInputElement).value.trim();
    void w.run('PUT', '/api/v1/deputies', { deputy: value('deputy'), until: value('until') });
  };
  return (
    <Sec id="away" title="While you are away" lead="A deputy accepts or declines decisions for you while you are away.">
      <form className="st-make" onSubmit={submit}>
        <label className="sr-only" htmlFor="dp-who">
          Deputy
        </label>
        <input className="field" id="dp-who" name="deputy" maxLength={200} placeholder="Their address, like dana@example.com" autoComplete="off" required />
        <label className="sr-only" htmlFor="dp-until">
          Last day
        </label>
        <input className="field" id="dp-until" name="until" type="date" min={m.today} required />
        <button className="btn primary" disabled={w.busy}>
          Name a deputy
        </button>
        <WriteError text={w.error ?? null} />
      </form>
      {m.deputies.length ? (
        <div className="st-tbl" style={cols('minmax(0,1fr) 160px 80px')}>
          {m.deputies.map((d) => (
            <div key={d.deputy} className="st-tr">
              <div className="st-td">
                <PersonLine who={toWho(d.deputy)} />
              </div>
              <div className="st-td" data-l="Until">
                Until {d.until}
              </div>
              <div className="st-td end">
                <Revoke label="End" url={`/api/v1/deputies/${encodeURIComponent(d.deputy)}`} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <Note>No deputy.</Note>
      )}
    </Sec>
  );
}

export function PrefsView({ view: m }: { readonly view: Prefs }) {
  const w = useWrite();
  const s = useSaver(m, w);
  const org = m.tier === 'organization';
  const tiers = m.admin ? (
    <Segmented
      label="Which defaults"
      options={[
        { label: 'For you', href: '/settings/preferences', pressed: !org },
        { label: 'Default for everyone', href: '/settings/preferences?tier=organization', pressed: org },
      ]}
    />
  ) : undefined;
  return (
    <>
      <PageHeader tile={{ form: 'icon', icon: 'sliders' }} title={org ? 'Default preferences' : 'General'} sub={[org ? 'What everyone in the organization starts with.' : 'How Vantage looks and behaves for you, saved to your account on every device.']} {...(tiers ? { actions: tiers } : {})} />
      <p className="st-tier">
        <Icon name="sliders" size={14} />
        {org ? (
          <span>
            What you set here is the default for everyone who never chose their own, marked <span className="st-yours">set for everyone</span>. What you leave alone follows Vantage's built-in default.
          </span>
        ) : (
          <span>
            What you leave alone follows the default, marked <span className="st-def">default</span>, or <span className="st-def">set for everyone</span> where an admin chose one. What you change is marked <span className="st-yours">yours</span>, with a way back.
          </span>
        )}
      </p>
      <WriteError text={w.error} />
      <Start m={m} s={s} />
      <Inbox m={m} s={s} />
      <TodayWidgetsPref m={m} s={s} />
      <OrchestratePref m={m} s={s} />
      <Appearance m={m} s={s} w={w} />
      <Dates m={m} s={s} />
      <Keys m={m} s={s} />
      {m.chat ? <Chat m={m} s={s} /> : null}
      {m.sprout ? <Sprout key={m.prefs['sprout.instructions']} m={m} s={s} w={w} /> : null}
      {m.packs ? <Tools packs={m.packs} /> : null}
      {m.views ? <Views views={m.views} /> : null}
      {org ? null : <Away m={m} />}
    </>
  );
}
