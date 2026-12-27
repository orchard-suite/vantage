/**
 * The List (VAN-5044 point 4): every open item in view, as the map slices
 * it. By when, the groups run from now to later, each run of time under
 * one heading; the reader's own asks come first and open in the Inbox. A
 * group shows its first rows and opens in place; work that only waits, or
 * sits on the shelf, opens as its heading. A tick picks a row, or a whole
 * group, for the panel the map's tiles share. At the all zoom the page
 * holds what waits on the reader and counts the rest, so each program
 * folds to one row of counts, and its rows load and group when it opens.
 */
import type { Lens, WorkRow } from '../../../hub/src/web/orchestrate-work-model.ts';
import type { WorkGroup } from '../../../hub/src/prefs/orchestrate.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import type { UpkeepAnswer } from '../../../hub/src/desk/upkeep.ts';
import { dock } from '../frame/dock-store.ts';
import { send } from '../lib/api.ts';
import { count, groupsOf, rowFacts, stateCounts, STATE_COLOR, STATE_WORD, sumsIn, type Field, type GroupAct, type ListGroup, type Place, type Said } from './orchestrate-field.ts';
import { useSteps } from './orchestrate-acts.tsx';
import { visit, type Visit } from './orchestrate-visit.ts';

/** How the List names a program's fold in the visit, by its place id. */
export const PLACE = 'place:';

/** Rows a group shows once it is opened, and when only the picked show. */
const OPENED = 24;
const ONLY = 8;

const tone = (s: Said): string | undefined => s.tone && `is-${s.tone}`;

/** A box that picks one row, or every row of a group: ticked, part ticked, or not. */
function Tick({ keys, picks, name }: { readonly keys: readonly string[]; readonly picks: ReadonlySet<string>; readonly name: string }) {
  if (!keys.length) return <span className="om-ck off" aria-hidden="true" />;
  const n = keys.filter((k) => picks.has(k)).length;
  const all = n === keys.length;
  return (
    <button type="button" role="checkbox" className="om-ck" aria-checked={all ? true : n ? 'mixed' : false} aria-label={`Pick ${name}`} onClick={() => visit.pick(keys)}>
      {all ? <Icon name="check" size={11} /> : null}
    </button>
  );
}

function Row({ r, lens, group, picked, picks, where, zoom, yours }: { readonly r: WorkRow; readonly lens: Lens; readonly group: string; readonly picked: boolean; readonly picks: ReadonlySet<string>; /** The epic or the place it sits in, where the page does not already say it. */ readonly where: string; readonly zoom?: string | undefined; readonly yours: boolean }) {
  return (
    <div className={`om-row${picked ? ' pick' : ''}`} role="listitem">
      <Tick keys={r.off ? [] : [r.key]} picks={picks} name={r.title} />
      <span className={`d ${r.state}`} style={{ background: `var(${STATE_COLOR[r.state]})` }} title={STATE_WORD[r.state]} />
      <span className="t">
        {yours ? null : <span className="key">{r.key}</span>}
        <a href={r.href}>{r.title}</a>
      </span>
      <span className="fx">
        {rowFacts(r, lens, group).map((s) => (
          <span key={s.text} className={tone(s)}>
            {s.text}
          </span>
        ))}
      </span>
      {zoom ? (
        <a className="ep" href={zoom}>
          {where}
        </a>
      ) : (
        <span className="ep">{where}</span>
      )}
      {yours ? null : <span className="z">{r.size}</span>}
    </div>
  );
}

/** Starts what just came free, each at its first step; one that would not start says why. */
function StartFreed({ keys }: { readonly keys: readonly string[] }) {
  const s = useSteps();
  const start = (): Promise<boolean> =>
    s.run(async () => {
      const a = await send<UpkeepAnswer>('POST', '/api/v1/desk/upkeep/freed', { keys });
      if (a.refused.length) throw new Error(a.refused.join(' '));
    });
  return (
    <>
      <button type="button" className="btn sm" disabled={s.busy} onClick={() => void start()}>
        {keys.length > 1 ? `Start all ${keys.length}` : 'Start it'}
      </button>
      <WriteError text={s.error} />
    </>
  );
}

function Act({ a, zoomTo }: { readonly a: GroupAct; readonly zoomTo: (at: string) => string }) {
  if (a.kind === 'start-freed') return <StartFreed keys={a.keys} />;
  if (a.kind === 'sprout')
    return (
      <button type="button" className="go" onClick={() => dock.handOver(a.ask)}>
        {a.text} ›
      </button>
    );
  return (
    <a className="go" href={a.kind === 'inbox' ? '/inbox' : a.kind === 'zoom' ? zoomTo(a.at) : a.href}>
      {a.kind === 'zoom' ? 'Open' : a.text} ›
    </a>
  );
}

function Group({ g, v, zoomTo, rowOf }: { readonly g: ListGroup; readonly v: Visit; readonly zoomTo: (at: string) => string; readonly rowOf: (r: WorkRow, group: string) => React.ReactNode }) {
  const keys = g.rows.filter((r) => !r.off).map((r) => r.key);
  const opened = v.full[g.id];
  const folded = g.folded && !opened && !v.only;
  const cap = opened === 'all' ? g.rows.length : opened ? OPENED : v.only ? ONLY : g.cap;
  const picked = keys.filter((k) => v.picks.has(k)).length;
  const left = g.rows.length - cap;
  const inbox = g.act?.kind === 'inbox';
  const hint = picked && !v.only ? <span className="hn is-link">{picked} picked</span> : g.hint ? <span className={`hn${g.hint.tone ? ` is-${g.hint.tone}` : ''}`}>{g.hint.text}</span> : null;
  return (
    <section aria-label={`${g.name}: ${count(g.n, 'item')}`}>
      <div className="om-gh">
        <Tick keys={keys} picks={v.picks} name={`all of ${g.name}`} />
        <b className={g.you ? 'you' : undefined}>{g.name}</b>
        <span className="om-n">{g.n}</span>
        {hint}
        <span className="sp" />
        {folded ? (
          <button type="button" className="go" onClick={() => visit.open(g.id)}>
            Show ›
          </button>
        ) : g.act ? (
          <Act a={g.act} zoomTo={zoomTo} />
        ) : null}
      </div>
      {folded ? null : (
        <>
          {g.review ? (
            <p className="om-rv">
              {g.review.text}{' '}
              <button type="button" className="go" onClick={() => dock.handOver(g.review!.ask)}>
                Review them as a set
              </button>
            </p>
          ) : null}
          <div role="list">{g.rows.slice(0, cap).map((r) => rowOf(r, g.id))}</div>
          {left <= 0 ? null : inbox ? (
            <a className="om-more" href="/inbox">
              <b>{left} more</b> in the Inbox ›
            </a>
          ) : (
            <button type="button" className="om-more" onClick={() => visit.open(g.id)}>
              <b>{left} more</b>
            </button>
          )}
        </>
      )}
    </section>
  );
}

/** One program's open work at the all zoom, as its counts. */
interface Fold {
  readonly lane: string;
  readonly name: string;
  readonly open: number;
  readonly building: number;
  readonly ready: number;
  readonly snags: number;
}

/** Each program with open work, the most first, counted from its rows here and the counts of the rest. */
function foldsOf(f: Field, p: Place, rows: readonly WorkRow[], hidden: ReadonlySet<string>): Fold[] {
  const sums = sumsIn(f, p, hidden);
  return [...f.lanes]
    .map(([lane, name]): Fold => {
      const own = rows.filter((r) => r.lane === lane && !r.off && r.state !== 'you');
      const n = stateCounts(sums.filter((s) => s.lane === lane));
      const at = (st: WorkRow['state']): number => n[st] + own.filter((r) => r.state === st).length;
      const counted = Object.values(n).reduce((a, b) => a + b, 0);
      const snags = sums.filter((s) => s.lane === lane).reduce((sum, s) => sum + (s.snags ?? 0), 0) + own.reduce((sum, r) => sum + (r.snags ?? 0), 0);
      return { lane, name, open: counted + own.length, building: at('building'), ready: at('ready'), snags };
    })
    .filter((x) => x.open > 0)
    .sort((a, b) => b.open - a.open || a.name.localeCompare(b.name));
}

/** A program folded to its counts: opened, its rows load and group as its own zoom groups them. */
function PlaceFold({ x, opened, loading, children }: { readonly x: Fold; readonly opened: boolean; readonly loading: boolean; readonly children: React.ReactNode }) {
  return (
    <section aria-label={`${x.name}: ${count(x.open, 'item')}`}>
      <button type="button" className="om-pf" aria-expanded={opened} onClick={() => visit.toggle(`${PLACE}${x.lane}`)}>
        <Icon name="chevron" size={12} className="ch" />
        <b>{x.name}</b>
        <span className="c">
          {x.building ? (
            <span>
              <i className="is-building">{x.building}</i> building
            </span>
          ) : null}
          {x.ready ? (
            <span>
              <i className="is-watch">{x.ready}</i> ready
            </span>
          ) : null}
          {x.snags ? (
            <span>
              <i className="is-bad">{x.snags}</i> {x.snags === 1 ? 'snag' : 'snags'}
            </span>
          ) : null}
          <span>{x.open} open</span>
        </span>
      </button>
      {!opened ? null : loading ? (
        <div className="om-sk" role="status" aria-label={`Reading ${x.name}`}>
          <i />
          <i />
        </div>
      ) : (
        children
      )}
    </section>
  );
}

export function WorkList({ f, p, rows, by, lens, v, yours, zoomTo, loading }: { readonly f: Field; readonly p: Place; readonly rows: readonly WorkRow[]; readonly by: WorkGroup; readonly lens: Lens; readonly v: Visit; readonly yours: boolean; readonly zoomTo: (at: string) => string; /** The places whose rows are on the way. */ readonly loading: ReadonlySet<string> }) {
  // At the all zoom of a page that counts its work, what waits on the reader comes first, then each program folded.
  const folds = p.zoom === 'all' && f.outline ? foldsOf(f, p, rows, v.hidden) : undefined;
  const groups = groupsOf(f, p, folds ? rows.filter((r) => r.state === 'you') : rows, folds ? 'state' : by, lens, yours);
  const place = (r: WorkRow): string => f.lanes.get(r.lane ?? '') ?? '';
  // Its epic, or its program with none: nothing where the page or the group already says it.
  const where = (r: WorkRow): string => (yours ? place(r) : p.zoom === 'epic' || (p.zoom === 'program' && by === 'program') ? '' : r.epic && r.epic !== r.key ? (f.epics.get(r.epic)?.name ?? '') : place(r));
  const rowOf = (r: WorkRow, group: string): React.ReactNode => <Row key={r.off ? `${r.key} asks` : r.key} r={r} lens={lens} group={group} picks={v.picks} picked={!r.off && v.picks.has(r.key)} where={where(r)} yours={yours} zoom={!yours && p.zoom === 'all' && r.epic && f.epics.has(r.epic) ? zoomTo(r.epic) : undefined} />;
  let under: string | undefined;
  return (
    <div className="om-list">
      {groups.map((g) => {
        const heads = g.under && g.under.name !== under;
        under = g.under?.name;
        return (
          <div key={g.id} className="om-gr">
            {heads ? (
              <h2 className="om-gu">
                {g.under!.name}
                <span className="om-n">{g.under!.n}</span>
              </h2>
            ) : null}
            <Group g={g} v={v} zoomTo={zoomTo} rowOf={rowOf} />
          </div>
        );
      })}
      {folds?.length ? (
        <div className="om-gr">
          <div className="om-gh">
            <span className="om-ck off" aria-hidden="true" />
            <b>Programs</b>
            <span className="om-n">{folds.length}</span>
          </div>
          {folds.map((x) => {
            const opened = !!v.full[`${PLACE}${x.lane}`];
            const at: Place = { zoom: 'program', at: x.lane, lane: x.lane };
            const inside = opened && !f.counted.lanes.has(x.lane) ? groupsOf(f, at, rows.filter((r) => r.lane === x.lane && r.state !== 'you'), by, lens, yours) : [];
            return (
              <PlaceFold key={x.lane} x={x} opened={opened} loading={loading.has(x.lane) || (opened && f.counted.lanes.has(x.lane))}>
                {inside.map((g) => (
                  <Group key={g.id} g={{ ...g, id: `${x.lane}|${g.id}` }} v={v} zoomTo={zoomTo} rowOf={rowOf} />
                ))}
              </PlaceFold>
            );
          })}
        </div>
      ) : null}
      {groups.length || folds?.length ? null : <p className="om-none">Nothing here.</p>}
    </div>
  );
}
