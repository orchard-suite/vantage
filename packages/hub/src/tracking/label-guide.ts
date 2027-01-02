/**
 * What a kind's labels and its space's tags tell whoever sets them: each
 * label's hint and each choice's, and each tag's (VAN-3219), met where an
 * agent files and changes items (the kind's outline and its blank item, a
 * write's answer, a refusal), each inside a size limit that names the read
 * for the rest (VAN-0002).
 */
import type { KindLabel } from '@vantage/model';
import { LIST_SEPARATOR, type LabelValue } from './state.ts';
import { TAGS_TOPIC, tagsText, type SpaceTag } from './tags.ts';

/** The most a refusal spends on a label's values and their hints. */
const REFUSAL_MAX = 700;
/** The most a write's answer spends on the labels it set or left out. */
const ANSWER_MAX = 400;
/** The most the kind's `#labels` part answers. */
const PART_MAX = 6_000;
/** How much of a value's hint a write's answer echoes. */
const ECHO_MAX = 60;

/** Whether the kind says when a label, or any of its values, applies. */
export const guided = (l: KindLabel): boolean => !!(l.hint || (l.hints && Object.keys(l.hints).length));

/** A label's name as people read it: its title, or its name in words. */
export function labelTitle(l: Pick<KindLabel, 'name' | 'title'>): string {
  const words = l.name.replace(/_/g, ' ');
  return l.title ?? words.charAt(0).toUpperCase() + words.slice(1);
}

/** What a label takes, in a few words: `one of: api, web`, `number from 1 to 5`. */
export function labelShape(l: KindLabel): string {
  const must = l.required ? 'required, ' : '';
  if (l.several) return `${must}any of, joined by "${LIST_SEPARATOR}": ${(l.choices ?? []).join(', ')}`;
  if (l.type === 'choice') return `${must}one of: ${(l.choices ?? []).join(', ')}`;
  if (l.type === 'number' && (l.min !== undefined || l.max !== undefined)) return `${must}number from ${l.min ?? 'any'} to ${l.max ?? 'any'}`;
  return `${must}${l.type}`;
}

/** What a refusal says a label takes: a choice's values with when each applies, or its type, with what it is for. */
export const labelTakes = (l: KindLabel): string => (l.several ? `any of, joined by "${LIST_SEPARATOR}": ${valuesWithHints(l)}` : l.type === 'choice' ? valuesWithHints(l) : `${labelShape({ ...l, required: undefined })}${l.hint ? ` (${l.hint})` : ''}`);

const cut = (text: string, most: number): string => (text.length > most ? `${text.slice(0, most - 3).trimEnd()}...` : text);

/** A label and what it is for, then each value that says when it applies, one to a line. */
export function labelLines(l: KindLabel): string[] {
  const values = (l.choices ?? []).filter((v) => l.hints?.[v]).map((v) => `  ${v}: ${l.hints![v]}`);
  return [`${l.name} (${labelShape(l)})${l.hint ? `: ${l.hint}` : ''}`, ...values];
}

/** A kind's `#labels` part: the tags its space keeps, then every label, what it takes, and when it and each value apply; past its limit it names the type's own text. `sizes` is what each size took here. */
export function labelsPart(at: string, kindAddress: string, labels: readonly KindLabel[], tags: readonly SpaceTag[], sizes = ''): string {
  const head = `${at}#labels: the tags its space keeps and when each applies, then what each label takes. A concern that cuts across work (speed, security, cost) is a tag, never a label or a parent item (${TAGS_TOPIC}).`;
  const tagLines = tags.length ? ['  tags, any that fit (tags: [a, b]):', ...tags.map((t) => `    ${t.name}: ${t.hint}`)] : [`  tags: none kept yet; a lead of the space lists them (${TAGS_TOPIC})`];
  const lines: string[] = [head, ...tagLines];
  let size = lines.join('\n').length;
  for (const [n, l] of labels.entries()) {
    const block = [...labelLines(l), ...(l.name === 'size' && sizes ? [`  ${sizes}`] : [])].map((x) => `  ${x}`);
    const more = block.join('\n').length + 1;
    if (size + more > PART_MAX) {
      lines.push(`  ${labels.length - n} more labels. more: vantage_read ${kindAddress}#kind.labels`);
      break;
    }
    lines.push(...block);
    size += more;
  }
  return lines.join('\n');
}

/** The values a refusal names, each with when it applies, inside the refusal's limit. */
export function valuesWithHints(l: KindLabel): string {
  const parts = (l.choices ?? []).map((v) => (l.hints?.[v] ? `${v} (${l.hints[v]})` : v));
  const out: string[] = [];
  let size = 0;
  for (const [n, p] of parts.entries()) {
    if (size + p.length > REFUSAL_MAX) {
      out.push(`and ${parts.length - n} more: ${(l.choices ?? []).slice(n).join(', ')}`);
      break;
    }
    out.push(p);
    size += p.length + 2;
  }
  return out.join(', ');
}

/** The blank item's lines for one label: what it is for and when each value applies, as YAML comments above it. */
export function templateComments(l: KindLabel): string[] {
  if (!guided(l)) return [];
  const head = `  # ${l.name} (${labelShape(l)})${l.hint ? `: ${l.hint}` : ''}`;
  return [head, ...(l.choices ?? []).filter((v) => l.hints?.[v]).map((v) => `  #   ${v}: ${l.hints![v]}`)];
}

/**
 * What a write's answer adds about the kind's guided labels: on a new item, the ones it left unset with what each
 * takes; on any write, each value it set with the start of its hint, so a wrong pick shows at once. Empty when the
 * kind guides no label.
 */
export function labelsAnswer(at: string, labels: readonly KindLabel[], set: Readonly<Record<string, LabelValue | null>>, made: boolean): string {
  // One its kind requires was named on purpose, so nothing needs saying of it.
  const guide = labels.filter((l) => guided(l) && !l.required);
  if (!guide.length) return '';
  const echoes = guide.flatMap((l) => {
    const v = set[l.name];
    if (v === null || v === undefined) return [];
    const said = (l.several ? String(v).split(LIST_SEPARATOR) : [String(v)]).map((x) => (l.hints?.[x] ? `${x} (${cut(l.hints[x], ECHO_MAX)})` : x));
    return [`${l.name} ${said.join(', ')}`];
  });
  const unset = made ? guide.filter((l) => set[l.name] === undefined || set[l.name] === null).map((l) => `${l.name} (${labelShape(l)})`) : [];
  const parts = [...(echoes.length ? [`labeled ${echoes.join('; ')}`] : []), ...(unset.length ? [`left unset: ${unset.join('; ')}`] : [])];
  if (!parts.length) return '';
  return `; ${cut(parts.join('; '), ANSWER_MAX)} (when each applies: vantage_outline ${at}#labels)`;
}

/** The blank item's tags line, with the space's tags and when each applies as YAML comments above it; none when it keeps none. */
export function templateTags(tags: readonly SpaceTag[]): string[] {
  if (!tags.length) return [];
  return [`# tags: any that fit, from its space's list (${TAGS_TOPIC}); a concern is a tag, never a parent`, ...tags.map((t) => `#   ${t.name}: ${t.hint}`), 'tags: []'];
}

/** What a new item's answer adds when its space keeps tags and it carries none: the list, inside the answer's limit. */
export function tagsAnswer(at: string, tags: readonly SpaceTag[], held: readonly string[]): string {
  if (!tags.length || held.length) return '';
  return `; no tags, and its space keeps ${cut(tagsText(tags), ANSWER_MAX)} (set any that fit with tags: [a, b]; vantage_outline ${at}#labels)`;
}
