/**
 * The delegation editor (VAN-5017, VAN-2010): one control per act, Alone,
 * Ask first, or Never, with presets, and a lock where the ruling policy
 * keeps an act from agents. The acts alone are the delegation's policy, the
 * acts never its never list, and every other act it asks first. A new one
 * picks what it covers; a change keeps what it covers. Beside it, the terms
 * in plain words, and what changed from now, as the person picks.
 */
import { useState, type CSSProperties, type FormEvent } from 'react';
import type { ActStand, PolicyAct } from '../../../hub/src/tracking/standing.ts';
import type { Reach } from '../../../hub/src/web/delegation-editor.ts';
import { plainWords } from '../../../hub/src/web/delegation-words.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { Segmented, WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { SignInFace, PageHeader } from '../kit/marks.tsx';
import { send } from '../lib/api.ts';
import { navigate } from '../lib/router.ts';
import { GuideMark } from '../frame/guide-dock.tsx';

type Delegation = ViewOf<'delegation'>;
type Stands = Readonly<Record<PolicyAct, ActStand>>;

const LABEL: Record<ActStand, string> = { alone: 'Alone', ask: 'Ask first', never: 'Never' };
const DIFF_WORDS: Record<ActStand, string> = { alone: 'alone', ask: 'ask first', never: 'never' };

/** What a preset makes of the acts: its acts alone, a never stays never, the rest ask first; a locked act keeps its place. */
export function applyPreset(stands: Stands, alone: readonly PolicyAct[], locked: (a: PolicyAct) => boolean): Stands {
  const next = { ...stands };
  for (const a of Object.keys(stands) as PolicyAct[]) {
    if (locked(a) && alone.includes(a)) continue;
    next[a] = alone.includes(a) ? 'alone' : stands[a] === 'never' ? 'never' : 'ask';
  }
  return next;
}

/** The body a save sends: the acts alone and never, the last day, and the quiet days. */
export function terms(stands: Stands, ends: string, quiet: string): { policy: PolicyAct[]; never: PolicyAct[]; ends: string; quiet: number } {
  const of = (s: ActStand): PolicyAct[] => (Object.keys(stands) as PolicyAct[]).filter((a) => stands[a] === s);
  return { policy: of('alone'), never: of('never'), ends, quiet: Number(quiet) || 30 };
}

const ReachRow = ({ r, kind, picked, onPick }: { readonly r: Reach; readonly kind: 'scope' | 'kind'; readonly picked: string | null; readonly onPick: (v: string) => void }) => (
  <label className="dg-reach" style={{ '--d': r.depth } as CSSProperties}>
    <input type="radio" name="over" value={`${kind}:${r.value}`} checked={picked === `${kind}:${r.value}`} onChange={() => onPick(`${kind}:${r.value}`)} />
    <span>{r.name}</span>
    <small>{r.note}</small>
  </label>
);

export function DelegationView({ view: m }: { readonly view: Delegation }) {
  const first = m.scopes[0];
  const [over, setOver] = useState<string | null>(m.fixed ? null : first ? `scope:${first.value}` : null);
  const [stands, setStands] = useState<Stands>(m.stands);
  const [ends, setEnds] = useState(m.ends);
  const [quiet, setQuiet] = useState(String(m.quiet));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const reach = over ? [...m.scopes.map((r) => ({ r, v: `scope:${r.value}` })), ...m.kinds.map((r) => ({ r, v: `kind:${r.value}` }))].find((x) => x.v === over)?.r : undefined;
  const lock = m.fixed ? m.ruleLock : reach?.ruleLocked ? m.lockWords : null;
  const locked = (a: PolicyAct): boolean => a === 'rule' && lock !== null;
  // A place whose rules keep ruling for people holds it at Ask first.
  const shown: Stands = lock !== null && stands.rule === 'alone' ? { ...stands, rule: 'ask' } : stands;
  const where = m.fixed?.where ?? reach?.name ?? 'the place you pick';
  const words = Object.fromEntries(m.acts.map((a) => [a.act, a.words])) as Record<PolicyAct, string>;
  const plain = plainWords(m.agent.name, where, ends, shown, words);
  const changed = m.was ? m.acts.filter((a) => shown[a.act] !== m.was![a.act]) : [];
  const home = `/agents/${encodeURIComponent(m.agent.id)}`;

  const save = (e: FormEvent): void => {
    e.preventDefault();
    setError(null);
    const body = terms(shown, ends, quiet);
    if (!body.policy.length) return setError('Pick at least one act it may take alone. To take every act away, end it.');
    if (m.number === null && !over) return setError('Pick where it acts.');
    setBusy(true);
    const req =
      m.number !== null
        ? send('PATCH', `/api/v1/delegations/${m.number}`, body)
        : send('POST', '/api/v1/delegations', { ...body, agent: m.agent.id, ...(over!.startsWith('kind:') ? { kind: over!.slice(5) } : { scope: over!.slice(6) }) });
    req.then(
      () => navigate(home),
      (x: Error) => {
        setError(x.message);
        setBusy(false);
      },
    );
  };
  const revoke = (): void => {
    setBusy(true);
    send('DELETE', `/api/v1/delegations/${m.number}`).then(
      () => navigate(home),
      (x: Error) => {
        setError(x.message);
        setBusy(false);
      },
    );
  };

  return (
    <div className="fl-page dg-page">
      <PageHeader tile={{ form: 'sign-in', label: m.agent.name }} title={m.title} sub={[m.sub]} />
      <form className="dg-form" onSubmit={save}>
        <div className="dg-cols">
          <div className="dg-main">
            <section className="dg-sec" aria-labelledby="dg-who">
              <h2 className="fl-h" id="dg-who">
                Agent <span>Who may act</span>
              </h2>
              <div className="dg-agent">
                <SignInFace label={m.agent.name} size="lg" />
                <span>
                  <b>{m.agent.name}</b>
                  <small>{`for ${m.agent.person}${m.agent.host ? `, on ${m.agent.host}` : ''}`}</small>
                </span>
              </div>
            </section>
            <section className="dg-sec" aria-labelledby="dg-where">
              <h2 className="fl-h" id="dg-where">
                Where <span>{m.fixed ? 'To cover somewhere else, make a new one' : 'An area covers everything in it'}</span> <GuideMark at="agents-alone#where-it-acts" />
              </h2>
              {m.fixed ? (
                <p className="dg-fixed">
                  {m.fixed.over.kind === 'scope' ? (
                    <>
                      <b>{m.fixed.over.name}</b> and everything in it
                    </>
                  ) : (
                    <>
                      Every item of the kind <b>{m.fixed.over.address}</b> {m.fixed.over.name}
                    </>
                  )}
                </p>
              ) : (
                <fieldset className="dg-reaches">
                  <legend className="sr-only">What it covers</legend>
                  {m.scopes.map((r) => (
                    <ReachRow key={r.value} r={r} kind="scope" picked={over} onPick={setOver} />
                  ))}
                  {m.kinds.length ? <p className="dg-or">Or one kind of item, wherever it lives</p> : null}
                  {m.kinds.map((r) => (
                    <ReachRow key={r.value} r={r} kind="kind" picked={over} onPick={setOver} />
                  ))}
                </fieldset>
              )}
            </section>
            <section className="dg-sec" aria-labelledby="dg-acts">
              <h2 className="fl-h" id="dg-acts">
                What it may do <span>{`${m.acts.length} acts, each Alone, Ask first, or Never`}</span> <GuideMark at="agents-alone#what-it-may-do" />
              </h2>
              <div className="dg-presets" role="group" aria-label="Start from">
                {m.presets.map((p) => (
                  <button key={p.id} className="btn sm" type="button" onClick={() => setStands(applyPreset(shown, p.alone, locked))}>
                    {p.label}
                  </button>
                ))}
              </div>
              <div className="dg-acts">
                {m.acts.map(({ act, words: w }) => (
                  <div key={act} className="dg-act" data-act={act} {...(locked(act) ? { 'data-locked': '' } : {})}>
                    <span className="dg-aw">
                      {w}
                      {locked(act) ? (
                        <small className="dg-lock">
                          <Icon name="lock" size={12} />
                          {lock}
                        </small>
                      ) : null}
                    </span>
                    <Segmented label={w} options={(['alone', 'ask', 'never'] as const).map((s) => ({ label: LABEL[s], value: s, pressed: shown[act] === s, disabled: s === 'alone' && locked(act) }))} onPick={(s) => setStands({ ...shown, [act]: s as ActStand })} />
                  </div>
                ))}
              </div>
            </section>
            <section className="dg-sec" aria-labelledby="dg-terms">
              <h2 className="fl-h" id="dg-terms">
                Until <span>When it ends, and when it may close a quiet item</span> <GuideMark at="agents-alone#when-it-ends" />
              </h2>
              <div className="dg-terms">
                <label>
                  Last day
                  <input className="field" type="date" name="ends" min={m.today} value={ends} onChange={(e) => setEnds(e.currentTarget.value)} required />
                </label>
                <label>
                  Days with no change before it may close an item
                  <input className="field" type="number" name="quiet" min={1} max={365} value={quiet} onChange={(e) => setQuiet(e.currentTarget.value)} />
                </label>
              </div>
            </section>
            <WriteError text={error} />
            <div className="dg-bar">
              <button className="btn primary" type="submit" disabled={busy}>
                {m.number !== null ? 'Save' : 'Let it work alone'}
              </button>
              <a className="btn" href={home}>
                Cancel
              </a>
              {m.number !== null ? (
                <>
                  <span className="sp" />
                  <button className="btn stop" type="button" disabled={busy} onClick={revoke}>
                    Revoke it now
                  </button>
                </>
              ) : null}
            </div>
          </div>
          <aside className="dg-side" aria-label="In plain words">
            <h2 className="fl-h">In plain words</h2>
            <div className="dg-plain" aria-live="polite">
              {plain.map((p) => (
                <p key={p}>{p}</p>
              ))}
            </div>
            {m.was ? (
              <>
                <h2 className="fl-h">Changed from now</h2>
                <ul className="dg-diff" aria-live="polite">
                  {changed.length ? (
                    changed.flatMap((a) => [
                      <li key={`${a.act}-del`} className="del">{`- ${a.words}: ${DIFF_WORDS[m.was![a.act]]}`}</li>,
                      <li key={`${a.act}-add`} className="add">{`+ ${a.words}: ${DIFF_WORDS[shown[a.act]]}`}</li>,
                    ])
                  ) : (
                    <li className="same">Nothing yet</li>
                  )}
                </ul>
              </>
            ) : null}
          </aside>
        </div>
      </form>
    </div>
  );
}
