/**
 * What an item's page leads with (VAN-5044), as item-model.ts lays it out:
 * the trail of what it is part of, each step by its title; when it should
 * be done, as a heading with its range on a line from today and what the
 * range rests on; the path to its done, lane by lane; and the work it waits
 * on and frees, each with the state it stands in.
 */
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import type { LinkGroup } from '../../../hub/src/tracking/related.ts';
import { Icon } from '../kit/icon.tsx';
import { Ring } from '../kit/marks.tsx';

type Of<K extends keyof ItemModel> = NonNullable<ItemModel[K]>;

/** The trail from the top down to its parent, each step by its title, its key on hover. */
export function PartOf({ p }: { readonly p: Of<'partOf'> }) {
  const steps = [...p.above, p.parent];
  return (
    <nav className="cs-part" aria-label="Part of">
      <ol>
        {steps.map((x, i) => (
          <li key={x.key}>
            {i ? <Icon name="right" size={12} /> : null}
            <a href={x.url} title={x.key}>
              {x.title}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** When it should be done: the heading in the display face, the range on a line from today, and its basis. */
export function Forecast({ f }: { readonly f: Of<'forecast'> }) {
  const r = f.range;
  return (
    <section className="it-fc" id="forecast" aria-labelledby="w-fc" data-review={f.review || undefined}>
      <div className="it-fc-h">
        <h2 id="w-fc">{f.head}</h2>
        {f.sub ? <span className="it-fc-sub">{f.sub}</span> : null}
      </div>
      {r ? (
        <div className="it-fc-line" role="img" aria-label={`Likely ${r.likelyText}, almost surely by ${r.surelyText}`}>
          <i className="it-fc-today" />
          {/* A range too narrow to see is the likely tick alone, never a pill beside it. */}
          {r.surely - r.likely >= 0.01 ? <i className="it-fc-band" style={{ left: `${r.likely * 100}%`, width: `${(r.surely - r.likely) * 100}%` }} /> : null}
          <i className="it-fc-p50" style={{ left: `${r.likely * 100}%` }} />
          <span className="it-fc-l it-fc-l0">today</span>
          {r.likely > 0.12 ? (
            <span className="it-fc-l" style={{ left: `${r.likely * 100}%` }}>
              {r.likelyText}
            </span>
          ) : null}
          {r.surely > 0.12 && (r.surely - r.likely > 0.12 || r.likely <= 0.12) ? (
            <span className="it-fc-l" style={{ left: `${r.surely * 100}%` }}>
              {r.surelyText}
            </span>
          ) : null}
        </div>
      ) : null}
      <p className="it-fc-basis" dangerouslySetInnerHTML={{ __html: f.basis.html }} />
    </section>
  );
}

const MARK: Readonly<Record<string, string>> = { target: 'This item', part: 'Its part', started: 'Started', wait: 'Waited on' };

/** Every step to its done: the person steps first, then each lane with its steps in the order they run. */
export function Path({ p }: { readonly p: Of<'path'> }) {
  return (
    <section className="it-path" id="path" aria-labelledby="w-path">
      <div className="it-path-h">
        <h3 id="w-path">The path to done</h3>
        <span>{p.head}</span>
      </div>
      <p className="it-path-time">{p.time}</p>
      {p.person.length ? (
        <div className="it-path-person">
          <h4>First, a person</h4>
          <ul>
            {p.person.map((s) => (
              <li key={s.html} dangerouslySetInnerHTML={{ __html: s.html }} />
            ))}
          </ul>
        </div>
      ) : null}
      <div className="it-path-lanes">
        {p.lanes.map((l, i) => (
          <div className="it-path-lane" key={`${i}:${l.name}`}>
            <h4>
              {l.url ? <a href={l.url}>{l.name}</a> : l.name}
              <span>{l.note}</span>
            </h4>
            <ol>
              {l.steps.map((s, j) => (
                <li key={s.key ?? `${j}`} data-why={s.why}>
                  <Ring cls={s.cls} />
                  {s.url ? (
                    <a href={s.url} title={s.key}>
                      {s.title}
                    </a>
                  ) : (
                    <span className="t">{s.title}</span>
                  )}
                  <span className="st">{MARK[s.why] ?? s.state}</span>
                  <span className="end">{s.ends}</span>
                </li>
              ))}
            </ol>
            {l.more ? <p className="it-path-more">and {l.more} more</p> : null}
          </div>
        ))}
      </div>
      {p.moreLanes ? <p className="it-path-more">and {p.moreLanes} more lanes</p> : null}
    </section>
  );
}

/** The groups of work this item waits on and frees, which lead the page; the rest of its links stay in the fold. */
export const CHAIN = new Set(['Waits on', 'Frees']);

/** The work it waits on and the work it frees, each with its state. */
export function Chain({ groups }: { readonly groups: readonly LinkGroup[] }) {
  const shown = groups.filter((g) => CHAIN.has(g.label));
  if (!shown.length) return null;
  return (
    <section className="it-chain" aria-label="What it waits on and frees">
      {shown.map((g) => (
        <div key={g.label}>
          <h3>{g.label}</h3>
          <ul>
            {g.targets.map((t) => (
              <li key={t.text}>
                {t.state ? <Ring cls={t.state.cls} /> : null}
                {t.url ? (
                  <a className="key" href={t.url}>
                    {t.text}
                  </a>
                ) : (
                  <span className="key">{t.text}</span>
                )}
                {t.title ? <span className="t">{t.title}</span> : null}
                {t.state ? <span className="st">{t.state.text}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
