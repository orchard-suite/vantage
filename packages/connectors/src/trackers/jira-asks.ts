/**
 * What a Jira project asks people for (VAN-3175 point 5): the fields a
 * ticket type needs when a ticket is made, the fields each form of its
 * workflows shows, and what one rule of a transition does with a field, in
 * words any tracker shares. A read Jira refuses says why in place of its
 * fields. A person a rule names by account is never carried. It reads only.
 */
import { fetchJson, type ConnectorContext } from '../connector.ts';
import type { JiraSource } from './jira.ts';
import { JIRA_FIELD_IDS, type ExtraFields } from './jira-fields.ts';
import { SETUP_ASKS_MAX, type SetupCreate, type SetupDoes, type SetupField } from './setup.ts';

/** A rule as Jira's workflows give it. */
export interface JiraRule {
  readonly ruleKey?: string;
  readonly parameters?: Readonly<Record<string, string>>;
}

interface JiraCreateField {
  readonly fieldId?: string;
  readonly key?: string;
  readonly name: string;
  readonly required?: boolean;
  readonly hasDefaultValue?: boolean;
  readonly schema?: { readonly type?: string; readonly items?: string };
  readonly allowedValues?: readonly { readonly id?: string; readonly name?: string; readonly value?: string }[];
}

/** What the site says of its fields: each one's name, the names of its options by id, and which hold people. */
export interface FieldFacts {
  readonly names: Map<string, string>;
  readonly options: Map<string, Map<string, string>>;
  readonly people: Set<string>;
}

type Read = { readonly ctx: ConnectorContext<JiraSource>; readonly base: string; readonly h: Record<string, string>; readonly project: string };

const EXPECTED = [400, 401, 403, 404];
const PAGE = 50;

export const listed = (v: string | undefined): string[] => (v ?? '').split(',').map((x) => x.trim()).filter(Boolean);

/** The facts a run starts with: the fields Jira ships by the names a mapping gives them, and the custom ones the run resolved. */
export function fieldFacts(extra: ExtraFields | undefined): FieldFacts {
  return {
    names: new Map([...Object.entries(JIRA_FIELD_IDS).map(([name, id]) => [id, name] as const), ...(extra?.read ?? []).map((f) => [f.id, f.name] as const)]),
    options: new Map(),
    people: new Set(['assignee', 'reporter', 'creator', ...(extra?.read ?? []).filter((f) => f.type === 'user').map((f) => f.id)]),
  };
}

export const fieldNamed = (id: string, facts: Pick<FieldFacts, 'names'>): SetupField => ({ id: id.slice(0, 200), name: (facts.names.get(id) ?? id).slice(0, 300) });

/** The fields each ticket type needs when a ticket is made and Jira does not fill itself; what the read says of its fields goes into `facts`. */
export async function readCreates({ ctx, base, h, project }: Read, types: readonly { readonly id: string; readonly name: string }[], facts: FieldFacts, refusal: (err: unknown) => string): Promise<{ readonly creates?: SetupCreate[]; readonly unread?: string }> {
  const creates: SetupCreate[] = [];
  try {
    for (const t of types) {
      const fields: JiraCreateField[] = [];
      for (let more = true; more; ) {
        const page = await fetchJson<{ fields?: readonly JiraCreateField[]; total?: number }>(ctx, `${base}/rest/api/3/issue/createmeta/${project}/issuetypes/${encodeURIComponent(t.id)}?startAt=${fields.length}&maxResults=${PAGE}`, { headers: h, expected: EXPECTED });
        fields.push(...(page.fields ?? []));
        more = !!page.fields?.length && fields.length < (page.total ?? 0);
      }
      const needs: SetupField[] = [];
      for (const f of fields) {
        const id = f.fieldId ?? f.key;
        if (!id) continue;
        if (!facts.names.has(id)) facts.names.set(id, f.name);
        if (f.schema?.type === 'user' || f.schema?.items === 'user') facts.people.add(id);
        const options = facts.options.get(id) ?? new Map<string, string>();
        for (const o of f.allowedValues ?? []) if (o.id && (o.value ?? o.name)) options.set(o.id, (o.value ?? o.name)!);
        facts.options.set(id, options);
        if (f.required && !f.hasDefaultValue) needs.push(fieldNamed(id, facts));
      }
      creates.push({ type: t.name.slice(0, 200), needs: needs.slice(0, SETUP_ASKS_MAX) });
    }
  } catch (err) {
    if (ctx.signal.aborted) throw err;
    return { unread: refusal(err) };
  }
  return { creates };
}

/** The fields each form shows, by the form's id, in its order; why instead, for one Jira would not say. */
export async function readScreens({ ctx, base, h, project }: Read, ids: readonly string[], facts: FieldFacts, refusal: (err: unknown) => string): Promise<Map<string, SetupField[] | string>> {
  const out = new Map<string, SetupField[] | string>();
  for (const id of new Set(ids)) {
    const at = `${base}/rest/api/3/screens/${encodeURIComponent(id)}/tabs`;
    try {
      const fields = new Map<string, SetupField>();
      for (const tab of await fetchJson<readonly { readonly id: number }[]>(ctx, `${at}?projectKey=${project}`, { headers: h, expected: EXPECTED })) {
        for (const f of await fetchJson<readonly { readonly id: string; readonly name: string }[]>(ctx, `${at}/${tab.id}/fields?projectKey=${project}`, { headers: h, expected: EXPECTED })) {
          if (!facts.names.has(f.id)) facts.names.set(f.id, f.name);
          fields.set(f.id, fieldNamed(f.id, facts));
        }
      }
      out.set(id, [...fields.values()].slice(0, SETUP_ASKS_MAX));
    } catch (err) {
      if (ctx.signal.aborted) throw err;
      out.set(id, refusal(err));
    }
  }
  return out;
}

const OWNERS: Readonly<Record<string, 'actor' | 'none'>> = { 'to-current-user': 'actor', 'to-unassigned': 'none' };

/** What a rule asks for or sets, in words a tracker shares; undefined for a rule that does neither, or does it in a way only Jira has. */
export function doesOf(r: JiraRule, facts: FieldFacts, screens: ReadonlyMap<string, SetupField[] | string>): SetupDoes | undefined {
  const p = r.parameters ?? {};
  const fields = (v: string | undefined): SetupField[] => [...new Set(listed(v))].slice(0, SETUP_ASKS_MAX).map((id) => fieldNamed(id, facts));
  const asks = (is: 'needs' | 'form', of: SetupField[]): SetupDoes | undefined => (of.length ? { is, fields: of } : undefined);
  switch (r.ruleKey) {
    case 'system:validate-field-value':
      return p['ruleType'] === 'fieldRequired' ? asks('needs', fields(p['fieldsRequired'])) : undefined;
    case 'system:remind-people-to-update-fields':
      return asks('form', fields(p['remindingFieldIds']));
    case 'system:transition-screen': {
      const of = screens.get(p['screenId'] ?? '');
      return typeof of === 'object' ? { is: 'form', fields: of } : undefined;
    }
    case 'system:change-assignee': {
      const to = OWNERS[p['type'] ?? ''];
      return to && { is: 'owner', field: fieldNamed('assignee', facts), to };
    }
    case 'system:copy-value-from-other-field':
      return p['sourceFieldKey'] === 'reporter' && p['targetFieldKey'] && (p['issueSource'] ?? 'SAME') === 'SAME' ? { is: 'owner', field: fieldNamed(p['targetFieldKey'], facts), to: 'asker' } : undefined;
    case 'system:update-field': {
      const id = p['field'];
      const value = p['value']?.trim();
      if (!id || p['mode'] === 'append') return undefined;
      // A value of a field that holds people is somebody's account.
      if (value && facts.people.has(id)) return undefined;
      return { is: 'set', field: fieldNamed(id, facts), value: value ? (facts.options.get(id)?.get(value) ?? value).slice(0, 2000) : null };
    }
    default:
      return undefined;
  }
}
