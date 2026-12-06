/**
 * What the hub declares of its own tools to the runtime's gate (ORC-0068
 * point 1), the way a template declares its tools: the three risks of the
 * set, and each tool with whether it sends something out. A hub tool that
 * publishes, changes access, or adds a member sends out. The gate checks a
 * session's whole set, the hub's and every template's together; in a set
 * with all three risks it names the hub's tools that must wait for the
 * person's Send, and the hub holds those calls itself.
 */
import { CORE, GROUPS, type Backend } from '@vantage/mcp';

/**
 * The hub's own risks. Its connectors, mirrors, and imports bring text
 * people outside the organization wrote; it holds each person's private
 * workspaces; and its tools change things.
 */
export const HUB_RISKS = { strangers: true, private: true, acts: true } as const;

type Args = Readonly<Record<string, unknown>>;

/** The hub tools that send out, each with the calls of it that do. */
export const SENDS_OUT: Readonly<Record<string, (args: Args) => boolean>> = {
  /** Publishes a document where people outside the hub read it. */
  vantage_publish: () => true,
  /** Changes who reads a thing; show only reads. */
  vantage_access: (a) => a['act'] !== 'show',
  /** Adds a member, hands the workspace to another person, or lifts the mark that keeps an area restricted. */
  vantage_workspaces: (a) => a['action'] === 'members' || a['action'] === 'owner' || a['action'] === 'unmark',
};

export interface HubDeclared {
  readonly risks: typeof HUB_RISKS;
  readonly tools: readonly { readonly id: string; readonly sends_out: boolean }[];
}

/** Every hub tool Sprout holds, each with whether it sends out. */
export function hubDeclared(): HubDeclared {
  const names = [...new Set([...CORE, ...Object.values(GROUPS).flatMap((g) => g.tools)])];
  return { risks: HUB_RISKS, tools: names.map((id) => ({ id, sends_out: id in SENDS_OUT })) };
}

/**
 * The hub tools that wait in a session the runtime did not check: one with
 * no outside tools, or whose runtime did not answer. The hub's own set
 * holds all three risks, so every tool of it that sends out waits.
 */
export function waitsAlone(): string[] {
  return HUB_RISKS.strangers && HUB_RISKS.private && HUB_RISKS.acts ? Object.keys(SENDS_OUT) : [];
}

/**
 * The hub's tools with the calls that wait held back: a tool that waits,
 * called in a way that sends out, is kept for the person's Send and
 * answers what `hold` says in place of doing anything.
 */
export function holding<B extends Backend>(backend: B, waits: ReadonlySet<string>, hold: (tool: string, args: Record<string, unknown>) => Promise<string>): B {
  return {
    ...backend,
    callTool: async (name, args) => {
      if (waits.has(name) && SENDS_OUT[name]?.(args) === true) return { content: [{ type: 'text', text: await hold(name, args) }] };
      return backend.callTool(name, args);
    },
  };
}
