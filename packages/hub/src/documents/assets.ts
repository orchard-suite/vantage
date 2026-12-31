/**
 * The files a document reads: pictures, custom icon files, the Markdown
 * pages of its doc views, and the pictures those pages embed, carried
 * by each version as attachments (path, hash, type, size) with the bytes in
 * the blob store under `assets/<org>/<hash>`. Content addressed, so a save
 * that repeats a file stores nothing new.
 */
import { stylesFor } from './styles.ts';
import { deckDataFor, type DeckDataRead } from './deck-data.ts';
import { htmlSlidePaths, htmlSlidesFor, type OneSlide, type SlideScale } from './html-slides.ts';
import { awayInputs, readerSlugs, type AwayData } from './away.ts';
import { linkedByPath, pagePathsFor } from './page-links.ts';
import { ARTIFACT_DIR, isDocumentPath, type Model } from '@vantage/model';
import { LayeredIconSource, MapAssetSource, fileTypeOf, modelResources, slideFiles, type Resources } from '@vantage/render';
import { defaultIcons } from '@vantage/server';
import type { AppContext } from '../context.ts';
import { sha256Bytes } from '../crypto.ts';
import { getMany } from '../blob/blob.ts';
import { badRequest } from '../http.ts';
import { workspaceIconMap, workspaceIcons } from '../workspace-icons.ts';
import type { ResourceData } from '../render/resources.ts';
import type { Principal } from '../auth/principal.ts';
import { namedFile } from '../uploads.ts';
import { workspaceById } from '../workspace-by-id.ts';

export interface Attachment {
  /** The path the document names, relative to it. */
  readonly path: string;
  readonly hash: string;
  readonly contentType: string;
  readonly size: number;
}

export const ASSET_LIMITS = { fileBytes: 2_000_000, versionBytes: 20_000_000 } as const;

/** A relative path inside the document's folder to a picture, a Markdown page, or any file under artifacts/, or the reason it is not. */
export function assetPathProblem(path: string): string | undefined {
  if (!isDocumentPath(path)) return `${path} is not a relative path of letters, digits, dots, dashes, and slashes`;
  if (!attachmentType(path)) return `${path} is not a picture, a page, or a style's face; use svg, png, jpg, gif, webp, mp4, md, or ttf, or keep it under ${ARTIFACT_DIR} as an artifact`;
  return undefined;
}

/** Whether a file is an artifact: kept and versioned, never drawn, so no render reads it. */
export const isArtifact = (path: string): boolean => path.startsWith(ARTIFACT_DIR);

const ARTIFACT_TYPES: Readonly<Record<string, string>> = { json: 'application/json', yaml: 'text/yaml; charset=utf-8', yml: 'text/yaml; charset=utf-8', txt: 'text/plain; charset=utf-8', csv: 'text/csv; charset=utf-8', zip: 'application/zip', pdf: 'application/pdf' };

/** The content type a file is stored with: a picture's or a page's, and for an artifact its own or plain bytes. */
export function attachmentType(path: string): string | undefined {
  const known = fileTypeOf(path);
  if (known || !isArtifact(path)) return known;
  return ARTIFACT_TYPES[path.slice(path.lastIndexOf('.') + 1).toLowerCase()] ?? 'application/octet-stream';
}

export const assetKey = (orgId: string, hash: string): string => `assets/${orgId}/${hash}`;

/** Checks and stores new files; returns their attachments. Throws 400 on a bad path or an oversized file. */
export async function storeAssets(ctx: AppContext, orgId: string, files: Readonly<Record<string, Uint8Array>>): Promise<Attachment[]> {
  const out: Attachment[] = [];
  for (const [path, data] of Object.entries(files)) {
    const problem = assetPathProblem(path);
    if (problem) throw badRequest(problem);
    if (data.byteLength > ASSET_LIMITS.fileBytes) throw badRequest(`${path} is ${data.byteLength} bytes; the limit is ${ASSET_LIMITS.fileBytes}`);
    const hash = await sha256Bytes(data);
    const contentType = attachmentType(path)!;
    await ctx.blob.put(assetKey(orgId, hash), data, contentType);
    out.push({ path, hash, contentType, size: data.byteLength });
  }
  ctx.log.info('assets.stored', { orgId, files: out.length, bytes: out.reduce((s, a) => s + a.size, 0) });
  return out;
}

/** The head's attachments with the new ones laid over by path. */
export function overlayAttachments(head: readonly Attachment[], added: readonly Attachment[]): Attachment[] {
  const byPath = new Map(head.map((a) => [a.path, a]));
  for (const a of added) byPath.set(a.path, a);
  return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * The attachments a version keeps: those the document still names, in its
 * YAML or in a page. `pages` holds the Markdown among them, so a picture
 * only a page embeds stays attached.
 */
export function keptAttachments(all: readonly Attachment[], named: readonly string[] | null): Attachment[] {
  const held = new Set(named ?? all.map((a) => a.path));
  const kept = all.filter((a) => held.has(a.path));
  const total = kept.reduce((s, a) => s + a.size, 0);
  if (total > ASSET_LIMITS.versionBytes) throw badRequest(`the version's files total ${total} bytes; the limit is ${ASSET_LIMITS.versionBytes}`);
  return kept;
}

const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/** How a picture's bytes begin, by the type its path names; a type not listed here is not checked. */
const STARTS: Readonly<Record<string, (d: Uint8Array) => boolean>> = {
  png: (d) => d[0] === 0x89 && d[1] === 0x50 && d[2] === 0x4e && d[3] === 0x47,
  jpg: (d) => d[0] === 0xff && d[1] === 0xd8,
  jpeg: (d) => d[0] === 0xff && d[1] === 0xd8,
  gif: (d) => d[0] === 0x47 && d[1] === 0x49 && d[2] === 0x46,
  webp: (d) => d[0] === 0x52 && d[1] === 0x49 && d[2] === 0x46 && d[3] === 0x46,
  mp4: (d) => String.fromCharCode(...d.subarray(4, 8)) === 'ftyp',
  svg: (d) => new TextDecoder().decode(d.subarray(0, 4096)).includes('<svg'),
  ttf: (d) => ['\u0000\u0001\u0000\u0000', 'OTTO', 'true', 'ttcf'].includes(String.fromCharCode(...d.subarray(0, 4))),
};

/** The base64 of what was sent for a file: itself, or the part of a data URL after its comma. */
const bytesText = (sent: string): string => sent.trim().replace(/^data:[^,]*;base64,/, '').replace(/\s+/g, '');
/** A file that is text, which may be sent as its text. */
const TEXT_FILE = /\.(html?|css|md|svg|json|ya?ml|txt|csv)$/i;

/** The bytes of a file from what was sent for it: base64, a data URL, or, for a text file, its text. Text that is not the file is refused with the way to send it, never stored as the file (VAN-3187 point 2). */
function sentFile(path: string, sent: string): Uint8Array {
  const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
  const how = `Send the file's bytes in base64 or as a data URL${TEXT_FILE.test(path) ? ', or its text as it is' : ''}, or send its path for an upload address`;
  const b64 = bytesText(sent);
  if (b64 && BASE64.test(b64)) return checked(path, ext, new Uint8Array(Buffer.from(b64, 'base64')), how);
  const bytes = new TextEncoder().encode(sent);
  if (!TEXT_FILE.test(path) || (STARTS[ext] && !STARTS[ext](bytes))) throw badRequest(`${path} was not stored: what was sent for it is text, not a ${ext} file. ${how}`);
  return bytes;
}

function checked(path: string, ext: string, bytes: Uint8Array, how: string): Uint8Array {
  if (STARTS[ext] && !STARTS[ext](bytes)) throw badRequest(`${path} was not stored: the bytes sent for it are not a ${ext} file. ${how}`);
  return bytes;
}

/** Decodes `{ path: what was sent }` from a request body: a file named in place of its bytes is read from where it is, and a path is answered with an upload address. */
export async function decodeAssets(ctx: Pick<AppContext, 'blob' | 'config'>, p: Pick<Principal, 'orgId' | 'conversation'>, encoded: Readonly<Record<string, string>> | undefined): Promise<Record<string, Uint8Array> | undefined> {
  if (!encoded) return undefined;
  const out: Record<string, Uint8Array> = {};
  for (const [path, sent] of Object.entries(encoded)) {
    const named = await namedFile(ctx, p, path, sent);
    out[path] = named ? checked(path, path.slice(path.lastIndexOf('.') + 1).toLowerCase(), named, 'Send that file again') : sentFile(path, sent);
  }
  return out;
}

/** The version's files, read from the blob store. A missing blob is left out; validation reports the file as missing. */
export async function readAttachments(ctx: Pick<AppContext, 'blob' | 'log'>, orgId: string, attachments: readonly Attachment[]): Promise<Record<string, Uint8Array>> {
  return (await readEachAttachments(ctx, orgId, [attachments]))[0]!;
}

/** Several versions' files, each by path, read from the blob store together. */
export async function readEachAttachments(ctx: Pick<AppContext, 'blob' | 'log'>, orgId: string, lists: readonly (readonly Attachment[])[]): Promise<Record<string, Uint8Array>[]> {
  const all = lists.flat();
  const read = await getMany(ctx.blob, all.map((a) => assetKey(orgId, a.hash)));
  let at = 0;
  return lists.map((attachments) => {
    const out: Record<string, Uint8Array> = {};
    for (const a of attachments) {
      const data = read[at++];
      if (data) out[a.path] = data;
      else ctx.log.warn('assets.missing', { orgId, path: a.path, hash: a.hash });
    }
    return out;
  });
}

/**
 * The files a render reads: every one but the artifacts. An artifact's
 * check needs only to know it is attached, so it stands in as an empty file.
 */
function drawnFrom(attachments: readonly Attachment[]): Attachment[] {
  return attachments.filter((a) => !isArtifact(a.path));
}

async function filesToDraw(ctx: Pick<AppContext, 'blob' | 'log'>, orgId: string, attachments: readonly Attachment[]): Promise<Record<string, Uint8Array>> {
  const files = await readAttachments(ctx, orgId, drawnFrom(attachments));
  for (const a of attachments) if (isArtifact(a.path)) files[a.path] = new Uint8Array();
  return files;
}

/**
 * Only the files one HTML slide is drawn from: the deck's pages, the
 * slide, and what it names, read a step at a time as each names more. A
 * look at one slide starts its draw on these, a few small reads, while
 * the rest of a deck's files are still being read.
 */
async function oneSlideFiles(ctx: Pick<AppContext, 'blob' | 'log'>, orgId: string, attachments: readonly Attachment[], yaml: string, only: OneSlide): Promise<Record<string, Uint8Array>> {
  const byPath = new Map(drawnFrom(attachments).map((a) => [a.path, a]));
  const files = await readAttachments(ctx, orgId, [...byPath.values()].filter((a) => /\.md$/i.test(a.path)));
  let wanted = htmlSlidePaths(yaml, files, only);
  while (wanted.length) {
    const fresh = wanted.flatMap((path) => (files[path] === undefined && byPath.has(path) ? [byPath.get(path)!] : []));
    if (!fresh.length) break;
    Object.assign(files, await readAttachments(ctx, orgId, fresh));
    wanted = htmlSlidePaths(yaml, files, only).flatMap((path) => [path, ...slideFiles(path, (p) => files[p])]);
  }
  return files;
}

/** Icons and pictures for a model in the hub: its own icons, the workspace pack, the shipped packs, and the version's files. */
export async function hubResources(ctx: AppContext, model: Model, scope: { orgId: string; workspaceId: string; attachments: readonly Attachment[] }): Promise<Required<Resources>> {
  const files = await filesToDraw(ctx, scope.orgId, scope.attachments);
  const pack = await workspaceIcons(ctx, scope.orgId, scope.workspaceId);
  return modelResources(model, new LayeredIconSource([pack, defaultIcons()]), new MapAssetSource(files));
}

/**
 * What a render thread draws a version's icons and pictures from: its
 * files, the workspace pack, and, given the version's text, the styles its
 * decks draw in, the rows their blocks read, and their HTML slides'
 * pictures, now or as kept. `slides: 'kept'` reads only kept pictures
 * whatever `read` says, for a render that must not wait on a draw, and
 * `slides: 'none'` reads none, for a check: an HTML slide takes the
 * slide's own size whether its picture is drawn or not. Given
 * `slide`, only that slide's HTML picture is drawn now, at `scale`;
 * `waiting` says a caller waits on the draw. `laps`, given, is told when
 * each part was in hand, in milliseconds from the start.
 */
export async function resourceInputs(ctx: AppContext, scope: { orgId: string; workspaceId: string; attachments: readonly Attachment[]; yaml?: string; read?: DeckDataRead; slides?: 'kept' | 'none'; self?: string | undefined; files?: Readonly<Record<string, Uint8Array>>; together?: Readonly<Record<string, AwayData>> | undefined; slide?: OneSlide | undefined; scale?: SlideScale | undefined; signal?: AbortSignal | undefined; waiting?: boolean; laps?: Record<string, number> }): Promise<ResourceData> {
  const started = performance.now();
  const lap = (name: string): void => void (scope.laps && (scope.laps[name] = Math.round(performance.now() - started)));
  const isDeck = scope.yaml !== undefined && /kind:\s*deck/.test(scope.yaml);
  const slidesRead = isDeck && scope.slides !== 'none' ? (scope.slides ?? scope.read ?? 'kept') : undefined;
  // The slides' pictures are asked for first, since a draw is the longest part, and the rest is read while they are drawn.
  const ask = slidesRead === undefined ? undefined : (files: Readonly<Record<string, Uint8Array>>) => htmlSlidesFor(ctx, scope.yaml!, files, slidesRead, { only: scope.slide, scale: scope.scale, signal: scope.signal, waiting: scope.waiting });
  const reading = filesToDraw(ctx, scope.orgId, scope.attachments);
  reading.catch(() => undefined);
  // One slide's picture is asked for on its own few files, while the rest are read.
  const early = ask && scope.slide && !scope.files ? await oneSlideFiles(ctx, scope.orgId, scope.attachments, scope.yaml!, scope.slide) : undefined;
  if (early) lap('slide');
  const slidesEarly = early && ask ? ask(early) : undefined;
  slidesEarly?.catch(() => undefined);
  const files = { ...(await reading), ...(scope.files ?? {}) };
  lap('files');
  const slidesDrawn = ask ? (slidesEarly ?? ask(files)) : undefined;
  // A caller that fails before the pictures come never leaves them unheard.
  slidesDrawn?.then(() => lap('pictures')).catch(() => undefined);
  const pack = await workspaceIconMap(ctx, scope.orgId, scope.workspaceId);
  lap('icons');
  // A page belongs to its own doc view, so it stays out of the key every picture shares: a page edit redraws no picture.
  const drawn = drawnFrom(scope.attachments).filter((a) => !/\.md$/i.test(a.path));
  const key = `${drawn.map((a) => `${a.path}=${a.hash}`).join(',')}|${pack.key}`;
  // The other documents of the workspace its pages and decks name (VAN-3040); each view's digest reads what it takes from them.
  const readers = scope.yaml !== undefined ? await readerSlugs(ctx, { workspaceId: scope.workspaceId, self: scope.self, yaml: scope.yaml }) : [];
  // Where its links to page files lead now, and the documents that hold those pages.
  const paths = scope.yaml !== undefined && scope.self !== undefined ? await pagePathsFor(ctx.db, { workspaceId: scope.workspaceId, self: scope.self, yaml: scope.yaml, files }) : undefined;
  const held = scope.yaml !== undefined ? await awayInputs(ctx, { orgId: scope.orgId, workspaceId: scope.workspaceId, self: scope.self, yaml: scope.yaml, files, readers: [...readers, ...linkedByPath(paths)] }) : {};
  lap('away');
  // A document written in the same pass stands in until the workspace holds it.
  const others = { ...Object.fromEntries(Object.entries(scope.together ?? {}).filter(([slug]) => slug !== scope.self)), ...held };
  const away = { ...(Object.keys(others).length ? { others } : {}), ...(scope.self !== undefined ? { self: scope.self } : {}), ...(readers.length ? { readers } : {}), ...(paths ? { paths } : {}) };
  const slug = isDeck ? (await workspaceById(ctx.db, scope.workspaceId))?.slug : undefined;
  if (slug === undefined) return { files, icons: pack.icons, key, ...away };
  const styles = await stylesFor(ctx, scope.orgId, slug, scope.yaml!);
  lap('styles');
  // A deck's rows change its own slides only; the view's digest reads them, not the key every picture shares.
  const data = await deckDataFor(ctx, scope, scope.yaml!, scope.read ?? 'kept');
  lap('rows');
  const slides = (await slidesDrawn) ?? {};
  return { files, icons: pack.icons, key: `${key}|${styles.key}`, ...away, styles: styles.styles, ...(styles.defaultStyle !== undefined ? { defaultStyle: styles.defaultStyle } : {}), ...(Object.keys(data).length ? { data } : {}), ...(Object.keys(slides).length ? { slides } : {}) };
}
