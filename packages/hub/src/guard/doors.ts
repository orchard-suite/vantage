/**
 * Every address the hub answers without a sign-in. Anything not listed here
 * is refused before its own code runs, so a new route is shut until someone
 * writes down why it is open. Each open door says what guards it instead.
 * The few files served before anyone is asked who they are (the health
 * checks, the app's own files, a computer's reader with its certificate)
 * are mounted ahead of this and are listed in BEFORE.
 */
import type { MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { HubEnv } from '../web/env.ts';
import { unauthorized } from '../http.ts';

export interface Door {
  readonly method: 'GET' | 'POST' | 'PUT' | 'ALL';
  readonly path: string;
  /** What makes it safe to open: what it holds, or what it checks instead of a sign-in. */
  readonly why: string;
  /** Open only while the `file` it asks for is a guest link's. */
  readonly guest?: true;
  /** The door reads its own body under its own limit. */
  readonly ownLimit?: true;
}

const STATIC = "Vantage's own files, the same for everyone";
const SIGN_IN = 'the way in';
const APP_SIGN_IN = "the way in for a person's app; limited by address";
const GUEST = "a guest link's signed token";
const RUN_KEY = "a run's own key, or a listener's";

const guest = (method: 'GET' | 'POST', path: string): Door[] => [
  { method, path: `/api/${path}`, why: GUEST, guest: true },
  { method, path: `/w/g/:token/api/${path}`, why: GUEST },
];
const session = (path: string): Door => ({ method: 'POST', path: `/api/v1/${path}`, why: RUN_KEY, ownLimit: true });

export const DOORS: readonly Door[] = [
  { method: 'GET', path: '/assets/fonts/:file', why: STATIC },
  { method: 'GET', path: '/assets/brand/:file', why: STATIC },
  { method: 'GET', path: '/assets/guide/*', why: STATIC },
  { method: 'GET', path: '/office/manifest.xml', why: STATIC },
  { method: 'GET', path: '/office/outlook.xml', why: STATIC },
  { method: 'GET', path: '/office/pane', why: 'an empty page that signs in once it runs' },
  { method: 'GET', path: '/office/send', why: 'an empty page that signs in once it runs' },
  { method: 'GET', path: '/office/commands', why: 'an empty page that signs in once it runs' },
  { method: 'GET', path: '/office/signed-in', why: SIGN_IN },
  { method: 'GET', path: '/beside', why: 'an empty page that runs on the sign-in the browser holds' },
  { method: 'GET', path: '/beside/signed-in', why: SIGN_IN },
  { method: 'GET', path: '/signin', why: SIGN_IN },
  { method: 'GET', path: '/auth/login', why: SIGN_IN },
  { method: 'GET', path: '/auth/callback', why: SIGN_IN },
  { method: 'GET', path: '/auth/logout', why: 'signing out of nothing does nothing' },
  { method: 'POST', path: '/auth/device', why: APP_SIGN_IN },
  { method: 'POST', path: '/auth/device/token', why: APP_SIGN_IN },
  { method: 'GET', path: '/auth/device/approve', why: 'sends its reader to sign in' },
  { method: 'GET', path: '/.well-known/oauth-authorization-server', why: 'where an app learns how to sign in' },
  { method: 'GET', path: '/.well-known/oauth-authorization-server/*', why: 'where an app learns how to sign in' },
  { method: 'GET', path: '/.well-known/oauth-protected-resource', why: 'where an app learns how to sign in' },
  { method: 'GET', path: '/.well-known/oauth-protected-resource/mcp', why: 'where an app learns how to sign in' },
  { method: 'POST', path: '/oauth/register', why: APP_SIGN_IN },
  { method: 'POST', path: '/oauth/token', why: APP_SIGN_IN },
  { method: 'GET', path: '/oauth/authorize', why: 'sends its reader to sign in' },
  { method: 'ALL', path: '/mcp', why: 'answers a caller with no token how to get one', ownLimit: true },
  { method: 'POST', path: '/api/telemetry', why: 'takes a page\'s own numbers and answers nothing; limited by address', ownLimit: true },
  { method: 'GET', path: '/g/:token', why: GUEST },
  { method: 'POST', path: '/g/:token', why: `${GUEST}, and its passcode, whose tries are counted` },
  { method: 'GET', path: '/embed/g/:token/:view', why: GUEST },
  { method: 'GET', path: '/unfollow/:token', why: "a mail's signed stop link, for people with no sign-in: a page that names nothing and presses it" },
  { method: 'GET', path: '/solved/:said/:token', why: "a mail's signed answer link, for people with no sign-in: a page that names nothing, and asks what is still wrong" },
  { method: 'POST', path: '/solved/:said/:token', why: "a mail's signed answer link: it answers one question, once, as the one person it was sent to, and reads nothing out" },
  { method: 'POST', path: '/solved/rate/:token', why: "a mail's signed answer link, once its person said yes: it keeps one rating of one request, and reads nothing out" },
  { method: 'POST', path: '/unfollow/:token', why: "a mail's signed stop link: it ends one person's watch of one request, and answers nothing of either" },
  ...guest('GET', 'bundle'),
  ...guest('GET', 'bundle/kit'),
  ...guest('GET', 'bundle/view'),
  ...guest('GET', 'bundle/file/:hash'),
  ...guest('GET', 'events'),
  ...guest('POST', 'presence'),
  { method: 'GET', path: '/api/bundle/recordings', why: GUEST, guest: true },
  { method: 'GET', path: '/api/bundle/recordings/audio', why: GUEST, guest: true },
  { method: 'PUT', path: '/api/v1/uploads/:token', why: 'a signed address that takes one file, once', ownLimit: true },
  { method: 'GET', path: '/api/v1/time/schema/:version', why: 'the published shape of a timesheet, for the system that takes it' },
  { method: 'POST', path: '/api/v1/time/submissions/:id/status', why: "the submission's own token, given to the time system alone" },
  ...['beat', 'turn', 'name', 'commits', 'opened', 'spend', 'pulse', 'ask', 'ask-end', 'stop', 'end', 'stack', 'where', 'standard'].map((p) => session(`session/${p}`)),
  ...['beat', 'wakes'].map((p) => session(`listeners/${p}`)),
];

/** Routes mounted before anyone is asked who they are: files of the release and the health checks, and a computer's reader, which signs each call with its certificate. */
export const BEFORE: readonly RegExp[] = [/^\/(healthz|readyz|manifest\.webmanifest)$/, /^\/[\w-]+\.(png|js|css)$/, /^\/app\//, /^\/tender\/v1\/readers\//];

const pattern = (path: string): RegExp => new RegExp(`^${path.replace(/[.]/g, '\\.').replace(/\*$/, '.*').replace(/:\w+/g, '[^/]+')}$`);
const OPEN = DOORS.map((d) => ({ ...d, at: pattern(d.path) }));

/** The door a call with no sign-in comes through, when it is open. */
export function openDoor(method: string, path: string, file: string | undefined): Door | undefined {
  const m = method === 'HEAD' ? 'GET' : method;
  return OPEN.find((d) => (d.method === 'ALL' || d.method === m) && d.at.test(path) && (!d.guest || file?.startsWith('g/') === true));
}

/** The most a caller nobody knows may send to a door that reads its body whole. */
const STRANGER_BYTES = 64 * 1024;

/** Refuses every call with no sign-in but one to an open door. */
export function shutDoors(): MiddlewareHandler<HubEnv> {
  const small = bodyLimit({ maxSize: STRANGER_BYTES, onError: (c) => c.json({ error: 'the body is too large' }, 413) });
  return async (c, next) => {
    if (c.get('principal')) return next();
    const door = openDoor(c.req.method, c.req.path, c.req.query('file'));
    if (!door) throw unauthorized();
    return door.ownLimit ? next() : small(c, next);
  };
}
