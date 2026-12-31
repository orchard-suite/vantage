/**
 * An item's files as an agent reads them (VANW-358): each with what it
 * shows, the day it was attached, and the read that opens it. The item's
 * own text names the newest few; its `#files` part names every one.
 */
import type { AppContext } from '../context.ts';
import { dayOf } from '../day.ts';
import type { Found } from '../tracking/access.ts';
import { criteriaOf } from '../tracking/criteria.ts';
import { captionOf } from '../tracking/file-names.ts';
import { filesOf } from '../tracking/item-pages.ts';
import { proofShotText, shotText } from '../tracking/showcase-shape.ts';
import { bodyOf } from '../tracking/read.ts';

/** How many files an item's own text names; its `#files` names the rest. */
const NAMED = 8;

const readOf = (key: string, id: string): string => `vantage_read ${key}#files/${id}`;

/** The newest files an item carries, a line each, newest first, and where the rest are; none when it has none. */
export async function filesNamed(ctx: AppContext, f: Found): Promise<string[]> {
  if (!f.item.files) return [];
  const files = (await filesOf(ctx, f)).reverse();
  const rest = files.length - NAMED;
  return [
    ...files.slice(0, NAMED).map((x) => {
      const caption = captionOf(x);
      return `${x.name}${caption ? `: ${caption}` : ''} (attached ${dayOf(x.at)}; ${readOf(f.item.key, x.id)})`;
    }),
    ...(rest > 0 ? [`${rest} older: vantage_read ${f.item.key}#files`] : []),
  ];
}

/** Every file of an item, oldest first, with where it downloads and what a picture proved. */
export async function filesPart(ctx: AppContext, f: Found): Promise<string> {
  const files = await filesOf(ctx, f);
  const proved = new Map((f.publicly ? [] : f.item.ticks).flatMap((t) => ('picture' in t.evidence ? [[t.evidence.picture, t] as const] : [])));
  const lines = proved.size ? criteriaOf(await bodyOf(ctx, f.item), f.item.ticks) : [];
  const picture = (x: (typeof files)[number]): string => {
    if (x.shot) return `  ${shotText(x.shot)}`;
    const tick = proved.get(x.id);
    return tick ? `  ${proofShotText(lines.find((c) => c.tick === tick)?.n)}` : '';
  };
  return [
    `${f.item.key} files: ${files.length}${files.length ? `; open one with vantage_read ${f.item.key}#files/<id>` : ''}`,
    ...files.map((x) => `${x.name}${x.caption ? `: ${x.caption}` : ''}  attached ${dayOf(x.at)}  ${x.contentType}  ${x.size.toLocaleString('en-US')} bytes  ${readOf(f.item.key, x.id)}  ${ctx.config.PUBLIC_URL}/api/v1/items/${f.item.key}/files/${x.id}${picture(x)}`),
  ].join('\n');
}
