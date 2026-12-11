/**
 * What heads every page of a space (space-head.ts reads it): a visiting
 * admin's banner, a locked space's line, the header with its level and the
 * reader's access, a copy's source, and the copies under it; and the
 * owner's and program's scopes with their profiles.
 */
import type { ReactNode } from 'react';
import type { ScopeCard, SpaceHead, SpaceLink } from '../../../hub/src/web/space-head.ts';
import { SCOPE_AXIS } from '../../../hub/src/web/room-words.ts';
import { Icon } from '../kit/icon.tsx';
import { PageHeader } from '../kit/marks.tsx';

const KIND_WORD: Record<SpaceHead['kind'], string> = { personal: 'personal space', team: 'workspace', area: 'restricted area' };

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
      {h.visiting ? (
        <div className="banner">
          <span>You see this {KIND_WORD[h.kind]} as a Platform admin. It is not shared with you, so it stays out of your sidebar. Find it again in Admin, under Workspaces.</span>
        </div>
      ) : null}
      {h.lock ? (
        <p className="ws-lock" role="note">
          <Icon name="lock" size={15} />
          <span>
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
              'Read-only. Its owner or a Platform admin can turn this off in Settings.'
            )}
          </span>
        </p>
      ) : null}
    </>
  );
}

/** The pills, then a copy's source and the space it sits under, then the copies under it. */
export function SpaceBadges({ h }: { readonly h: SpaceHead }) {
  return (
    <>
      {h.pills.map((p) => (
        <span key={p.word} className={`pill${p.warn ? ' warn' : ''}`} {...(p.title ? { title: p.title } : {})}>
          {p.word}
        </span>
      ))}
      {h.mirror || h.under ? (
        <div className="ws-meta">
          {h.mirror ? (
            <span>
              <TrackerMark tracker={h.mirror.tracker} /> {h.mirror.live ? 'Copied from' : 'Moved from'} {h.mirror.tracker} {h.mirror.project}
            </span>
          ) : null}
          {h.under ? (
            <span>
              Under <SpaceA s={h.under} />
            </span>
          ) : null}
        </div>
      ) : null}
      {h.copies.length ? (
        <ul className="ws-mirrors" aria-label="Copies">
          {h.copies.map((x) => (
            <li key={x.slug}>
              {x.from ? <TrackerMark tracker={x.from.tracker} /> : null}
              <SpaceA s={x} />
              <span>{x.from ? `${x.from.live ? 'copied from' : 'moved from'} ${x.from.tracker} project ${x.from.project}` : 'a workspace under this one'}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

/** A space's header: its tile, name, and the lines under it. */
export function SpaceHeader({ h, sub, actions }: { readonly h: SpaceHead; readonly sub: readonly ReactNode[]; readonly actions?: ReactNode }) {
  return <PageHeader tile={{ form: 'space', name: h.name, slug: h.slug }} title={h.name} large sub={sub} {...(actions ? { actions } : {})} />;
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
