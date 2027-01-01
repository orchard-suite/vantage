/**
 * Sprout's settings as a form (VAN-5048 point 4): the web and its lists,
 * the Desk's morning read, what the model may spend, how long conversations
 * are kept, the default persona, who writes skills and which fills the chief
 * of staff slot, and the bought seat. Save writes them into the text at
 * `sprout`, the rest of the text left as it was; the text itself stays one
 * fold away for what the form does not hold.
 */
import { useState, type FormEvent, type ReactNode } from 'react';
import type { SproutForm } from '../../../hub/src/web/sprout-form.ts';
import { useCall } from '../kit/settings.tsx';

const lines = (v: string): string[] =>
  v
    .split(/[\s,]+/)
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);
const num = (v: string): number | null => (v.trim() === '' ? null : Number(v));

function Field({ label, hint, children }: { readonly label: string; readonly hint?: string; readonly children: ReactNode }) {
  return (
    <label className="spf-field">
      <span>{label}</span>
      {children}
      {hint ? <small>{hint}</small> : null}
    </label>
  );
}

/** The skill a copy of the shipped chief of staff is saved as: the estate's own, which an admin edits on the Skills tab. */
const OWN_CHIEF = 'chief-of-staff';
const ownChief = (text: string): string => `---\nname: ${OWN_CHIEF}\ndescription: Plans a person's day as their chief of staff, across every program they run.\n---\n\n${text}\n`;

/** What the chief of staff that ships with Vantage is told, under the picker, and a copy of it as the estate's own skill to change. */
function Shipped({ text, own, pick }: { readonly text: string; readonly own: boolean; readonly pick: () => void }) {
  const { busy, call } = useCall();
  const start = (): void =>
    void call('POST', '/api/v1/text/write', { writes: [{ address: `skills/estate/${OWN_CHIEF}`, text: ownChief(text) }], message: 'Start the chief of staff skill from the one that ships with Vantage' }).then((done) => {
      if (done) pick();
    });
  return (
    <div className="spf-shipped">
      <span>What the one that ships with Vantage is told, in every person's conversation for the day</span>
      <pre>{text}</pre>
      <div className="spf-shipped-acts">
        <small>{own ? `estate:${OWN_CHIEF} is already a skill here; change it on the Skills tab.` : `Copies it to estate:${OWN_CHIEF}, picks it, and leaves Save to you. Change it on the Skills tab; space and personal instructions tailor it further.`}</small>
        <button className="btn sm" type="button" disabled={busy || own} onClick={start}>
          Start a skill from this
        </button>
      </div>
    </div>
  );
}

function Check({ label, hint, on, set, disabled }: { readonly label: string; readonly hint: string; readonly on: boolean; readonly set: (on: boolean) => void; readonly disabled?: boolean }) {
  return (
    <label className="spf-check">
      <input type="checkbox" checked={on} disabled={disabled} onChange={(e) => set(e.target.checked)} />
      <span>
        <b>{label}</b>
        <small>{hint}</small>
      </span>
    </label>
  );
}

export function SettingsForm({ f }: { readonly f: SproutForm }) {
  const { busy, call } = useCall();
  const [web, setWeb] = useState(f.web.on);
  const [allow, setAllow] = useState(f.web.allow.join('\n'));
  const [block, setBlock] = useState(f.web.block.join('\n'));
  const [desk, setDesk] = useState(f.deskRead.on);
  const [deskMax, setDeskMax] = useState(String(f.deskRead.usdMax));
  const [daily, setDaily] = useState(f.limits.daily === null ? '' : String(f.limits.daily));
  const [monthly, setMonthly] = useState(f.limits.monthly === null ? '' : String(f.limits.monthly));
  const [org, setOrg] = useState(f.limits.org === null ? '' : String(f.limits.org));
  const [keep, setKeep] = useState(f.keepDays === null ? '' : String(f.keepDays));
  const [turnUsd, setTurnUsd] = useState(String(f.turns.usd));
  const [turnSteps, setTurnSteps] = useState(String(f.turns.steps));
  const [bigUsd, setBigUsd] = useState(String(f.turns.bigJobUsd));
  const [bigSteps, setBigSteps] = useState(String(f.turns.bigJobSteps));
  const [builderUsd, setBuilderUsd] = useState(String(f.turns.builderUsd));
  const [persona, setPersona] = useState(f.persona);
  const [writers, setWriters] = useState<readonly string[]>(f.skills.workspaces);
  const [chief, setChief] = useState(f.skills.chief);
  const [seatName, setSeatName] = useState(f.seat.name);
  const [seatUsd, setSeatUsd] = useState(f.seat.usdMonth === null ? '' : String(f.seat.usdMonth));
  const [bought, setBought] = useState(f.seat.bought === null ? '' : String(f.seat.bought));
  const [gone, setGone] = useState(f.seat.notRenewed === null ? '' : String(f.seat.notRenewed));
  const save = (e: FormEvent): void => {
    e.preventDefault();
    void call('PUT', '/api/v1/admin/sprout-settings', {
      version: f.version,
      web: { on: web, allow: lines(allow), block: lines(block) },
      desk_read: { on: desk, usd_max: Number(deskMax) },
      limits: { daily_usd: num(daily), monthly_usd: num(monthly), org_monthly_usd: num(org) },
      turns: { turn_usd: Number(turnUsd), turn_steps: Number(turnSteps), big_job_usd: Number(bigUsd), big_job_steps: Number(bigSteps), builder_usd: Number(builderUsd) },
      keep_days: num(keep),
      persona,
      skills: { workspaces: writers, chief },
      seat: { name: seatName.trim(), usd_month: num(seatUsd), bought: num(bought), not_renewed: num(gone) },
    });
  };
  return (
    <form className="spf" onSubmit={save}>
      <fieldset>
        <legend>The web</legend>
        <Check label="Search and read the web" hint={f.web.refused ? `It stays off on this hub: ${f.web.refused}.` : "With Claude's own web tools. Off by default."} on={web} set={setWeb} disabled={f.web.refused !== undefined && !web} />
        <div className="spf-row">
          <Field label="Only these sites" hint="One host a line. Empty is every site.">
            <textarea className="field" rows={3} value={allow} onChange={(e) => setAllow(e.target.value)} />
          </Field>
          <Field label="Never these sites" hint="One host a line, each with its subdomains.">
            <textarea className="field" rows={3} value={block} onChange={(e) => setBlock(e.target.value)} />
          </Field>
        </div>
      </fieldset>
      <fieldset>
        <legend>Spend and keeping</legend>
        <div className="spf-row">
          <Field label="Each person a day, USD" hint="Empty is no limit.">
            <input className="field" type="number" min={0} step="any" value={daily} onChange={(e) => setDaily(e.target.value)} />
          </Field>
          <Field label="Each person a month, USD" hint="Below the organization's.">
            <input className="field" type="number" min={0} step="any" value={monthly} onChange={(e) => setMonthly(e.target.value)} />
          </Field>
          <Field label="The organization a month, USD" hint="Sprout, revisions, and drawings together.">
            <input className="field" type="number" min={0} step="any" value={org} onChange={(e) => setOrg(e.target.value)} />
          </Field>
          <Field label="Keep an untouched conversation, days">
            <input className="field" type="number" min={1} step={1} value={keep} onChange={(e) => setKeep(e.target.value)} />
          </Field>
        </div>
        <div className="spf-row">
          <Field label="A Sprout answer, USD" hint="Every answer starts here.">
            <input className="field" type="number" min={0.01} step="any" value={turnUsd} onChange={(e) => setTurnUsd(e.target.value)} />
          </Field>
          <Field label="A Sprout answer, steps">
            <input className="field" type="number" min={1} max={200} step={1} value={turnSteps} onChange={(e) => setTurnSteps(e.target.value)} />
          </Field>
          <Field label="A Sprout answer, up to, USD" hint="One that still gets somewhere moves up to this by itself.">
            <input className="field" type="number" min={0.01} step="any" value={bigUsd} onChange={(e) => setBigUsd(e.target.value)} />
          </Field>
          <Field label="Steps then, and for a builder">
            <input className="field" type="number" min={1} max={2000} step={1} value={bigSteps} onChange={(e) => setBigSteps(e.target.value)} />
          </Field>
          <Field label="A builder, USD" hint="One stretch of work on an item. It goes on by itself after.">
            <input className="field" type="number" min={0.01} step="any" value={builderUsd} onChange={(e) => setBuilderUsd(e.target.value)} />
          </Field>
        </div>
        <Check label="Read each person's Inbox each morning" hint="For those who turn it on. It presses nothing." on={desk} set={setDesk} />
        <Field label="Most one morning read may cost, USD">
          <input className="field spf-short" type="number" min={0.01} max={5} step="any" value={deskMax} disabled={!desk} onChange={(e) => setDeskMax(e.target.value)} />
        </Field>
      </fieldset>
      <fieldset>
        <legend>Personas and skills</legend>
        <div className="spf-row">
          <Field label="Default persona" hint="A conversation follows it when its person picked none.">
            <select className="field" value={persona} onChange={(e) => setPersona(e.target.value)}>
              {f.personas.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Chief of staff" hint="The skill that plans a person's day. Empty is the one that ships with Vantage.">
            <select className="field" value={chief} onChange={(e) => setChief(e.target.value)}>
              <option value="">The one that ships with Vantage</option>
              {f.skills.chiefs.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </Field>
        </div>
        {chief === '' ? <Shipped text={f.skills.shipped} own={f.skills.chiefs.includes(`estate:${OWN_CHIEF}`)} pick={() => setChief(`estate:${OWN_CHIEF}`)} /> : null}
        {f.skills.teams.length ? (
          <div className="spf-teams" role="group" aria-label="Team spaces that write their own skills">
            <span>Team spaces that write their own skills</span>
            {f.skills.teams.map((t) => (
              <label key={t.slug} className="spf-chip">
                <input type="checkbox" checked={writers.includes(t.slug)} onChange={(e) => setWriters(e.target.checked ? [...writers, t.slug] : writers.filter((x) => x !== t.slug))} />
                {t.name}
              </label>
            ))}
          </div>
        ) : null}
      </fieldset>
      <fieldset>
        <legend>The seat it stands in for</legend>
        <div className="spf-row">
          <Field label="Name">
            <input className="field" value={seatName} onChange={(e) => setSeatName(e.target.value)} placeholder="A bought assistant" />
          </Field>
          <Field label="One seat a month, USD">
            <input className="field" type="number" min={0} step="any" value={seatUsd} onChange={(e) => setSeatUsd(e.target.value)} />
          </Field>
          <Field label="Seats held">
            <input className="field" type="number" min={0} step={1} value={bought} onChange={(e) => setBought(e.target.value)} />
          </Field>
          <Field label="Seats let go">
            <input className="field" type="number" min={0} step={1} value={gone} onChange={(e) => setGone(e.target.value)} />
          </Field>
        </div>
      </fieldset>
      <p className="spf-kept">{f.kept.join(' ')} Change these in the text below.</p>
      <div className="spr-acts">
        <span className="sp" />
        <button className="btn primary sm" type="submit" disabled={busy}>
          Save
        </button>
      </div>
    </form>
  );
}
