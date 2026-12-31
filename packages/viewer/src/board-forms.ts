/** What a whiteboard asks a person for (VAN-3056): the kind its notes become, a diagram's name, the thing to put on it, and a picture's file. */
import { h, iconButton } from './dom.ts';
import type { HubClient } from './hub.ts';
import type { IconName } from './icons.ts';
import { recall, remember } from './storage.ts';

/** The widest a picture lands on a board; a smaller one keeps its size. */
const PICTURE_W = 480;
/** The kind picked last, kept in this browser. */
const KIND_KEY = 'vantage-board-kind';
/** How long a person stops typing before the hub is asked. */
const TYPED_MS = 150;

type Client = Pick<HubClient, 'kinds' | 'found'>;

export interface Asked {
  readonly parts: readonly HTMLElement[];
  readonly done: () => void;
  /** What a person types or picks in first. */
  readonly first: HTMLElement;
}

const submit = (label: string): HTMLButtonElement => {
  const b = h('button', 'btn primary sm', label);
  b.type = 'submit';
  return b;
};

/** Which kind of work the notes become: this space's kinds first, and the one picked last picked again. */
export async function askKind(client: Client, count: number, space: string | undefined, go: (kind: string) => void): Promise<Asked | string> {
  const kinds = [...(await client.kinds())];
  if (!kinds.length) return 'No kind of work here yet. Make one in the space first.';
  const near = (k: { address: string }): number => (space !== undefined && k.address.startsWith(`${space}/`) ? 0 : 1);
  kinds.sort((a, b) => near(a) - near(b) || a.name.localeCompare(b.name));
  const pick = h('select', 'v-input');
  pick.setAttribute('aria-label', 'What the notes become');
  for (const k of kinds) {
    const o = h('option', undefined, near(k) ? `${k.name} (${k.address.split('/')[0]})` : k.name);
    o.value = k.address;
    pick.append(o);
  }
  const last = recall(KIND_KEY);
  if (last !== undefined && kinds.some((k) => k.address === last)) pick.value = last;
  return {
    parts: [h('span', 'v-hands-ends', count === 1 ? 'Make this note an item' : `Make ${count} notes into items`), pick, submit('Make')],
    first: pick,
    done: () => {
      remember(KIND_KEY, pick.value);
      go(pick.value);
    },
  };
}

export function askTitle(count: number, go: (title: string) => void): Asked {
  const input = h('input', 'v-input');
  input.maxLength = 200;
  input.placeholder = 'Name the diagram';
  input.setAttribute('aria-label', 'Name the diagram');
  return { parts: [h('span', 'v-hands-ends', `Make a diagram of ${count} marks and the arrows between them`), input, submit('Make')], first: input, done: () => go(input.value.trim()) };
}

/** The address a pasted link or words name: a page of the hub by its place, else the words as they are. */
export function addressOf(text: string): string {
  const t = text.trim();
  let u: URL;
  try {
    u = new URL(t, location.origin);
  } catch {
    return t;
  }
  const m = /^\/w\/([^/]+)\/(?:(?:work|decisions)\/([A-Z][A-Z0-9]*-\d+)|([^/]+))\/?$/.exec(u.pathname);
  if (!m || (!/^https?:/.test(t) && !t.startsWith('/w/'))) return t;
  if (m[2]) return m[2];
  const part = u.hash.slice(1).split('?')[0]!.split('/').filter(Boolean).at(-1);
  return `${decodeURIComponent(m[1]!)}/${decodeURIComponent(m[3]!)}${part ? `#${decodeURIComponent(part)}` : ''}`;
}

/** Whether words are an address a person wrote, rather than something to look for. */
const isAddress = (t: string): boolean => /^[A-Z][A-Z0-9]*-\d+$/.test(t) || /^[\w.~@-]+\/[\w.-]+(\/[\w./-]+)?(#[\w./-]+)?$/.test(t);

/** Finds anything on the hub to put on the board: by its name, its key, its address, or its link. */
export function askEmbed(client: Client, go: (address: string, title: string) => void): Asked {
  const input = h('input', 'v-input');
  input.placeholder = 'A name, a key, or a link';
  input.setAttribute('aria-label', 'What to put on the board');
  input.setAttribute('autocomplete', 'off');
  const list = h('ul', 'v-board-found');
  let first: (() => void) | undefined;
  let asked = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const row = (icon: IconName, title: string, where: string, address: string): HTMLLIElement => {
    const li = h('li');
    const b = iconButton(icon, `${title}, ${where}`, () => go(address, title), 'v-board-hit');
    b.append(h('span', undefined, title), h('small', undefined, where));
    li.append(b);
    return li;
  };
  const show = (rows: HTMLLIElement[], empty: string): void => {
    list.replaceChildren(...(rows.length ? rows : empty ? [h('li', 'none', empty)] : []));
    first = rows.length ? () => rows[0]!.querySelector('button')!.click() : undefined;
  };
  const look = async (): Promise<void> => {
    const ticket = ++asked;
    const words = addressOf(input.value);
    if (!words) return show([], '');
    const own = isAddress(words) ? [row('embed', words, 'This address', words)] : [];
    if (own.length && words !== input.value.trim()) return show(own, '');
    try {
      const r = await client.found(words);
      if (ticket !== asked) return;
      const keyed = [...r.items.map((x) => row('check', x.title, x.key ?? '', x.key ?? '')), ...r.records.map((x) => row('doc', x.title, x.key ?? '', x.key ?? ''))];
      const docs = r.docs.filter((x) => x.href.startsWith('/w/')).map((x) => row('page', x.title, x.where ?? '', addressOf(x.href)));
      show([...own, ...keyed, ...docs], 'Nothing by that name that you can open');
    } catch {
      if (ticket === asked) show(own, 'The hub did not answer. Try again.');
    }
  };
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => void look(), TYPED_MS);
  });
  return { parts: [h('span', 'v-hands-ends', 'Put a live thing on the board'), input, list], first: input, done: () => first?.() };
}

/** A picture a person dropped, pasted, or picked: its bytes, a name of its own, and the size it lands at. */
export async function readPicture(file: File, id: string): Promise<{ name: string; data: string; size: readonly [number, number] } | undefined> {
  const ext = ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg' } as Record<string, string>)[file.type];
  if (!ext) return undefined;
  const data = await new Promise<string>((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(r.result as string);
    r.onerror = () => no(r.error);
    r.readAsDataURL(file);
  });
  const img = new Image();
  img.src = data;
  await img.decode().catch(() => undefined);
  const [w, height] = [img.naturalWidth || PICTURE_W, img.naturalHeight || PICTURE_W];
  const k = Math.min(1, PICTURE_W / w);
  return { name: `assets/${id}.${ext}`, data, size: [Math.round(w * k), Math.round(height * k)] };
}
