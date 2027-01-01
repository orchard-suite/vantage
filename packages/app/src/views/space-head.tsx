/**
 * What heads every page of a space (space-head.ts reads it): a visiting
 * admin's banner, a locked space's line, the header with its level and the
 * reader's access, a copy's source, and the copies under it; and the
 * owner's and program's scopes with their profiles.
 */
import { Alert } from '../kit/alert.tsx';
import type { ReactNode } from 'react';
import type { ScopeCard, SpaceHead, SpaceLink } from '../../../hub/src/web/space-head.ts';
import { spaceSettingsHref } from '../../../hub/src/web/settings-model.ts';
import { moveReportHref, percentAcross } from '../../../hub/src/web/space-words.ts';
import { SCOPE_AXIS } from '../../../hub/src/web/room-words.ts';
import { Icon } from '../kit/icon.tsx';
import { PageHeader } from '../kit/marks.tsx';

const KIND_WORD: Record<SpaceHead['kind'], string> = { personal: 'personal space', team: 'team space', area: 'area' };

const SpaceA = ({ s }: { readonly s: SpaceLink }) => (
  <a className="link" href={`/w/${encodeURIComponent(s.slug)}`}>
    {s.name}
  </a>
);

/** The mark a thing copied from a tracker wears. */
const TrackerMark = ({ tracker }: { readonly tracker: string }) => (
  <span className="src-mark" title={`From ${tracker}`} role="img" aria-label={`From ${tracker}`}>
    <Icon name="jira" size={14} />
  </span>
);

/** What sits above the header: a banner for a visiting admin, and the line that says why a locked space takes no change. */
export function SpaceAbove({ h }: { readonly h: SpaceHead }) {
  return (
    <>
      {h.visiting ? <Alert keep={`vantage.visiting-help.${h.kind}`}>{`You see this ${h.readers === 'person' || h.readers === 'cleared' ? 'restricted area' : KIND_WORD[h.kind]} as a Platform admin. It is not shared with you, so it stays out of your sidebar. Find it again in Admin, under `}<a href="/admin/workspaces">Spaces</a>.</Alert> : null}
      {h.lock ? (
        <Alert tone="info" icon="lock" closable={false}>
          {h.lock.kind === 'mirror' ? (
            <>
              Copied from {h.lock.tracker} project <b>{h.lock.project}</b>. Edit it there until you switch over.
              {h.lock.sister ? (
                <>
                  {' '}
                  New work goes in <SpaceA s={h.lock.sister} />.
                </>
              ) : null}
            </>
          ) : (
            <>
              Read-only. Its owner or a Platform admin can turn this off in <a href={spaceSettingsHref(h.slug)}>its settings</a>.
            </>
          )}
        </Alert>
      ) : null}
    </>
  );
}

type Copy = SpaceHead['copies'][number];
type Carried = NonNullable<NonNullable<SpaceHead['mirror']>['carried']>;

/** How much of what the team uses in its tracker comes across, as a link to the report that says which. */
const Across = ({ slug, c }: { readonly slug: string; readonly c: Carried }) => (
  <a className="link" href={moveReportHref(slug)} title={`${c.across} of the ${c.total} things the team uses there come across`}>
    {percentAcross(c)} comes across
  </a>
);

/** The copies under it in one line for each tracker, each project its copy's link, then any other space under it by name. */
function Copies({ copies }: { readonly copies: readonly Copy[] }) {
  const groups = new Map<string, { readonly tracker: string; readonly live: boolean; readonly rows: { readonly slug: string; readonly name: string; readonly project: string; readonly carried?: Carried }[] }>();
  for (const c of copies) {
    if (!c.from) continue;
    const key = `${c.from.tracker}\n${c.from.live}`;
    const g = groups.get(key) ?? { tracker: c.from.tracker, live: c.from.live, rows: [] };
    g.rows.push({ slug: c.slug, name: c.name, project: c.from.project, ...(c.from.carried ? { carried: c.from.carried } : {}) });
    groups.set(key, g);
  }
  const plain = copies.filter((c) => !c.from);
  return (
    <ul className="ws-mirrors" aria-label="Copies">
      {[...groups.values()].map(({ tracker, live, rows }) => {
        // The team's one number: every copy's things together, opening the report of the copy that is furthest behind.
        const read = rows.flatMap((c) => (c.carried ? [{ slug: c.slug, ...c.carried }] : []));
        const behind = read.sort((a, b) => a.across / a.total - b.across / b.total)[0];
        const all = read.reduce((n, c) => ({ across: n.across + c.across, total: n.total + c.total }), { across: 0, total: 0 });
        return (
          <li key={`${tracker}${live}`}>
            <TrackerMark tracker={tracker} />
            <span>
              {`${live ? 'Work from' : 'Moved from'} ${rows.length === 1 ? `${tracker} project` : `${rows.length} ${tracker} projects`} `}
              {rows.map((c, i) => (
                <span key={c.slug}>
                  {i ? ', ' : ''}
                  <a className="link" href={`/w/${encodeURIComponent(c.slug)}`} title={c.name}>
                    {c.project}
                  </a>
                </span>
              ))}
              {behind ? (
                <>
                  {' · '}
                  <Across slug={behind.slug} c={all} />
                </>
              ) : null}
            </span>
          </li>
        );
      })}
      {plain.map((x) => (
        <li key={x.slug}>
          <SpaceA s={x} />
          <span>a space under this one</span>
        </li>
      ))}
    </ul>
  );
}

/** The pills, then a copy's source and the space it sits under, then the copies under it; `quiet` keeps only the pills that warn, as the Overview's first screen does (VAN-5067). */
export function SpaceBadges({ h, quiet }: { readonly h: SpaceHead; readonly quiet?: boolean }) {
  return (
    <>
      {h.pills.filter((p) => !quiet || p.warn).map((p) => (
        <span key={p.word} className={`pill${p.warn ? ' warn' : ''}`} {...(p.title ? { title: p.title } : {})}>
          {p.word}
        </span>
      ))}
      {h.mirror || h.under ? (
        <div className="ws-meta">
          {h.mirror ? (
            <span>
              <TrackerMark tracker={h.mirror.tracker} /> {h.mirror.live ? 'Copied from' : 'Moved from'} {h.mirror.tracker} {h.mirror.project}
              {h.mirror.carried ? (
                <>
                  {' · '}
                  <Across slug={h.slug} c={h.mirror.carried} />
                </>
              ) : null}
            </span>
          ) : null}
          {h.under ? (
            <span>
              Under <SpaceA s={h.under} />
            </span>
          ) : null}
        </div>
      ) : null}
      {h.copies.length ? <Copies copies={h.copies} /> : null}
    </>
  );
}

/** Where a space sits and who can see it, as the Overview's About this says it, above who shared its page. */
export function SpaceAbout({ h, from }: { readonly h: SpaceHead; readonly from?: string | undefined }) {
  const said = [h.where, ...h.pills.filter((p) => !p.warn).map((p) => p.title ?? p.word)].filter((x): x is string => !!x);
  return (
    <>
      {said.map((x) => (
        <p key={x}>{x}</p>
      ))}
      {from ? <p>{from}</p> : null}
    </>
  );
}

/** A space's header: its tile, name, and the lines under it. */
export function SpaceHeader({ h, sub, actions, about, mode, line }: { readonly h: SpaceHead; readonly sub: readonly ReactNode[]; readonly actions?: ReactNode; readonly about?: ReactNode; readonly mode?: ReactNode; readonly line?: ReactNode }) {
  return <PageHeader tile={{ form: 'space', name: h.name, slug: h.slug }} title={h.name} sub={sub} {...(actions ? { actions } : {})} {...(about ? { about } : {})} {...(mode ? { mode } : {})} {...(line ? { line } : {})} />;
}

function Scope({ s }: { readonly s: ScopeCard }) {
  const [label, verb] = SCOPE_AXIS[s.axis];
  return (
    <section className="ws-scope" aria-label={label}>
      <p>
        {verb} <b>{s.name}</b>
        {s.above.map((a) => `, in ${a}`).join('')}
      </p>
      {s.fields.length ? (
        <dl className="ws-profile">
          {s.fields.map((f) => (
            <div key={f.title}>
              <dt>{f.title}</dt>
              <dd>
                {f.value}
                {f.from ? <span className="inherited">Inherited from {f.from}</span> : null}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
    </section>
  );
}

/** The owner's scope and the program's, side by side when there are both. */
export function Scopes({ scopes }: { readonly scopes: readonly ScopeCard[] }) {
  if (!scopes.length) return null;
  const cards = scopes.map((s) => <Scope key={s.axis} s={s} />);
  return scopes.length > 1 ? <div className="ws-scopes">{cards}</div> : <>{cards}</>;
}
