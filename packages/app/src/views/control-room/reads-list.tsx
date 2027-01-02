/** The Instructions of everybody on a phone (VAN-5048), a person a row, the worst first; and where all of it comes from, on every width. */
import { useState } from 'react';
import { adminPersonHref, paneHref, type Scope } from '../../../../hub/src/web/admin-pane/paths.ts';
import { nameOf, type Shown } from '../../../../hub/src/web/admin-pane/facts.ts';
import { appOf, toolName } from '../../../../hub/src/web/admin-pane/person-facts.ts';
import { hueOf, isFull, piecesOf, wrongOf } from '../../../../hub/src/web/admin-pane/reads-facts.ts';
import type { PaneReads, PaneSource } from '../../../../hub/src/web/admin-pane/reads-shape.ts';
import { ordered, sortOf } from '../../../../hub/src/web/admin-pane/rows.ts';
import type { PaneModel } from '../../../../hub/src/web/admin-pane/shape.ts';
import { Dot, Meter, n, PlainTag } from './meter.tsx';
import { capital } from './reads-cells.tsx';

const FIRST = 14;
/** How many tools a row names before it counts the rest. */
const NAMED = 6;

export function ReadList({ x, reads }: { readonly x: Shown; readonly reads: PaneReads }) {
  const { m, s } = x;
  const [all, setAll] = useState(false);
  const people = ordered(m, x.people, sortOf(s.sort, 'reads'));
  return (
    <div className="ph-l">
      {people.slice(0, all ? people.length : FIRST).map((p) => {
        const r = reads.people[p.id]!;
        // The row says it has no department itself.
        const wrong = wrongOf(m, p).filter((w) => w.is !== 'none');
        return (
          <a key={p.id} className="pl" href={adminPersonHref(p.id, { month: s.month })}>
            <b>{p.name}</b>
            <span className={isFull(reads, r) ? 'num near' : 'num'}>{n(r.total)}</span>
            <small>{p.depts[0] ? [nameOf(m, 'dept', p.depts[0]), capital(r.persona ?? 'default')].join(', ') : m.departments.length ? 'No department' : capital(r.persona ?? 'default')}</small>
            <Meter pieces={piecesOf(reads, r)} budget={reads.budget} />
            {wrong.length ? (
              <span className="wr">
                {wrong.map((w) => (
                  <b key={w.is} className={w.tone === 'bad' ? 'b' : 'w'}>
                    {w.says}
                  </b>
                ))}
              </span>
            ) : null}
          </a>
        );
      })}
      {people.length ? null : <p className="bnone">Nobody here.</p>}
      {!all && people.length > FIRST ? (
        <button type="button" className="pl pl-all" onClick={() => setAll(true)}>
          Show all {n(people.length)}
        </button>
      ) : null}
    </div>
  );
}

const None = () => <span className="mut">None</span>;

/** How much a source adds: a number where everybody reads the same of it, and the most of it where that differs. */
function Size({ s }: { readonly s: PaneSource }) {
  if (s.silent) return <span className="noneyet">None yet</span>;
  if (!s.chars) return <None />;
  return s.kind === 'personas' ? `0 to ${n(s.chars)}` : s.kind === 'spaces' || s.kind === 'own' ? `up to ${n(s.chars)}` : n(s.chars);
}

const wrote = (s: PaneSource): string => (s.version && s.chars ? `. ${s.by ? `${s.by} wrote version ${s.version}` : `Version ${s.version}`}${s.on ? `, ${s.on}` : ''}` : '');

/** Every source, in the order an agent reads it, with the tools that come with its words. */
export function Sources({ m, s, reads }: { readonly m: PaneModel; readonly s: Scope; readonly reads: PaneReads }) {
  return (
    <div className="bpans">
      <section className="bpan full srcs">
        <div className="ph">
          <h2>Where it comes from</h2>
          <span className="mut">in the order an agent reads it</span>
        </div>
        <div className="sr hdx">
          <span />
          <span className="a">Handed out by</span>
          <span className="w">Characters</span>
          <span className="t">Tools that come with it</span>
          <span className="c">People</span>
        </div>
        {reads.sources.map((x) => (
          <a key={x.id} className="sr" href={paneHref({ ...s, sheet: `source:${x.id}` })}>
            <Dot hue={hueOf(x)} />
            <span className="a">
              <b>{x.name}</b>
              <small>
                {x.whom}
                {wrote(x)}
              </small>
            </span>
            <span className="w">
              <Size s={x} />
            </span>
            <span className="t">
              {x.tools.length || x.skills.length ? null : <None />}
              {x.tools.slice(0, NAMED).map((t) => (
                <PlainTag key={t} name={toolName(m, t)} app={appOf(m, t)} />
              ))}
              {x.tools.length > NAMED ? <small className="sk">and {x.tools.length - NAMED} more</small> : null}
              {x.skills.length ? <small className="sk">{x.skills.length === 1 ? '1 skill' : `${x.skills.length} skills`}</small> : null}
            </span>
            <span className="c">
              {n(x.has)}
              <em> {x.has === 1 ? 'person' : 'people'}</em>
              {x.miss.length ? <small className="warn">{n(x.miss.length)} missing</small> : null}
            </span>
          </a>
        ))}
      </section>
    </div>
  );
}
