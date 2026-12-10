/**
 * A Claude Code session as a conversation's run holds it: what the run uses
 * of it, what it is started with, and the tools it holds. The engine starts
 * one for real; a test plays a script.
 */
import type { CanUseTool, PermissionMode, SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Background, ConversationMode, Effort, HeldAct } from './contract.ts';
import type { Person } from './instructions.ts';
import type { SessionStart } from './rewind.ts';
import type { LoadedSkill } from './skills/session.ts';
import type { WebDoor } from './web.ts';

/** The part of Claude Code's query a run uses. */
export interface Session extends AsyncIterable<SDKMessage> {
  interrupt(): Promise<unknown>;
  setModel(model?: string): Promise<void>;
  /** A level, or null for the model's default. */
  setEffort(effort: Effort | null): Promise<void>;
  setPermissionMode(mode: PermissionMode): Promise<unknown>;
  close(): void;
}

export interface SessionOptions {
  readonly conversationId: string;
  readonly model: string | undefined;
  readonly resume: string | undefined;
  /** Where in the resumed session to go on from, after the person went back or forked; a fork goes on in a session of its own. */
  readonly from?: SessionStart | undefined;
  readonly mode: ConversationMode;
  readonly effort: Effort | undefined;
  /** The tools the session holds, and what Sprout is told of them. */
  readonly door: Omit<Door, 'close'>;
  /** Who the session works for, as its instructions say it. */
  readonly person: Person;
  readonly canUseTool: CanUseTool;
  /** The turn the session opens for was sent to the background on this budget: its seat is held to it. */
  readonly background?: Background | undefined;
}

/** The tools a session holds, worked out when it opens, and how to let them go. */
export interface Door {
  readonly servers: Readonly<Record<string, McpServer>>;
  /** The skills the conversation began with, which it keeps until it ends. */
  readonly skills?: readonly LoadedSkill[];
  /** What Sprout is told of its outside tools, when it has any to speak of. */
  readonly outside?: string | undefined;
  /** The web, when the estate turned it on: Claude's own web tools, behind the estate's guards. */
  readonly web?: WebDoor | undefined;
  close(): Promise<void>;
}

/** Tells the conversation a call was kept for its person's Send, so its card shows. */
export type Held = (e: { readonly act: string; readonly tool: string; readonly body: HeldAct }) => Promise<void>;

/** Starts Claude Code on a stream of messages: the engine's starts it for real, a test's plays a script. */
export type StartSession = (input: AsyncIterable<SDKUserMessage>, o: SessionOptions) => Promise<Session>;
