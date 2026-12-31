/**
 * The laptop's door. One MCP server that speaks for the disk and for a
 * hub: the tools that draw and check files run here; every tool the hub
 * has is passed to it with this machine's token; and wherever a tool takes
 * content, this door takes a path and sends the bytes itself, so no file
 * passes through the model. When the hub cannot be reached the local
 * tools keep working and a hub call answers with the reason.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { ITEM, WORK_IMPORT } from './item-tool.ts';
import { importFromTracker } from './tracker-import.ts';
import { WORKSPACE_ICONS, iconFormatOf } from './icon-tool.ts';
import { basename, join, resolve } from 'node:path';
import type { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { HubLink } from './hub.ts';
import { CORE, LAPTOP_CORE } from './catalog.ts';
import { createFront, firstOf, inProcess, type Backend, type CallMeasure } from './front.ts';
import { onHubContract, type SchemaPath } from './hub-contract.ts';
import { agentInstructions } from './instructions.ts';
import { registerGuideDoor, registerLocalTools, type SavedDocuments, type SavedDrawing } from './tools.ts';
import { drawnFrom } from './draw.ts';
import { READ, WRITE, WRITE_SHAPE_FILES } from './verbs.ts';
import { frame, readFrames } from './frames.ts';
import { checkout, rootsOf, sync } from './workcopy.ts';
import { restOf, textApiOf } from './hub-http.ts';
import { staleCopies } from './standard-copy.ts';
import { sessionRun } from './session-run.ts';
import { gitFacts, type GitFacts } from './session-facts.ts';
import { seatOf, type Seat } from './seat.ts';
import { RUN_HEADER } from './run-header.ts';

export interface BridgeOptions {
  /** Where bridge events go; stdout belongs to the protocol, so the CLI passes stderr. */
  readonly log?: (line: string) => void;
  /** Connects to the hub with the headers every call carries; tests hand in an in-process one. */
  readonly connectHub?: (link: HubLink, headers: Readonly<Record<string, string>>) => Promise<Client>;
  /** Reaches the hub's HTTP API; tests hand in the app's own. */
  readonly fetch?: (input: string | URL, init?: RequestInit) => Promise<Response>;
  /** List every tool and leave vantage_tool out. */
  readonly all?: boolean;
  readonly onCall?: (m: CallMeasure) => void;
  /** How often the bridge beats for its session's run (VAN-3080); tests shorten it. Default every fifteen seconds. */
  readonly beatEveryMs?: number;
  /** Where the session stands in git, sent with each beat; the folder the bridge runs in by default. */
  readonly facts?: () => Promise<GitFacts | undefined>;
  /** Where the session sits: this machine, its app, and the app's session or thread; read from the environment by default. */
  readonly seat?: Seat;
  /** This session's run; the agent runtime's own session id by default (sessionRun), else a new one. */
  readonly run?: string;
  /** What this session was handed (VAN-3074); the CLI reads VANTAGE_HANDOUT. The bridge sends it with the session's first claim that carries none. */
  readonly handout?: HandOut;
  /** A background run says what started it (VAN-2018): delegation:<number> or routine:<id>; the CLI reads VANTAGE_RUN_KIND. A session a person started sends none. */
  readonly runKind?: string;
}

/** A run's order as the item tool takes it. */
export type HandOut = NonNullable<z.infer<typeof ITEM.shape.actions>[number]['handout']>;

/** The order VANTAGE_HANDOUT gives: a JSON object of the item tool's handout, or plain words; none when it is unset or blank. */
export function handoutFrom(env: string | undefined): HandOut | undefined {
  const raw = env?.trim();
  if (!raw) return undefined;
  if (raw.startsWith('{')) {
    const parsed = ITEM.shape.actions.element.shape.handout.safeParse(JSON.parse(raw));
    if (!parsed.success || !parsed.data) throw new Error(`VANTAGE_HANDOUT is not a handout: ${parsed.error?.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ') ?? 'empty'}`);
    return parsed.data;
  }
  return { words: raw.slice(0, 2000) };
}

const BRIDGE_VERSION = '1.0.0';
/** The tools the bridge takes in place of the hub's that the hub checks: each listed by the hub's schema, with the parts the bridge rewrites. */
const ON_HUB_CONTRACT: Readonly<Record<string, readonly SchemaPath[]>> = { [ITEM.name]: ITEM.laptopParts };
/** How often a bridge beats by default: the hub counts a run lost after three beats go unheard (VAN-3080). */
const BEAT_EVERY_MS = 15_000;

/** A bridge: the server a session talks to, and the call that ends its run as the session closes. */
export type Bridge = Server & { readonly endRun: () => Promise<void> };

/** What a beat said came back or was taken while the run was gone, for the session to hear on its next answer. */
export function beatNews(a: { back?: readonly string[]; taken?: readonly { item: string; by: string }[]; heard?: readonly { item: string; by: string; text: string }[]; done?: readonly { item: string; step: string; by: string; text: string | null }[]; stopped?: readonly { item: string; by: string }[]; resumed?: { by: string; items: readonly string[] }; reread?: { by: string } }): string | undefined {
  const lines = [
    ...(a.back?.length ? [`This session went quiet and the hub ended its claims; they are yours again: ${a.back.join(', ')}.`] : []),
    ...(a.taken ?? []).map((t) => `This session went quiet, and ${t.by} took ${t.item} meanwhile: stop working on it, and tell your person.`),
    ...(a.stopped ?? []).map((t) => `${t.by} stopped this run on ${t.item}: stop working on it now, leave a note of where you stopped, and tell your person.`),
    ...(a.resumed ? [`${a.resumed.by} resumed this run${a.resumed.items.length ? `: claim ${a.resumed.items.join(', ')} again and go on where you stopped` : ''}.`] : []),
    ...(a.reread ? [`The instructions you began with changed since, and ${a.reread.by} asks you to read them again now: vantage_read instructions/@me. Work to what it says from here on.`] : []),
    ...(a.heard ?? []).map((h) => `${h.by} steers you on ${h.item}: ${h.text}`),
    ...(a.done ?? []).map((d) => `${d.by} marked ${d.step} done, the step ${d.item} waited on${d.text ? `: ${d.text}` : ''}. Go on with ${d.item}.`),
  ];
  return lines.length ? lines.join('\n') : undefined;
}
export { RUN_HEADER };
/** The header a session's own key rides in on its signed-in connection (VAN-3167), where the hub keeps it for the run. */
export const RUN_KEY_HEADER = 'x-vantage-run-key';
/** What a run key starts with as a bearer: on a session route the key is the call's `Authorization: Bearer`, so it passes a front door as any bearer does. */
export const RUN_KEY_BEARER = 'vrk_';
/** The header the machine's listener key rides in on a signed-in connection (ORC-1027 point 2), where the hub ties it to the person. */
export const LISTENER_KEY_HEADER = 'x-vantage-listener-key';
/** What a listener key starts with as a bearer: it opens the listener's beat and nothing else. */
export const LISTENER_KEY_BEARER = 'vlk_';
/** The header a background run sends on every call (VAN-2018): delegation:<number> or routine:<id>. A person's own session sends none. */
export const RUN_KIND_HEADER = 'x-vantage-run-kind';
/** The header an org admin's call sends to read restricted workspaces on purpose (VAN-2023): `read`. Estate reach leaves them out without it. */
export const RESTRICTED_HEADER = 'x-vantage-restricted';
/** The header an import's own calls send beside the import verb, such as a ticket's files (VAN-3027): what they write is the import's, not a person's or an agent's. */
export const IMPORT_HEADER = 'x-vantage-import';
/** The header a job's runtime sends with its template agent's installs token (VAN-3106): the install a run works for. The token then reaches that install's workspace alone. */
export const INSTALL_HEADER = 'x-vantage-install';
/** The header that says which door a call comes through: `bridge`, the plugin's bridge, which works on files, or `direct`; the hub serves that door's guide. */
export const DOOR_HEADER = 'x-vantage-door';
/** The header that says which agent a session runs, as that agent names itself to a server it opens (`claude-code`, `codex`), so a page draws the work with that agent's logo (VAN-5010). */
export const AGENT_HEADER = 'x-vantage-agent';
/** The header that carries a hub token where Authorization cannot: a Claude Code plugin's static header, since a static Authorization, set at all, turns off the client's own sign-in. The hub tries it before Authorization. */
export const TOKEN_HEADER = 'x-vantage-token';
const answer = (t: string, isError = false): CallToolResult => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError } : {}) });

type Reply = { content: ({ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string })[]; isError?: boolean };
/** A hub answer as the local tools hand it on: its text and its pictures. */
function reply(r: CallToolResult): Reply {
  const content: Reply['content'] = [];
  for (const c of r.content) {
    if (c.type === 'text') content.push({ type: 'text', text: c.text });
    else if (c.type === 'image') content.push({ type: 'image', data: c.data, mimeType: c.mimeType });
  }
  return { content, ...(r.isError ? { isError: true } : {}) };
}

/** The server for a laptop with no hub: the tools that work on files, and the guide. */
export function createLocalDoor(opts: Pick<BridgeOptions, 'all' | 'onCall'> = {}): Server {
  const tools = new McpServer({ name: 'vantage-local', version: BRIDGE_VERSION });
  registerLocalTools(tools, { files: true });
  registerGuideDoor(tools);
  return createFront(inProcess(tools), { name: 'vantage', version: BRIDGE_VERSION, instructions: agentInstructions({ laptop: false }), core: CORE, all: opts.all, onCall: opts.onCall });
}

/** What to tell the session when the hub says this machine's token acts as its person alone, with no agent. */
async function agentlessNotice(link: HubLink, fetchHub: NonNullable<BridgeOptions['fetch']>, sent: Record<string, string>): Promise<string | undefined> {
  try {
    const res = await fetchHub(`${link.url}/api/v1/me`, { headers: { authorization: `Bearer ${link.token}`, ...sent } });
    if (!res.ok) return undefined;
    const me = (await res.json()) as { agent?: unknown; via?: string; token?: { kind?: string } };
    if (me.agent || me.via !== 'token' || me.token?.kind !== 'personal') return undefined;
    return `This machine's hub token names no agent, so this session's work is recorded as its person. Tell the person to run: vantage login ${link.url}`;
  } catch {
    return undefined;
  }
}

export async function createBridge(link: HubLink, opts: BridgeOptions = {}): Promise<Bridge> {
  const log = opts.log ?? ((line: string) => process.stderr.write(`${line}\n`));
  const connectHub = opts.connectHub ?? connectHttpHub;
  const fetchHub = opts.fetch ?? fetch;
  // One run per session: the claims it takes are its own, and another session for the same person is refused them.
  // The runtime's own session id is the run, so the estate's cost meter knows the run by the id it already holds.
  const run = opts.run ?? sessionRun() ?? randomUUID();
  const sent: Record<string, string> = { [RUN_HEADER]: run, [DOOR_HEADER]: 'bridge', ...(opts.runKind?.trim() ? { [RUN_KIND_HEADER]: opts.runKind.trim() } : {}) };
  let hub: Client | undefined;
  // Said once, on the session's next answer: that this machine's token names no agent (VAN-3074), and what a beat brought back (VAN-3080).
  const tell: string[] = [];

  const hubClient = async (): Promise<Client> => {
    if (hub) return hub;
    hub = await connectHub(link, sent);
    log(`vantage: connected to hub ${link.url} as run ${run}`);
    const unnamed = await agentlessNotice(link, fetchHub, sent);
    if (unnamed) {
      tell.push(unnamed);
      log(`vantage: ${unnamed}`);
    }
    return hub;
  };
  const callHub = async (name: string, args: Record<string, unknown>): Promise<CallToolResult> => {
    try {
      const r = (await (await hubClient()).callTool({ name, arguments: args })) as CallToolResult;
      if (!tell.length) return r;
      const said = tell.splice(0).join('\n');
      return { ...r, content: [{ type: 'text', text: said }, ...r.content] };
    } catch (err) {
      hub = undefined;
      const message = `the hub at ${link.url} did not answer ${name}: ${(err as Error).message}`;
      log(`vantage: ${message}`);
      return answer(`${message}. If the token was revoked, run: vantage login ${link.url}`, true);
    }
  };
  // What the hub listed last: a tool the bridge takes in its place is listed by the hub's schema.
  let hubListed: readonly Tool[] = [];
  const hubBackend: Backend = {
    async listTools(): Promise<Tool[]> {
      try {
        const { tools } = await (await hubClient()).listTools();
        hubListed = tools;
        return tools;
      } catch (err) {
        hub = undefined;
        log(`vantage: hub ${link.url} unreachable, serving local tools only: ${(err as Error).message}`);
        return [];
      }
    },
    callTool: callHub,
  };

  const rest = restOf(link, fetchHub, sent);
  const api = textApiOf(rest);

  /** The hub draws its own copy and answers the file; the bridge takes the bytes, so a path on this machine can receive them. */
  const drawnBy = async (tool: string, address: string, args: object, extension: string): Promise<SavedDrawing> => {
    const r = await callHub(tool, { address, ...args });
    const drawn = r.isError ? undefined : drawnFrom(r.content, extension);
    return drawn ? { drawn } : { refused: reply(r) };
  };
  const saved: SavedDocuments = {
    validate: async (address) => reply(await callHub('vantage_validate', { address })),
    drawView: (address, args) => drawnBy('vantage_render', address, args, args.format),
    drawDocument: (address, args) => drawnBy('vantage_export', address, args, args.format),
    drawExplore: (address, args) => drawnBy('vantage_explore', address, args, 'png'),
  };

  const laptop = new McpServer({ name: 'vantage-laptop', version: BRIDGE_VERSION });
  registerLocalTools(laptop, { files: true, saved });
  const guarded = async (run: () => Promise<CallToolResult>): Promise<CallToolResult> => {
    try {
      return await run();
    } catch (err) {
      return answer((err as Error).message, true);
    }
  };

  laptop.registerTool(WRITE.name, { description: `${WRITE.description} Text that is on disk is given as its path.`, inputSchema: WRITE_SHAPE_FILES }, (args) =>
    guarded(async () => {
      const writes = args.writes.map((w) => {
        if (w.file === undefined && w.text === undefined) throw new Error(`${w.address}: give text, or file with the path of the text`);
        return { address: w.address, text: w.file !== undefined ? readFileSync(resolve(w.file), 'utf8') : w.text!, ...(w.as ? { as: w.as } : {}) };
      });
      const assets = args.assets ? Object.fromEntries(Object.entries(args.assets).map(([name, path]) => [name, readFileSync(resolve(path)).toString('base64')])) : undefined;
      return callHub(WRITE.name, { writes, ...(assets ? { assets } : {}), ...(args.message ? { message: args.message } : {}) });
    }),
  );

  // The session's run beats while it lives (VAN-3080): the hub keeps its claims while the beats arrive and renews them, so a claim never costs the model a turn, and ends them soon after the beats stop.
  const facts = opts.facts ?? (() => gitFacts(process.env['VANTAGE_SESSION_DIR'] ?? process.cwd()));
  // Where the session sits (ORC-1021), so a listener on this machine resumes it when a wait it made ends.
  const seat = opts.seat ?? seatOf();
  let beating = true;
  let quiet = false;
  const beatOnce = async (): Promise<void> => {
    if (!beating) return;
    try {
      const where = await facts();
      const answer = (await (await rest('POST', '/runs/beat', { ...(where ? { facts: where } : {}), seat })).json()) as Parameters<typeof beatNews>[0];
      const news = beatNews(answer);
      if (news) {
        tell.push(news);
        log(`vantage: ${news}`);
      }
      if (quiet) log('vantage: beating again');
      quiet = false;
    } catch (err) {
      const message = (err as Error).message;
      // A token that names no agent has no run to beat for: its claims keep the 20-minute timer.
      if (message.startsWith('403')) {
        beating = false;
        clearInterval(beatTimer);
      }
      if (!quiet) log(`vantage: the beat did not reach the hub: ${message}`);
      quiet = true;
    }
  };
  const beatTimer = setInterval(() => void beatOnce(), opts.beatEveryMs ?? BEAT_EVERY_MS);
  beatTimer.unref?.();
  void beatOnce();
  // Ends the run once, as the session closes: its claims end as exited at once, not when the beats are missed.
  let ended: Promise<void> | undefined;
  const endRun = (): Promise<void> => {
    clearInterval(beatTimer);
    beating = false;
    ended ??= rest('POST', '/runs/end')
      .then(() => log(`vantage: run ${run} ended`))
      .catch((err: unknown) => log(`vantage: ending the run did not reach the hub: ${(err as Error).message}`));
    return ended;
  };
  // The session's order rides on its first claim that carries none, until one lands.
  let handout = opts.handout;
  laptop.registerTool(ITEM.name, { description: `${ITEM.description} A file to attach is given by its path.`, inputSchema: ITEM.laptopShape }, (args) =>
    guarded(async () => {
      const handed = handout ? args.actions.findIndex((a) => a.claim && !a.handout) : -1;
      // The bridge makes each action's key, so a call it sends again lands once.
      const actions = args.actions.map(({ attach, ...a }, i) => ({
        ...a,
        ...(i === handed ? { handout } : {}),
        key: a.key ?? randomUUID(),
        ...(attach ? { attach: { name: basename(attach.file), data: readFileSync(resolve(attach.file)).toString('base64'), ...(attach.contentType ? { contentType: attach.contentType } : {}), ...(attach.caption ? { caption: attach.caption } : {}), ...(attach.shot ? { shot: attach.shot } : {}) } } : {}),
      }));
      const r = await callHub(ITEM.name, { actions });
      const lines = r.content.map((c) => (c.type === 'text' ? c.text : '')).join('\n').split('\n');
      for (const a of args.actions) {
        const said = lines.find((l) => l.startsWith(`${a.item} `) || l.startsWith(`[${a.item} `) || l.startsWith(`[${a.item}]`)) ?? '';
        if (!a.item) continue;
        if (a.claim && said.includes('keeps its order')) handout = undefined;
      }
      return r;
    }),
  );

  laptop.registerTool(WORKSPACE_ICONS.name, { description: `${WORKSPACE_ICONS.description} A picture to put is given by its path.`, inputSchema: WORKSPACE_ICONS.laptopShape }, ({ file, format, ...args }) =>
    guarded(async () => {
      if (!file) return callHub(WORKSPACE_ICONS.name, { ...args, ...(format ? { format } : {}) });
      const as = format ?? iconFormatOf(file);
      if (!as) return answer(`${basename(file)} is not a picture an icon can be; give format, or a file ending in .svg, .png, .jpg, .gif, or .webp`, true);
      return callHub(WORKSPACE_ICONS.name, { ...args, format: as, data: readFileSync(resolve(file)).toString('base64') });
    }),
  );

  laptop.registerTool(WORK_IMPORT.name, { description: WORK_IMPORT.description, inputSchema: WORK_IMPORT.laptopShape }, ({ reader, kind, file, dryRun, ...args }) =>
    guarded(async () => {
      if (reader === 'markdown') {
        if (!file) return answer('give file: the path of the Markdown roadmap', true);
        return callHub(WORK_IMPORT.name, { reader, kind, text: readFileSync(resolve(file), 'utf8'), ...(dryRun ? { dryRun } : {}) });
      }
      const done = await importFromTracker(
        {
          importBatch: async (body) => (await rest('PUT', '/items/import', body)).json(),
          attach: async (item, name, contentType, body, key) => {
            const res = await fetchHub(`${link.url}/api/v1/items/${encodeURIComponent(item)}/files?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { authorization: `Bearer ${link.token}`, ...sent, [IMPORT_HEADER]: '1', 'content-type': contentType, 'idempotency-key': key }, body, duplex: 'half' } as RequestInit);
            if (!res.ok) throw new Error(`${res.status}: the hub refused the file`);
          },
        },
        { reader, kind, ...args, dryRun },
        { log },
      );
      return answer(done.text, done.isError);
    }),
  );

  laptop.registerTool(
    'vantage_decision_import',
    {
      description: 'Bring Markdown decision records from a folder on this machine into a registry. Every record keeps its number, dates, status, decision makers, and supersede links. The answer lists each file with its new citation, and everything that could not be mapped. dryRun: true reports and writes nothing; running it again skips records already there.',
      inputSchema: {
        registry: z.string(),
        dir: z.string().describe('Absolute path of the folder that holds the .md records'),
        dryRun: z.boolean().optional(),
      },
    },
    ({ registry, dir, dryRun }) =>
      guarded(async () => {
        const root = resolve(dir);
        const files = readdirSync(root)
          .filter((name) => /\.md$/i.test(name) && statSync(join(root, name)).isFile())
          .sort()
          .map((name) => ({ path: basename(name), text: readFileSync(join(root, name), 'utf8') }));
        if (!files.length) return answer(`${root} holds no .md files`, true);
        return callHub('vantage_decision_import', { registry, files, ...(dryRun ? { dryRun } : {}) });
      }),
  );

  laptop.registerTool(
    'vantage_checkout',
    {
      description: 'Write a document, a registry, a record, or a space from the hub into a folder as files, to edit with your own read, search, and edit tools. Then vantage_sync the folder. Use it for any change of more than a line or two.',
      inputSchema: { address: z.string().describe('workspace/document, SHOP, SHOP-2001, or a workspace'), dir: z.string().describe('Absolute path of the folder; it is made when missing') },
    },
    ({ address, dir }) => guarded(async () => answer(await checkout(api, link.url, address, dir))),
  );

  laptop.registerTool(
    'vantage_sync',
    {
      description: 'Send what changed in a working copy to the hub and bring back what changed there. One line per thing saved; a conflict is written into the file between markers, to fix and sync again. New pages and pictures in a document folder, and new record files under decisions/<REGISTRY>/, are sent too.',
      inputSchema: { dir: z.string().describe('Absolute path of the folder vantage_checkout wrote'), message: z.string().optional().describe('What changed and why, for the history') },
    },
    ({ dir, message }) =>
      guarded(async () => {
        const r = await sync(api, link.url, dir, message);
        return answer(r.text, r.isError);
      }),
  );

  const guide = new McpServer({ name: 'vantage-guide', version: BRIDGE_VERSION });
  registerGuideDoor(guide);

  // The laptop's own tools answer first, then the hub's; the guide alone stays reachable when the hub is not.
  const doors = firstOf([inProcess(laptop), hubBackend, inProcess(guide)]);
  // A read the hub did not answer names how old each copy on disk of what it asked for is, so a stale copy never passes as current (VAN-5007).
  const backend: Backend = {
    listTools: async () =>
      (await doors.listTools()).map((t) => {
        const parts = ON_HUB_CONTRACT[t.name];
        return parts ? onHubContract(t, hubListed.find((h) => h.name === t.name), parts) : t;
      }),
    async callTool(name, args) {
      const r = await doors.callTool(name, args);
      const read = name === READ.name && !hub ? z.object(READ.shape).safeParse(args) : undefined;
      if (!read?.success) return r;
      const stale = staleCopies(link.url, [...read.data.addresses, ...Object.keys(read.data.held ?? {})], new Date());
      return stale.length ? { ...r, content: [...r.content, { type: 'text', text: stale.join('\n') }] } : r;
    },
  };
  // The hub's own tools bring a space's instructions with their answers; a working copy moves over its text routes, so its first touch of a space asks for them.
  const beside = async (tool: string, args: Readonly<Record<string, unknown>>): Promise<string | undefined> => {
    try {
      const at = tool === 'vantage_checkout' ? [String(args['address'])] : tool === 'vantage_sync' ? rootsOf(String(args['dir']), link.url) : [];
      if (!at.length) return undefined;
      return frame(readFrames(await (await rest('POST', `/session/where?${new URLSearchParams(at.map((a) => ['address', a]))}`)).text()), 'where') || undefined;
    } catch (err) {
      log(`vantage: the instructions of where this copy is from did not come: ${(err as Error).message}`);
      return undefined;
    }
  };
  const front = createFront(backend, { name: 'vantage', version: BRIDGE_VERSION, instructions: agentInstructions({ laptop: true }), core: [...CORE, ...LAPTOP_CORE], all: opts.all, onCall: opts.onCall, beside });
  // The agent names itself as it opens the bridge: every call from here says it, and a beat says it now.
  front.oninitialized = () => {
    const agent = front.getClientVersion()?.name;
    if (!agent) return;
    sent[AGENT_HEADER] = agent;
    void beatOnce();
  };
  // When the session ends the bridge ends its run, and the hub lets its claims go at once.
  const closed = front.onclose;
  front.onclose = () => {
    void endRun();
    closed?.();
  };
  return Object.assign(front, { endRun });
}

async function connectHttpHub(link: HubLink, headers: Readonly<Record<string, string>>): Promise<Client> {
  // Every tool: this door decides what the agent is shown.
  const transport = new StreamableHTTPClientTransport(new URL(`${link.url}/mcp?tools=all`), { requestInit: { headers: { authorization: `Bearer ${link.token}`, ...headers } } });
  const client = new Client({ name: 'vantage-bridge', version: BRIDGE_VERSION });
  await client.connect(transport);
  return client;
}
