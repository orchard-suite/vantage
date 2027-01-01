/**
 * Vantage's own guide as text at the address `help`, for any agent: one a
 * person asks how to do something, and one that needs to know for itself.
 * `help` is its contents; `help/<page>` one page, with where the feature
 * is in the hub and every door an agent has to it, read from the list the
 * same release declares, so an answer is true of the hub that gives it.
 */
import { guidePages } from '@vantage/model';
import { HttpError } from '../http.ts';
import { HELP_PLACES, placesText } from '../web/places.ts';
import { guideHref, pageNamed, pageNumber, withLinks, type GuideBook, type GuidePage } from './book.ts';
import { shippedFeatures, shippedGuide } from './shipped.ts';

export const HELP = 'help';
export const helpAddress = (page?: string): string => (page ? `${HELP}/${page}` : HELP);

const oneLine = (p: GuidePage): string => p.line.replace(/\s+/g, ' ').trim();

/** The guide's contents by address, every page in its part, in the order a reader takes them; with `lines`, each page's own line too. */
export function helpOutline(b: GuideBook = shippedGuide(), lines = false): string[] {
  const row = (id: string, lead = ''): string[] => {
    const p = b.pages.get(id);
    return p ? [`  ${helpAddress(id)}  ${lead}${p.title}${lines ? `. ${oneLine(p)}` : ''}`] : [];
  };
  return [
    `${HELP}: how Vantage ${b.version} works, for a person and for you. Read one page with vantage_read ${HELP}/<page>; look for words with vantage_find in: ${HELP}.`,
    `${HELP_PLACES}: every page and preference a person can open, each with its link. Send a person to one only by that link.`,
    'Each page starts with the basics of a feature; the line --- ends them, and every detail follows.',
    ...b.guide.parts.flatMap((part) => [` ${part.name}`, ...part.pages.flatMap((id) => row(id, `${pageNumber(b, id)}. `))]),
  ];
}

function doors(p: GuidePage): string[] {
  const all = shippedFeatures().features.filter((f) => p.features.includes(f.id));
  const list = (name: string, of: (f: (typeof all)[number]) => readonly string[] | undefined): string[] => {
    const found = [...new Set(all.flatMap((f) => of(f) ?? []))];
    return found.length ? [`${name}: ${found.join(', ')}`] : [];
  };
  const planned = all.filter((f) => f.status !== 'released').map((f) => `${f.title} is ${f.status}`);
  return [...list('in the hub', (f) => f.surfaces?.pages), ...list('your tools', (f) => f.surfaces?.tools), ...list('commands', (f) => f.surfaces?.commands), ...list('api', (f) => f.surfaces?.api), ...(planned.length ? [`not released yet: ${planned.join('; ')}`] : [])];
}

export interface HelpThing {
  readonly address: string;
  readonly title: string;
  readonly version: string;
  readonly text: string;
  readonly link: string;
}

/** One page of the guide as text, or its contents. */
export function helpThing(name: string | undefined, origin: string, b: GuideBook = shippedGuide()): HelpThing {
  const base = origin.replace(/\/$/, '');
  if (name === undefined) return { address: HELP, title: b.name, version: b.version, text: helpOutline(b, true).join('\n'), link: `${base}${guideHref(b)}` };
  if (helpAddress(name) === HELP_PLACES) return { address: HELP_PLACES, title: 'Every place in Vantage', version: b.version, text: placesText(base), link: base };
  const p = pageNamed(b, name);
  if (!p) throw new HttpError(404, `the guide has no page ${name}; vantage_outline ${HELP} lists them, and vantage_find in: ${HELP} looks for words`);
  const link = `${base}${guideHref(b, p.id)}`;
  const front = ['---', `page: ${p.title}`, `link: ${link}`, `number: ${pageNumber(b, p.id)} of ${guidePages(b.guide).length}`, ...doors(p), '---'];
  return { address: helpAddress(p.id), title: p.title, version: b.version, text: [...front, `# ${p.title}`, '', p.line, '', withLinks(b, p.id, p.text, base).trim(), ''].join('\n'), link };
}
