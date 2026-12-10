/**
 * The findings the Governance page lists (VAN-2017): each says what is
 * wrong or worth a look, how much it matters, and where to fix it. They are
 * worked out from the same model the page shows, never stored.
 */
import type { Db } from '../db/db.ts';
import { personNamed } from '../decisions/owner.ts';
import type { Policy } from '../decisions/policy-schema.ts';
import type { LayerView, WaitingView, WorkspaceRule } from './model.ts';
import { orgHref } from '../web/organization-paths.ts';

export const FINDING_KINDS = ['no-rulers', 'unknown-ruler', 'empty-team', 'stale-deputy', 'waiting-long', 'admin-rulings', 'self-rule', 'agents-rule', 'held-under-lock'] as const;
export type FindingKind = (typeof FINDING_KINDS)[number];
export type Severity = 'high' | 'medium' | 'low';

export interface Finding {
  readonly kind: FindingKind;
  readonly severity: Severity;
  readonly title: string;
  readonly detail: string;
  /** Where to fix it, from the hub's root. */
  readonly href: string;
}

const SEVERITY: Readonly<Record<FindingKind, Severity>> = {
  'no-rulers': 'high',
  'unknown-ruler': 'high',
  'empty-team': 'medium',
  'stale-deputy': 'medium',
  'waiting-long': 'medium',
  'admin-rulings': 'medium',
  'self-rule': 'low',
  'agents-rule': 'low',
  'held-under-lock': 'low',
};

const ORDER: Readonly<Record<Severity, number>> = { high: 0, medium: 1, low: 2 };

/** Where a proposal waits too long when its policy names no escalation. */
export const WAIT_DAYS = 30;

const GOVERNANCE = orgHref({ tab: 'approvals' });
const layerHref = (l: LayerView): string => `${GOVERNANCE}#${encodeURIComponent(l.layer)}`;
const settingsHref = (slug: string): string => `/settings/spaces/${encodeURIComponent(slug)}#sp-authority`;

const words = (p: Policy): string[] => [...(p.rulers ?? []), ...(p.lines?.rulers ?? [])];

export interface FindingInput {
  readonly layers: readonly LayerView[];
  readonly workspaces: readonly WorkspaceRule[];
  readonly waiting: readonly WaitingView[];
  readonly adminRulings: number;
}

export async function findingsOf(db: Db, orgId: string, m: FindingInput): Promise<Finding[]> {
  const out: Finding[] = [];
  const add = (kind: FindingKind, title: string, detail: string, href: string): void => void out.push({ kind, severity: SEVERITY[kind], title, detail, href });
  for (const w of m.workspaces) {
    if (!w.rulers.length) add('no-rulers', `Nobody rules the records in ${w.name}`, `Its policy names rulers who resolve to nobody, so its proposals wait forever. ${w.registries.join(', ')} keep records here.`, settingsHref(w.slug));
    else if (!w.lineRulers.length) add('no-rulers', `Nobody rules the records that set a line in ${w.name}`, 'Its lines policy names rulers who resolve to nobody.', settingsHref(w.slug));
    if (w.rulers.length === 1 && !w.records.separate) add('self-rule', `One person rules ${w.name} and may accept their own proposals`, `${w.rulers[0]} is its only ruler and separate is off.`, settingsHref(w.slug));
    if (w.records.agents) add('agents-rule', `Agents rule records in ${w.name}`, `An agent acting for ${w.rulers.join(', ') || 'a ruler'} accepts, supersedes, and deprecates records here.`, settingsHref(w.slug));
  }
  const teamMembers = new Map(
    (
      await db.query<{ key: string; n: number }>(
        `select lower(t.slug) as key, count(u.id)::int as n from teams t left join team_members m on m.team_id = t.id left join users u on u.id = m.user_id and u.disabled_at is null where t.org_id = $1 group by t.slug
         union all select lower(t.name), count(u.id)::int from teams t left join team_members m on m.team_id = t.id left join users u on u.id = m.user_id and u.disabled_at is null where t.org_id = $1 group by t.name
         union all select lower(t.external_group), count(u.id)::int from teams t left join team_members m on m.team_id = t.id left join users u on u.id = m.user_id and u.disabled_at is null where t.org_id = $1 and t.external_group is not null group by t.external_group`,
        [orgId],
      )
    ).map((r) => [r.key, r.n]),
  );
  for (const l of m.layers) {
    if (!l.policy) continue;
    if (l.lockedBy) add('held-under-lock', `${l.name} sets a policy that ${l.lockedBy} overrides`, `${l.lockedBy} is locked, so nothing set at ${l.layer} applies.`, layerHref(l));
    for (const w of words(l.policy)) {
      if (w.startsWith('person:') && !(await personNamed(db, orgId, w.slice(7)))) add('unknown-ruler', `${l.name} names a ruler who is not on the hub`, `${w} is disabled or never signed in; records here lose that ruler.`, layerHref(l));
      if (w.startsWith('team:')) {
        const n = teamMembers.get(w.slice(5).toLowerCase());
        if (n === undefined) add('unknown-ruler', `${l.name} names a team that does not exist`, `${w} is no team on the hub.`, layerHref(l));
        else if (n === 0) add('empty-team', `${l.name} names a team with nobody in it`, `${w} has no member who can sign in, so it rules nothing.`, layerHref(l));
      }
    }
  }
  const stale = await db.query<{ ruler: string; deputy: string }>(
    `select coalesce(lower(u.email), u.subject) as ruler, coalesce(lower(d2.email), d2.subject) as deputy from deputies d join users u on u.id = d.user_id join users d2 on d2.id = d.deputy_id
      where d.org_id = $1 and d.until >= current_date and (u.disabled_at is not null or d2.disabled_at is not null)`,
    [orgId],
  );
  for (const s of stale) add('stale-deputy', `A deputy for ${s.ruler} names someone disabled`, `${s.deputy} stands in for ${s.ruler}, and one of them is disabled.`, `${GOVERNANCE}#deputies`);
  for (const w of m.waiting) {
    const limit = w.escalateDays ?? WAIT_DAYS;
    if (w.days >= limit) add('waiting-long', `${w.ref} has waited ${w.days} days`, `${w.rulers.length ? `It waits on ${w.rulers.join(', ')}` : 'Nobody can rule on it'}${w.needs > 1 ? `, with ${w.approvals} of ${w.needs} approvals` : ''}.`, w.url);
  }
  if (m.adminRulings) add('admin-rulings', `Admins ruled for owners ${m.adminRulings} time${m.adminRulings === 1 ? '' : 's'} in 30 days`, 'Each is in its record\'s history. Many mean an owner who cannot keep up, or the wrong owner.', `${GOVERNANCE}#waiting`);
  return out.sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
}
