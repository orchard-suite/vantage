/**
 * The Governance screen (VAN-3091): the scope tree with each topic a scope
 * hands out and where it takes its house lines from. Who may change a
 * scope previews a change, which names the lines it moves and the
 * versions it updates, then saves it; each batch in the history undoes in
 * one act, previewed on the first press. An admin makes a department its
 * home (VAN-3093).
 */
import { useState, type CSSProperties, type FormEvent } from 'react';
import type { GovScope } from '../../../hub/src/web/governance-page.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { PageHeader } from '../kit/marks.tsx';
import { Time } from '../kit/time.tsx';
import { useActs } from '../lib/acts.tsx';
import { useWrite } from '../lib/write.ts';

type Gov = ViewOf<'governance'>;
type Options = Gov['options'];

/** What a change answers: whether it saved, what it changed, the lines it moves in each scope, and how many versions update. */
export interface GovAnswer {
  readonly status: string;
  readonly changes: readonly string[];
  readonly moves?: readonly { readonly scope: string; readonly edition: number; readonly added: readonly string[]; readonly removed: readonly string[] }[];
  readonly editions: number;
}

/** The answer in words: "Would change: …", "Saved: …", or "Nothing changes." */
export function said(j: GovAnswer): string {
  if (j.status === 'unchanged') return 'Nothing changes.';
  const moves = (j.moves ?? []).map((x) => `${x.scope} version ${x.edition}${x.added.length ? `: gains ${x.added.join(', ')}` : ''}${x.removed.length ? `${x.added.length ? ';' : ':'} loses ${x.removed.join(', ')}` : ''}`);
  return `${j.status === 'dry run' ? 'Would change: ' : 'Saved: '}${j.changes.join('; ')}. ${moves.length ? `${moves.join('. ')}.` : 'No rule moves.'} ${j.editions} versions update.`;
}

type Change = { what: 'rules_from'; scope: string; from: string | null } | { what: 'topic'; scope: string; topic: string; grant: Record<string, string> | null };

function Editor({ s, options }: { readonly s: GovScope; readonly options: Options }) {
  const w = useWrite();
  const { refresh } = useActs();
  const [answer, setAnswer] = useState('');
  const others = options.filter((x) => x.id !== s.id);
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const save = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'save';
    const f = new FormData(e.currentTarget);
    const text = (k: string): string => String(f.get(k) ?? '').trim();
    const changes: Change[] = [];
    if (text('rules_from') !== s.rulesFromId) changes.push({ what: 'rules_from', scope: s.id, from: text('rules_from') || null });
    const topic = text('topic');
    if (topic) {
      const owner = text('owner');
      const grant = owner ? { owner, ...(text('steward') ? { steward: text('steward') } : {}), ...(text('name') ? { name: text('name') } : {}), ...(text('applies') ? { applies: text('applies') } : {}) } : null;
      changes.push({ what: 'topic', scope: s.id, topic, grant });
    }
    if (!changes.length) return setAnswer('Nothing to change yet.');
    void w.run<GovAnswer>('POST', '/api/v1/governance/domains/changes', { changes, dry_run: !save }, async (j) => {
      setAnswer(said(j));
      if (save && j.status === 'saved') await refresh();
    });
  };
  const choices = others.map((x) => (
    <option key={x.id} value={x.id}>
      {x.name}
    </option>
  ));
  return (
    <form className="gov-edit pol-form" data-gov-scope={s.id} onSubmit={submit}>
      <label className="pol-f pol-wide">
        General rules from
        <select className="field" name="rules_from" defaultValue={s.rulesFromId}>
          <option value="">{`Its parent${s.parent ? ` (${s.parent})` : ''}`}</option>
          {choices}
        </select>
      </label>
      <label className="pol-f">
        Topic to hand out, change, or take back
        <input className="field" name="topic" placeholder="platform" pattern="[a-z][a-z0-9-]{0,39}" />
      </label>
      <label className="pol-f">
        Given to area
        <select className="field" name="owner" defaultValue="">
          <option value="">Take it back</option>
          {choices}
        </select>
      </label>
      <label className="pol-f">
        Lead
        <input className="field" name="steward" placeholder="the area's lead when empty" />
      </label>
      <label className="pol-f">
        Name
        <input className="field" name="name" maxLength={40} placeholder="the topic with a capital when empty" />
      </label>
      <label className="pol-f pol-wide">
        Applies
        <input className="field" name="applies" maxLength={200} placeholder="when you build on or change the cloud platform" />
      </label>
      <div className="pol-acts">
        <button className="btn sm" name="act" value="preview" disabled={w.busy}>
          Preview
        </button>
        <button className="btn sm primary" name="act" value="save" disabled={w.busy}>
          Save
        </button>
      </div>
      <p className="pol-out gov-answer" aria-live="polite">
        {w.error ?? answer}
      </p>
    </form>
  );
}

function MakeHome({ s }: { readonly s: GovScope }) {
  const w = useWrite();
  return (
    <p className="gov-home">
      {w.error ? (
        w.error
      ) : (
        <>
          <button type="button" className="btn sm" disabled={w.busy} onClick={() => void w.run('POST', '/api/v1/governance/domains/homes', { scope: s.id })}>
            Make its home
          </button>{' '}
          No home yet. This makes a space for {s.name}.
        </>
      )}
    </p>
  );
}

function ScopeRow({ s, options }: { readonly s: GovScope; readonly options: Options }) {
  return (
    <li style={{ '--d': s.depth } as CSSProperties}>
      <details open={s.open}>
        <summary>
          <b>{s.name}</b>
          <span className="pill">{s.kind}</span>
          {s.rulesFrom ? <span className="pill warn">general rules from {s.rulesFrom}</span> : null}
          {s.topics ? <span className="gov-sets">{s.topics}</span> : null}
        </summary>
        {s.home ? (
          <p className="gov-home">
            Home:{' '}
            <a className="link" href={s.home.href}>
              {s.home.name}
            </a>
            , its front page
          </p>
        ) : s.makeHome ? (
          <MakeHome s={s} />
        ) : null}
        {s.hands.length ? (
          <ul className="gov-hand">
            {s.hands.map((h) => (
              <li key={h.topic}>
                <span className="pill info">{h.topic}</span> {h.to}
                <br />
                <span className="pol-from">{h.applies ?? 'No "applies when" set yet.'}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {s.governs ? <Editor s={s} options={options} /> : null}
      </details>
    </li>
  );
}

function History({ m }: { readonly m: Gov }) {
  const w = useWrite();
  const { refresh } = useActs();
  const [armed, setArmed] = useState<string | null>(null);
  const [answer, setAnswer] = useState('');
  const undo = (batch: string): void => {
    const dry = armed !== batch;
    void w.run<GovAnswer>('POST', '/api/v1/governance/domains/undo', { batch, dry_run: dry }, async (j) => {
      if (!dry) return refresh();
      setAnswer(said(j));
      setArmed(batch);
    });
  };
  if (!m.history.length) return <p className="none-line">Nothing has changed yet.</p>;
  return (
    <div className="gov-scroll">
      <table className="gov-table">
        <thead>
          <tr>
            <th>When</th>
            <th>Who</th>
            <th>What changed</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {m.history.map((h) => (
            <tr key={h.batch}>
              <td>
                <Time at={h.at}>{new Date(h.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</Time>
              </td>
              <td>{h.by}</td>
              <td>
                {h.changes}
                {h.undoes ? (
                  <>
                    {' '}
                    <span className="pill">undo</span>
                  </>
                ) : null}
              </td>
              <td>
                {m.undo ? (
                  <button type="button" className="btn sm" disabled={w.busy} onClick={() => undo(h.batch)}>
                    {armed === h.batch ? 'Undo it' : 'Undo'}
                  </button>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="pol-out gov-answer" aria-live="polite">
        {w.error ?? answer}
      </p>
    </div>
  );
}

export function GovernanceView({ view: m }: { readonly view: Gov }) {
  return (
    <div className="governance">
      <PageHeader tile={{ form: 'icon', icon: 'org' }} title="Governance" sub={['Which area sets the rules for each topic.', m.readOnly ? 'Admins and area leads can change it.' : '']} />
      <section className="adm-sec" aria-labelledby="g-tree">
        <h2 className="sec" id="g-tree">
          The org chart
        </h2>
        <p className="sec-note">A rule applies to its area and every area below it. Preview a change to see what it moves before you save.</p>
        {m.scopes.length ? (
          <ul className="gov-tree">
            {m.scopes.map((s) => (
              <ScopeRow key={s.id} s={s} options={m.options} />
            ))}
          </ul>
        ) : (
          <p className="none-line">No org chart yet. An admin sets it up.</p>
        )}
      </section>
      <section className="adm-sec" aria-labelledby="g-hist">
        <h2 className="sec" id="g-hist">
          Changes <span className="tally">{m.history.length}</span>
        </h2>
        <History m={m} />
      </section>
    </div>
  );
}
