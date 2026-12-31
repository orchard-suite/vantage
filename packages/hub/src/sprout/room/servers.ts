/**
 * The servers an admin plans with, a line each, as a cloud's price list says
 * them (VAN-5105), and what each has left for boxes. The hub knows no
 * cloud's sizes or prices.
 */
import type { Room } from '@vantage/host/contract';
import { z } from 'zod';
import type { BoxSize, PlanServer } from './plan.ts';

const GB = 1024 ** 3;
const LINE = /^([^:]{1,40}): *(\d{1,3}) cores?, *(\d{1,4}) GB(?:, *\$(\d{1,3}(?:\.\d{1,4})?) an hour)?$/;

export const CapacitySchema = z
  .object({
    servers: z.array(z.string().trim().regex(LINE, 'a server as "Medium: 4 cores, 32 GB, $0.30 an hour"')).max(5).default([]).describe('The server sizes to choose from, five at most, each as "Medium: 4 cores, 32 GB, $0.30 an hour" with its disk in the price; put the one that runs today first'),
    cores_max: z.number().int().positive().max(100_000).nullable().default(null).describe('The most cores the cloud lets the organization have; null is not known'),
  })
  .strict()
  .describe('The servers Plan servers chooses from (VAN-5105)');
export type CapacitySettings = z.output<typeof CapacitySchema>;

/** What a cloud holds back of the memory it sells a server with. */
const SEEN = 30.9 / 32;
/** What the system keeps of a server, where none is there to measure. */
const SYSTEM_GB = 5;
/** What the pods on every server keep, where none is there to measure. */
const EVERY: BoxSize = { cpu: 0.8, memory: 2 };

/** The sizes to plan with. The one that runs now has the room it was measured to have; another has what the same system would leave of it. */
export function planServers(room: Room | undefined, lines: readonly string[]): PlanServer[] {
  const node = room?.nodes.find((n) => n.ready && n.otherCpu !== undefined && n.otherMemory !== undefined) ?? room?.nodes.find((n) => n.ready);
  const has = node && { cpu: node.cpu, memory: node.memory / GB };
  const every = node?.otherCpu !== undefined && node.otherMemory !== undefined ? { cpu: node.otherCpu, memory: node.otherMemory / GB } : EVERY;
  const listed = lines.flatMap((l) => {
    const [, name, cores, memory, hour] = LINE.exec(l) ?? [];
    return name && cores && memory ? [{ name: name.trim(), cores: Number(cores), memory: Number(memory), ...(hour ? { hour: Number(hour) } : {}) }] : [];
  });
  // A server gives its pods a little less than it was sold with.
  const now = has && listed.find((s) => s.cores === Math.ceil(has.cpu) && s.memory >= has.memory && s.memory * 0.7 <= has.memory);
  const system = now && has ? now.memory * SEEN - has.memory : SYSTEM_GB;
  const left = (cpu: number, memory: number): BoxSize => ({ cpu: Math.max(0, cpu - every.cpu), memory: Math.max(0, memory - every.memory) });
  const all = listed.map((s): PlanServer => (has && s === now ? { ...s, room: left(has.cpu, has.memory), now: true } : { ...s, room: left(s.cores - 0.1 - 0.01 * s.cores, s.memory * SEEN - system) }));
  if (now || !has) return all;
  return [{ name: 'Current', cores: Math.ceil(has.cpu), memory: Math.round(has.memory), room: left(has.cpu, has.memory), now: true }, ...all];
}
