/**
 * The Health room in the admin console (VAN-5048, VAN-3107): whether
 * everything the hub does is normal, and what is hurting. The verdict and
 * a box for every check, Needs a look worst first, where the time goes
 * down to the statement (admin-load-time.tsx), then every check by family,
 * each a fold (admin-load-folds.tsx), with the hub's own parts and the
 * budgets in theirs. The hub's model holds every number and word; this
 * draws it.
 */
import { useState, type MouseEvent } from 'react';
import { flushSync } from 'react-dom';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { LookRow, SeaGroup } from '../../../hub/src/web/admin-load-checks.ts';
import { PageHeader } from '../kit/marks.tsx';
import { Segmented } from '../kit/controls.tsx';
import { CallButton } from '../kit/settings.tsx';
import { HealthParts, TopSearches } from './admin-health.tsx';
import { Budgets } from './admin-load-budgets.tsx';
import { Fold } from './admin-load-folds.tsx';
import { Mark, Spark } from './admin-load-kit.tsx';
import { TimePanel } from './admin-load-time.tsx';

type Load = ViewOf<'admin-health'>;
/** Opens a fold and brings a place inside it into view. */
type Go = (fold: string, target?: string) => (e: MouseEvent) => void;

const many = (n: number, one: string, more: string): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : more}`;

function Sea({ sea, go }: { readonly sea: readonly SeaGroup[]; readonly go: Go }) {
  return (
    <div className="ld-sea">
      {sea.map((g) => (
        <div key={g.id} className="ld-g" role="group" aria-label={`${g.title}: ${many(g.n, 'check', 'checks')}${g.over ? `, ${g.over} over budget` : ''}${g.off ? `, ${g.off} outside normal` : ''}${g.few ? `, ${g.few} not judged` : ''}`}>
          <a className="ld-gl" href={`#${g.id}`} onClick={go(g.id)}>
            <span>{g.title}</span>
            <small>{g.n}</small>
            {g.over ? <b className="bad">{g.over} over budget</b> : null}
            {g.off ? <b className="warn">{g.off} outside normal</b> : null}
            {g.few ? <b className="few">{g.few} not judged</b> : null}
          </a>
          <div className="ld-gc">
            {g.chips
              ? g.chips.map((c) => (
                  <a key={c.href} className="ld-chip" href={c.href} onClick={go(g.id, c.href.slice(1))}>
                    <i className={`ld-c ${c.tone}`} />
                    {c.label}
                  </a>
                ))
              : (g.boxes ?? []).map((c, i) => <i key={i} className={`ld-c ${c.tone}`} title={c.title} />)}
          </div>
        </div>
      ))}
    </div>
  );
}

function Look({ l, go }: { readonly l: LookRow; readonly go: Go }) {
  const fold = l.href.slice(1).startsWith('hl-') ? 'parts' : l.href.slice(1);
  return (
    <details className={`ld-lk ${l.tone}`}>
      <summary>
        <div className="ld-lkr">
          <Mark tone={l.tone} />
          <div className="ld-ln">
            <b className="ld-mono">{l.name}</b>
            <small>{l.family}</small>
          </div>
          <div className="ld-lv">
            <b>{l.number}</b>
            <small>{l.against}</small>
          </div>
          <div className="ld-ls">
            {l.spark.length ? <Spark values={l.spark} tone={l.tone} /> : null}
            <small>{l.change}</small>
          </div>
          <div className="ld-lw">{l.seen}</div>
        </div>
      </summary>
      <div className="ld-open">
        {l.why ? (
          <dl>
            <dt>Why it costs</dt>
            <dd>{l.why}</dd>
            <dt>What you can do</dt>
            <dd>
              <ul>
                {(l.fixes ?? []).map((x, i) => (
                  <li key={i}>{x}</li>
                ))}
              </ul>
            </dd>
          </dl>
        ) : null}
        <div>
          <a href={l.href} onClick={go(fold, l.href.slice(1))}>
            Its row under Every check
          </a>
        </div>
      </div>
    </details>
  );
}

export function AdminHealth({ view: m }: { readonly view: Load }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(m.folds.filter((f) => f.open).map((f) => f.id)));
  const [judged, setJudged] = useState(false);
  const toggle = (id: string, on: boolean): void =>
    setOpen((s) => {
      if (s.has(id) === on) return s;
      const next = new Set(s);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const go: Go = (fold, target = fold) => (e) => {
    e.preventDefault();
    flushSync(() => toggle(fold, true));
    document.getElementById(target)?.scrollIntoView({ block: 'start' });
  };
  const v = m.verdict;
  return (
    <div className="adm">
      <PageHeader
        tile={{ form: 'icon', icon: 'monitor' }}
        title="Health"
        sub={[`Is everything the hub does normal, and if not, what is hurting. Counted each minute, last at ${m.at}.`]}
        actions={<Segmented label="Window" options={m.windows.map((w) => ({ label: w.label, href: `?hours=${w.hours}`, pressed: m.hours === w.hours }))} />}
      />
      <div className="ld-room">
        <div className="ld-verdict">
          <span className="ld-big">
            <b>{v.ok.toLocaleString('en-US')}</b> of {v.total.toLocaleString('en-US')} normal
          </span>
          {v.over ? <span className="ld-pill bad">{v.over} over budget</span> : null}
          {v.off ? <span className="ld-pill warn">{v.off === 1 ? '1 outside its normal' : `${v.off} outside their normal`}</span> : null}
          {v.few ? <span className="ld-pill few">{v.few.toLocaleString('en-US')} not judged</span> : null}
          <button type="button" className="ld-how" aria-expanded={judged} onClick={() => setJudged(!judged)}>
            How a check is judged
          </button>
          {judged ? (
            <p className="ld-judged">
              A check is one thing the hub does or holds: a route, a loop, a table. Each of its numbers is held to a budget and to its own normal, the range most of its days fell in over the last four weeks. A check is red when a number is at or past its budget, amber when a number passed its own normal by a clear margin, and green
              otherwise. A number with too few calls to say anything is shown and never judged, and a check whose leading number is one is gray, not green. A thing too small to cost anything, such as a table of a few rows, is normal and says so. Budgets are set in the Budgets fold, under Every check.
            </p>
          ) : null}
        </div>
        <Sea sea={m.sea} go={go} />
        <p className="ld-stats">
          {m.stats.map(([n, t]) => (
            <span key={t}>
              <b>{n}</b>
              {t}
            </span>
          ))}
        </p>

        <h2 className="ld-h" id="look">
          Needs a look <small>{m.looks.length}</small>
        </h2>
        <p className="ld-say">Every check that is red or amber, worst first.</p>
        <div className="ld-lks">{m.looks.length ? m.looks.map((l, i) => <Look key={i} l={l} go={go} />) : <p className="ld-none">No check is red or amber.</p>}</div>

        <h2 className="ld-h" id="time">
          Where the time goes
        </h2>
        <p className="ld-say">Every {m.hours > 168 ? 'day' : 'hour'} the hub worked, split down to the statement. Pick {m.hours > 168 ? 'a day' : 'an hour'}, then a block.</p>
        <TimePanel t={m.time} />

        <h2 className="ld-h" id="checks">
          Every check <small>{v.total.toLocaleString('en-US')}</small>
        </h2>
        <p className="ld-say">Each number has its own bar and its own color. The line on a bar is its budget.</p>
        <div className="ld-folds">
          {m.folds.map((f) => (
            <Fold key={f.id} f={f} open={open.has(f.id)} onToggle={(on) => toggle(f.id, on)}>
              {f.id === 'parts' ? (
                <div className="ld-in">
                  <HealthParts h={m.health} />
                </div>
              ) : f.id === 'budgets' ? (
                <Budgets b={m.budgets} />
              ) : f.id === 'database' ? (
                <div className="ld-in">
                  <p className="st-note">
                    {m.counted}. <CallButton label="Count now" method="POST" url="/api/v1/admin/load/census" />
                  </p>
                </div>
              ) : null}
            </Fold>
          ))}
        </div>

        <h2 className="ld-h" id="searches">
          Top searches
        </h2>
        <p className="ld-say">What people and agents looked for most{m.health.searches ? ` since ${m.health.searches.since}` : ''}. Who asked is never kept, and words from personal and restricted spaces are left out.</p>
        <TopSearches s={m.health.searches} />
      </div>
    </div>
  );
}
