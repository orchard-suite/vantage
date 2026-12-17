/**
 * The flow editor (VAN-3062): a row per stage past in delivery, each reached
 * by evidence or by an approval. Every change asks the hub to draw the
 * picture again, unsaved, with what keeps the path from saving and what a
 * save would touch (VAN-3179); Save writes
 * the kind's document through the flow API. A stage keeps its id once it
 * has one, so items in it stay put; a new stage takes one from its name.
 */
import { useEffect, useRef, useState } from 'react';
import type { FlowEditorModel } from '../../../hub/src/web/flow-page.ts';
import type { EvidenceEntry } from '@vantage/model';
import type { Stage } from '../../../hub/src/flow/shape.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { send } from '../lib/api.ts';
import { useWrite } from '../lib/write.ts';
import type { KindImpact } from '../../../hub/src/setup/impact.ts';
import { blocks, FlowImpact } from './flow-impact.tsx';
import { LifecycleEditor } from './flow-states.tsx';

type Evidence = EvidenceEntry;
type Entry = Stage['entry'];
/** A stage being edited; a fresh one takes its id from its name when the path is sent. */
/** A kind's flow in the API: its address with a colon for the slash, so it is one step of the path. */
const flowApi = (address: string): string => `/api/v1/kinds/${encodeURIComponent(address.replace('/', ':'))}/flow`;

export interface Draft {
  readonly id: string;
  readonly text: string;
  readonly entry: Entry;
  readonly description?: string | undefined;
  readonly fresh?: boolean;
}

const KINDS = { branch: 'A branch', release: 'A release tag', deployment: 'Deployed to', check: 'A check passes', test: 'Tests passed in', switch: 'Switched on for' } as const;
type EvidenceKind = keyof typeof KINDS;
const NAMED_BY: Readonly<Record<string, string>> = { author: 'anyone who writes the space', owner: "the item's owner", holder: 'whoever holds the item' };
const OPENING = ['planned', 'building', 'delivery', 'dropped'];

/** One piece of evidence of a kind, with its value, keeping whether it counts only where nothing deploys. */
function evidenceAs(kind: EvidenceKind, value: string, undeployed: boolean): Evidence {
  const flag = undeployed && (kind === 'branch' || kind === 'release') ? { undeployed: true as const } : {};
  return kind === 'branch' ? { branch: value, ...flag } : kind === 'release' ? { release: value, ...flag } : kind === 'check' ? { check: value } : kind === 'test' ? { test: value } : kind === 'switch' ? { switch: value } : { deployment: value };
}

const kindOf = (e: Evidence): EvidenceKind => (Object.keys(KINDS) as EvidenceKind[]).find((k) => e[k] !== undefined) ?? 'deployment';
const slugOf = (t: string): string => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-+$/g, '') || 'stage';

/** The path as the flow API takes it: each fresh stage named from its text, unique among the rest. */
export function payload(stages: readonly Draft[]): Omit<Draft, 'fresh'>[] {
  const taken = new Set(OPENING);
  for (const s of stages) if (!s.fresh) taken.add(s.id);
  return stages.map(({ fresh, ...s }) => {
    if (!fresh) return s;
    let id = slugOf(s.text);
    for (let n = 2; taken.has(id); n++) id = `${slugOf(s.text)}-${n}`;
    taken.add(id);
    return { ...s, id };
  });
}

/** Who answers for a stage (VAN-3064): the role whose approval takes an item on from it, else proof. */
const stageOwners = (next: Draft | undefined): string => (next?.entry.by === 'approval' ? `Answered for by ${next.entry.role || 'its approver'}` : next ? 'Proof moves it on' : 'The last stage');

const gateEntry = (): Entry => ({ by: 'approval', role: 'approver', approvers: [], selfApprove: true, sendBack: true });

function EvidenceRow({ e, onSet, onRemove }: { readonly e: Evidence; readonly onSet: (e: Evidence) => void; readonly onRemove: () => void }) {
  const kind = kindOf(e);
  const value = e[kind] ?? '';
  const flag = !!e.undeployed;
  return (
    <div className="fl-ev">
      <select aria-label="Kind of evidence" value={kind} onChange={(x) => onSet(evidenceAs(x.target.value as EvidenceKind, value, flag))}>
        {(Object.keys(KINDS) as EvidenceKind[]).map((k) => (
          <option key={k} value={k}>
            {KINDS[k]}
          </option>
        ))}
      </select>
      <input className="field" value={value} placeholder={kind === 'deployment' || kind === 'switch' ? 'production' : kind === 'release' ? 'v*' : kind === 'check' ? 'a check the kind declares' : kind === 'test' ? 'a pipeline, or *' : 'main or release/*'} {...(kind === 'deployment' || kind === 'switch' ? { list: 'fl-tiers' } : kind === 'check' ? { list: 'fl-checks' } : {})} aria-label={KINDS[kind]} onChange={(x) => onSet(evidenceAs(kind, x.target.value, flag))} />
      <label>
        <input
          type="checkbox"
          checked={flag}
          disabled={kind !== 'branch' && kind !== 'release'}
          onChange={(x) => onSet(evidenceAs(kind, value, x.target.checked))}
        />
        only where nothing deploys
      </label>
      <button className="btn ghost sm" type="button" aria-label="Remove this evidence" onClick={onRemove}>
        Remove
      </button>
    </div>
  );
}

function GateOptions({ g, onSet }: { readonly g: Extract<Entry, { by: 'approval' }>; readonly onSet: (g: Extract<Entry, { by: 'approval' }>) => void }) {
  const named = NAMED_BY[g.role];
  return (
    <div className="fl-gate-opts">
      <span className="caps">Role</span>
      <input className="field" value={g.role} list="fl-roles" aria-label="Who approves: a name of your own, or author, owner, or whoever is on it" onChange={(x) => onSet({ ...g, role: x.target.value })} />
      <span className="caps">Whoever is on it</span>
      <input
        className="field"
        defaultValue={g.approvers.join(', ')}
        placeholder={named ? `named by the role: ${named}` : 'ada@example.com, team:qa'}
        disabled={!!named}
        aria-label="Who approves"
        onChange={(x) =>
          onSet({
            ...g,
            approvers: x.target.value
              .split(',')
              .map((v) => v.trim())
              .filter(Boolean),
          })
        }
      />
      <span />
      <label>
        <input type="checkbox" checked={g.selfApprove} onChange={(x) => onSet({ ...g, selfApprove: x.target.checked })} />
        The person who submitted the work may approve it
      </label>
      <span />
      <label>
        <input type="checkbox" checked={g.sendBack} onChange={(x) => onSet({ ...g, sendBack: x.target.checked })} />
        An approver may send it back to Building with a note
      </label>
    </div>
  );
}

function StageRow({ s, i, count, owners, onSet, onMove, onRemove }: { readonly s: Draft; readonly i: number; readonly count: number; readonly owners: string; readonly onSet: (s: Draft) => void; readonly onMove: (d: number) => void; readonly onRemove: () => void }) {
  const entry = s.entry;
  const evidence = (list: readonly Evidence[]): void => onSet({ ...s, entry: { by: 'evidence', evidence: list } });
  return (
    <li className={`fl-stage-row${entry.by === 'approval' ? ' gate' : ''}`} data-stage={s.id}>
      <div>
        <input className="field" value={s.text} aria-label="Stage name" onChange={(x) => onSet({ ...s, text: x.target.value })} />
        <select aria-label="What puts an item here" value={entry.by} onChange={(x) => onSet({ ...s, entry: x.target.value === 'approval' ? gateEntry() : { by: 'evidence', evidence: [{ deployment: '' }] } })}>
          <option value="evidence">Reached by evidence</option>
          <option value="approval">Reached by an approval</option>
        </select>
      </div>
      {entry.by === 'approval' ? (
        <GateOptions g={entry} onSet={(g) => onSet({ ...s, entry: g })} />
      ) : (
        <div>
          {entry.evidence.map((e, k) => (
            <EvidenceRow key={k} e={e} onSet={(n) => evidence(entry.evidence.map((x, j) => (j === k ? n : x)))} onRemove={() => evidence(entry.evidence.filter((_, j) => j !== k))} />
          ))}
          <button className="btn ghost sm" type="button" onClick={() => evidence([...entry.evidence, { branch: '' }])}>
            Or other evidence
          </button>
        </div>
      )}
      <div className="fl-row-acts">
        <button className="btn ghost sm" type="button" disabled={i === 0} onClick={() => onMove(-1)}>
          Earlier
        </button>
        <button className="btn ghost sm" type="button" disabled={i === count - 1} onClick={() => onMove(1)}>
          Later
        </button>
        <button className="btn ghost sm" type="button" disabled={count === 1} onClick={onRemove}>
          Take out the stage
        </button>
      </div>
      <span className="fl-owners">{owners}</span>
      <div className="fl-row-extra" data-moves-into={s.id} />
    </li>
  );
}

const asDrafts = (stages: readonly Stage[], fresh: (s: Stage) => boolean): Draft[] => stages.map((s) => ({ ...s, ...(fresh(s) ? { fresh: true } : {}) }));

/** The one flow editor: a delivery path by its stages, or any lifecycle by its states and moves. */
export function FlowEditor({ m, onPicture }: { readonly m: FlowEditorModel; readonly onPicture: (svg: string) => void }) {
  const [states, setStates] = useState(!m.spec);
  if (!states) return <PathEditor m={m} onPicture={onPicture} onStates={() => setStates(true)} />;
  return (
    <section className="fl-edit" aria-labelledby="fl-edit-h">
      <h2 id="fl-edit-h">Change how it flows</h2>
      <p>
        {m.spec ? 'Change its states, what each one means, and the moves between them. Nothing changes until you save.' : m.intro}
        {m.document ? (
          <>
            {' '}
            <a className="link" href={m.document}>
              Open its document
            </a>
            .
          </>
        ) : null}
      </p>
      {m.spec ? (
        <div className="fl-templates">
          <button className="btn sm" type="button" onClick={() => setStates(false)}>
            Edit it as a delivery path
          </button>
        </div>
      ) : null}
      <LifecycleEditor m={m} onPicture={onPicture} />
    </section>
  );
}

function PathEditor({ m, onPicture, onStates }: { readonly m: FlowEditorModel; readonly onPicture: (svg: string) => void; readonly onStates: () => void }) {
  const w = useWrite();
  const [stages, setStages] = useState<readonly Draft[]>(() => asDrafts(m.spec?.stages ?? [], () => false));
  const [problems, setProblems] = useState('');
  const [impact, setImpact] = useState<KindImpact | undefined>(undefined);
  const touched = useRef(false);
  const change = (next: readonly Draft[]): void => {
    touched.current = true;
    setStages(next);
  };
  useEffect(() => {
    if (!touched.current) return;
    let gone = false;
    const t = setTimeout(() => {
      send<{ svg: string; problems?: string[]; impact?: KindImpact }>('POST', `${flowApi(m.address)}/preview`, { stages: payload(stages) })
        .then((j) => {
          if (gone) return;
          onPicture(j.svg);
          setProblems((j.problems ?? []).join(' '));
          setImpact(j.impact);
        })
        .catch((e: unknown) => !gone && setProblems(e instanceof Error ? e.message : 'The path cannot be drawn yet.'));
    }, 250);
    return () => {
      gone = true;
      clearTimeout(t);
    };
  }, [stages, m.address, onPicture]);
  const template = (t: 'expedited' | 'gated'): void => {
    if (stages.length && !window.confirm(`Replace the stages here with the ${t} template? Nothing changes until you save.`)) return;
    change(asDrafts(m.templates[t].stages, (s) => !m.spec?.stages.some((x) => x.id === s.id)));
  };
  const before = (...add: Draft[]): void => {
    const at = Math.max(0, stages.length - 1);
    change([...stages.slice(0, at), ...add, ...stages.slice(at)]);
  };
  const move = (i: number, d: number): void => {
    const j = i + d;
    if (j < 0 || j >= stages.length) return;
    const next = [...stages];
    [next[i], next[j]] = [next[j]!, next[i]!];
    change(next);
  };
  return (
    <section className="fl-edit" aria-labelledby="fl-edit-h">
      <h2 id="fl-edit-h">Change how it flows</h2>
      <p>
        {m.intro}
        {m.document ? (
          <>
            {' '}
            <a className="link" href={m.document}>
              Open its document
            </a>
            .
          </>
        ) : null}
      </p>
      <div className="fl-templates" role="group" aria-label="Start from a template">
        <button className="btn sm" type="button" onClick={onStates}>
          Edit its states and moves
        </button>
        <span className="caps">Start from</span>
        <button className="btn sm" type="button" onClick={() => template('expedited')}>
          Expedited: ships on a production deployment
        </button>
        <button className="btn sm" type="button" onClick={() => template('gated')}>
          Gated: tested, approved, then shipped
        </button>
      </div>
      <div className="fl-fixed">
        <span className="pill">Planned</span>
        <Icon name="right" size={12} />
        <span className="pill">Building</span>
        <span className="none">its commits land</span>
        <Icon name="right" size={12} />
        <span className="pill">In delivery</span>
        <span className="none">a person reports it done, or a commit closes it</span>
      </div>
      <ol className="fl-stages">
        {stages.map((s, i) => (
          <StageRow key={i} s={s} i={i} count={stages.length} owners={stageOwners(stages[i + 1])} onSet={(n) => change(stages.map((x, j) => (j === i ? n : x)))} onMove={(d) => move(i, d)} onRemove={() => change(stages.filter((_, j) => j !== i))} />
        ))}
      </ol>
      <div className="fl-adds">
        <button className="btn sm" type="button" onClick={() => before({ fresh: true, id: '', text: 'In test', entry: { by: 'evidence', evidence: [{ deployment: 'test' }] } }, { fresh: true, id: '', text: 'Validated', entry: gateEntry() })}>
          <Icon name="plus" size={14} /> Add a test check
        </button>
        <button className="btn sm" type="button" onClick={() => before({ fresh: true, id: '', text: 'Deployed', entry: { by: 'evidence', evidence: [{ deployment: '' }] } })}>
          <Icon name="plus" size={14} /> Add a step that moves on its own
        </button>
      </div>
      {problems ? (
        <p className="fl-problems" role="status">
          {problems}
        </p>
      ) : null}
      <FlowImpact impact={impact} />
      <WriteError text={w.error} />
      <div className="fl-save">
        <button className="btn primary" type="button" disabled={w.busy || blocks(impact)} onClick={() => void w.run('POST', `${flowApi(m.address)}`, { stages: payload(stages), expectedVersion: m.version })}>
          Save this flow
        </button>
        <span className="none">Items keep their step. You cannot remove a step that items are in, or one a board or a saved query names.</span>
      </div>
      <datalist id="fl-roles">
        <option value="approver" />
        <option value="author" label="anyone who writes the space" />
        <option value="owner" label="the item's owner" />
      </datalist>
      <datalist id="fl-tiers">
        {m.tiers.map((e) => (
          <option key={e} value={e} />
        ))}
      </datalist>
      <datalist id="fl-checks">
        {m.checks.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
    </section>
  );
}
