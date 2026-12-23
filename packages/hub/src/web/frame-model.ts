/**
 * The frame's model (VAN-5017, VAN-5026): who is signed in and what the
 * rail, the Spaces panel, create, and the palette offer them. The app reads
 * it once and again when something of the reader's moves, never per page.
 */
import type { DeskCount } from './rail-badges.ts';
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import { notFound, unauthorized } from '../http.ts';
import { FRAME_PATH } from './app-paths.ts';
import type { Principal } from '../auth/principal.ts';
import { beyondWorkspaces, mayCreateTeamWorkspace, memberWorkspaces, type AccessibleWorkspace } from '../authz.ts';
import { opensHub, overrides } from '../roles.ts';
import { readerTheme, type ReaderTheme } from '../theme.ts';
import { favoriteState } from '../favorites/repo.ts';
import { keepsFavorites } from '../favorites/write.ts';
import type { FavoriteState } from '../favorites/model.ts';
import { viewablePeople } from '../auth/view-as.ts';
import { agentSetup, type AgentSetup } from '../agents.ts';
import { homeDocuments, readerIdentity } from './home-data.ts';
import { frameWorkspaces } from './home.ts';
import { shellNav, type ShellNav } from './shell-data.ts';
import { HUB_VERSION } from '../version.ts';
import type { Viewing } from './view-as-banner.ts';
import { orgPeople } from '../auth/people.ts';
import type { Who } from '../auth/address.ts';
import { photoPath, readPhoto } from '../auth/photos.ts';
import { requestPeople } from './people.ts';
import { timeZone } from '../day.ts';
import { chatsOn, sproutSettings } from '../sprout/settings.ts';

/** A space as the frame lists it. */
export interface FrameWorkspace {
  readonly slug: string;
  readonly name: string;
  readonly count: number;
  /** A live tracker mirror wears its tracker's mark (VAN-3076). */
  readonly mirror?: boolean;
  /** The slug of the native workspace a mirror sits under; it is drawn nested there. */
  readonly sister?: string;
}

export interface FrameUser {
  readonly id: string;
  readonly name: string;
  readonly email?: string;
  /** Who the reader's own face draws. */
  readonly who: Who;
  readonly signOut: boolean;
  readonly admin: boolean;
  /** Whether the rail shows Hub, the Control room: an admin's, or an org reader's to read. */
  readonly hub: boolean;
  readonly makesWorkspaces: boolean;
  readonly theme: ReaderTheme;
  readonly favorites?: FavoriteState;
  readonly viewing?: Viewing;
}

export interface FrameModel {
  readonly user: FrameUser;
  readonly workspaces: readonly FrameWorkspace[];
  /** The spaces an org reader or a Platform admin may open beyond their own, which the Spaces panel lists apart under Across the org (VAN-3203); empty for anyone else. */
  readonly beyond: readonly FrameWorkspace[];
  /** Documents in spaces the reader does not own. */
  readonly sharedCount: number;
  /** Documents the reader starred. */
  readonly starredCount: number;
  /** The reader's preferences, scope tree, and spaces (shell-data.ts). */
  readonly shell: ShellNav;
  /** How a reader connects an agent to this hub. */
  readonly agents: AgentSetup;
  /** The session's CSRF token, for every write the app sends. */
  readonly csrf?: string;
  /** The name each person goes by, by address: a page names people by address, and draws the name. */
  readonly people: Readonly<Record<string, string>>;
  /** The photo each person keeps, by address, as the path a face draws in place of their initials. */
  readonly faces: Readonly<Record<string, string>>;
  /** The address each person's account goes by, by their id: a page that names someone by id draws them from it. */
  readonly accounts: Readonly<Record<string, string>>;
  /** The estate's time zone, which every day and clock a page shows reads in. */
  readonly zone: string;
  /** The release the hub runs: the app it came with keeps its own until the reader moves or reloads. */
  readonly version: string;
  /** Sprout's dock on every page (VAN-5042): whether the hub holds a model credential, so a message can be sent. */
  readonly sprout: { readonly configured: boolean };
}

/** The reader's frame. desk is the Desk's counts when the page read it already, so the rail's badge asks nothing again. */
export async function frameModel(ctx: AppContext, p: Principal, csrf: string | undefined, desk?: DeskCount): Promise<FrameModel> {
  const [workspaces, beyond] = await Promise.all([memberWorkspaces(ctx.db, p), beyondWorkspaces(ctx.db, p)]);
  const [identity, documents, makes, favorites, shell, viewing, people] = await Promise.all([
    readerIdentity(ctx.db, p),
    homeDocuments(ctx.dbRead, workspaces, p),
    mayCreateTeamWorkspace(ctx.db, ctx.config.TEAM_WORKSPACES, p),
    keepsFavorites(p) ? favoriteState(ctx.db, p.orgId, p.userId) : Promise.resolve(undefined),
    shellNav(ctx, p, desk),
    p.viewAs ? viewingOf(ctx, p, p.viewAs.by) : Promise.resolve(undefined),
    requestPeople() ?? orgPeople(ctx.dbRead, p.orgId),
  ]);
  const { spaces, shared, starred } = frameWorkspaces(workspaces, documents, p.userId);
  return {
    user: { id: p.userId, ...identity, signOut: p.via === 'session', admin: overrides(p), hub: opensHub(p), makesWorkspaces: makes, theme: readerTheme(p), ...(favorites ? { favorites } : {}), ...(viewing ? { viewing } : {}) },
    workspaces: spaces,
    beyond: beyondFrame(workspaces, beyond, p.userId),
    sharedCount: shared,
    starredCount: starred,
    shell,
    agents: agentSetup(ctx.config.PUBLIC_URL, ctx.config.AGENT_SETUP),
    ...(csrf ? { csrf } : {}),
    people: Object.fromEntries(people.names),
    faces: Object.fromEntries([...people.photos].map(([a, name]) => [a, photoPath(name)])),
    accounts: Object.fromEntries(people.accounts),
    zone: timeZone(),
    version: HUB_VERSION,
    sprout: { configured: chatsOn(await sproutSettings(ctx.db, p.orgId)) },
  };
}

/** The spaces beyond the reader's own as the panel lists them, each mirror naming its sister wherever the sister is listed. */
function beyondFrame(own: readonly AccessibleWorkspace[], beyond: readonly AccessibleWorkspace[], userId: string): FrameWorkspace[] {
  if (!beyond.length) return [];
  const ids = new Set(beyond.map((w) => w.slug));
  return frameWorkspaces([...own, ...beyond], [], userId).spaces.filter((w) => ids.has(w.slug));
}

/** The banner's model while an admin views as this person (VAN-2019). */
async function viewingOf(ctx: AppContext, p: Principal, by: string): Promise<Viewing> {
  return { id: p.userId, ...(await readerIdentity(ctx.db, p)), people: await viewablePeople(ctx.db, p.orgId, by) };
}


/** The frame's own address. */
export function frameRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  app.get(FRAME_PATH, async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    return c.json(await frameModel(ctx, p, c.get('csrf')), 200, { 'cache-control': 'no-store' });
  });
  // A person's photo, for a reader in their organization. Its name is its hash, so the reader keeps it for good.
  app.get(photoPath(':name'), async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const name = c.req.param('name') ?? '';
    // A photo kept at a sign-in a moment ago may not have reached the read replica yet.
    const photo = (await readPhoto(ctx.dbRead, ctx.blob, p.orgId, name)) ?? (await readPhoto(ctx.db, ctx.blob, p.orgId, name));
    if (!photo) throw notFound('photo');
    return c.body(new Uint8Array(photo.bytes), 200, { 'content-type': photo.type, 'cache-control': 'private, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' });
  });
  return app;
}
