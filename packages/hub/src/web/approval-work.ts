/**
 * Why a change that waits in another system was asked (VAN-5013), in one line
 * for its page: whoever asks it, in their words, and each piece of work it is
 * for, with where that work stands, what it is part of, and what decided it,
 * as this reader may see them. Work named that the reader cannot open keeps
 * the name it was given.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Approval } from '../catalog/ask.ts';
import { askedChange, workKeys } from '../catalog/approval-asked.ts';
import { peopleNamed } from '../desk/summary-facts.ts';
import { findItem } from '../tracking/access.ts';
import { cardOf } from '../tracking/read.ts';
import { itemLink } from '../text/links.ts';

/** The most pieces of work the line tells of. */
const WORKS = 5;

export interface WorkLink {
  /** Its key and its title together, or the name it was given when the reader cannot open it. */
  readonly text: string;
  readonly url?: string;
}

export interface WorkBehind extends WorkLink {
  readonly state?: string;
  readonly partOf?: WorkLink;
  readonly decidedIn?: readonly WorkLink[];
}

export interface WhyAsked {
  readonly why?: string;
  /** Who asked, by name: "claude, for Ada". */
  readonly asker?: string;
  readonly work: readonly WorkBehind[];
}

const linkOf = (x: { readonly key: string; readonly title?: string | undefined; readonly url?: string | undefined }): WorkLink => ({ text: x.title ? `${x.key} (${x.title})` : x.key, ...(x.url ? { url: x.url } : {}) });

async function behind(ctx: AppContext, p: Principal, key: string): Promise<WorkBehind> {
  const f = await findItem(ctx, p, key).catch(() => undefined);
  if (!f) return { text: key };
  const card = await cardOf(ctx, p, f, 1);
  const parent = card.related.chain.at(-1);
  const decided = card.related.links.find((g) => g.label === 'Decisions')?.targets ?? [];
  return {
    ...linkOf({ key: card.key, title: card.title, url: itemLink(ctx, card.related.workspace, card.key) }),
    state: card.stateText,
    ...(parent ? { partOf: linkOf(parent) } : {}),
    ...(decided.length ? { decidedIn: decided.map((t) => linkOf({ key: t.text, title: t.title, url: t.url })) } : {}),
  };
}

/** Why an approval that carries a plan was asked, or nothing when it carries none: its page then says it as it always did. */
export async function whyAsked(ctx: AppContext, p: Principal, a: Approval): Promise<WhyAsked | undefined> {
  const change = askedChange(a);
  if (!change) return undefined;
  const keys = workKeys(change.work);
  const [asker, work] = await Promise.all([change.asker ? peopleNamed(ctx, p.orgId, change.asker) : undefined, Promise.all(keys.slice(0, WORKS).map((k) => behind(ctx, p, k)))]);
  // Work named by no key of this hub, such as another tracker's, is said as it was named.
  const named = keys.length ? work : change.work.map((text) => ({ text }));
  return { ...(change.why ? { why: change.why } : {}), ...(asker ? { asker } : {}), work: named };
}
