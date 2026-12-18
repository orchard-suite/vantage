/**
 * A tool the bridge takes in place of the hub's, listed by the hub's own
 * schema. The bridge's copy is as old as the plugin a machine loaded, and
 * the hub's as new as the hub; the two drift apart between releases. An
 * agent that read the older copy sends a shape the hub refuses, and the
 * bridge refuses the shape the hub takes. So the hub's schema is the one
 * listed, and the bridge keeps its own words only for the parts it
 * rewrites, such as a file given by its path.
 */
import type { Tool } from '@modelcontextprotocol/sdk/types.js';

/** A part of a JSON schema, as the keys that reach it. */
export type SchemaPath = readonly string[];

type Node = Record<string, unknown>;

const isNode = (v: unknown): v is Node => typeof v === 'object' && v !== null && !Array.isArray(v);

function at(schema: unknown, path: SchemaPath): unknown {
  let here = schema;
  for (const key of path) here = isNode(here) ? here[key] : undefined;
  return here;
}

/** The laptop's tool with the hub's schema, the laptop's parts set in it; the laptop's own when the hub lists no such tool. */
export function onHubContract(laptop: Tool, hub: Tool | undefined, parts: readonly SchemaPath[]): Tool {
  if (!hub) return laptop;
  const schema = structuredClone(hub.inputSchema);
  for (const path of parts) {
    const own = at(laptop.inputSchema, path);
    const parent = at(schema, path.slice(0, -1));
    const last = path.at(-1);
    if (own !== undefined && isNode(parent) && last !== undefined) parent[last] = own;
  }
  return { ...laptop, inputSchema: schema };
}
