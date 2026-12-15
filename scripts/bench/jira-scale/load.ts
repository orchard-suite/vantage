/**
 * Loads the plan's projects into a bench hub through its own doors, the
 * way an estate's move would: a workspace and a kind per project, every
 * ticket through the import door in batches (items, then links), each
 * attachment through the item file door, and each closed project archived
 * once it is in (VAN-3077, VAN-3078). Times each door, so the load is
 * also the measure of how fast tickets and files come in.
 */
import type { Person } from '../../scenario/door.ts';
import { fileBytes, tickets, type GenTicket, type Plan, type Project } from './tickets.ts';

export interface LoadedProject {
  readonly project: Project;
  readonly workspace: string;
  readonly kind: string;
  readonly keys: readonly string[];
  readonly words: readonly string[];
}

export interface Throughput {
  readonly tickets: number;
  readonly comments: number;
  readonly links: number;
  readonly ticketSeconds: number;
  readonly files: number;
  readonly fileBytes: number;
  readonly fileSeconds: number;
  readonly refusedFiles: number;
  readonly refusals: readonly string[];
}

const BATCH = 200;
const FILE_LANES = 8;

const kindYaml = (p: Project): string => `title: ${p.name}
kind:
  prefix: ${p.key}
  name: ${p.name}
  base: work-item
  labels:
    - { name: priority, type: choice, choices: [highest, high, medium, low, lowest] }
    - { name: issue_type, type: choice, choices: [story, bug, task, epic, sub_task] }
    - { name: opened, type: date }
    - { name: closed, type: date }
views: []
`;

const MAPPING = (p: Project, owner: string): string => `
state: Status
states:
  ${p.key}: { To Do: open, In Progress: doing, In Review: review, Done: done, "Won't Do": dropped }
owner: Assignee
labels:
  Priority: { label: priority, values: { Highest: highest, High: high, Medium: medium, Low: low, Lowest: lowest } }
  Issue Type: { label: issue_type, values: { Story: story, Bug: bug, Task: task, Epic: epic, Sub-task: sub_task } }
  Labels: ~
dates: { created: opened, closed: closed }
defaults: { owner: ${owner} }
`;

/** Sends a ticket the way a reader does: the ticket shape, without the bench's own file plan. */
const wire = ({ files: _files, ...t }: GenTicket): Omit<GenTicket, 'files'> => t;

/** Loads one project; `pool` is the random bytes every file draws from. */
export async function loadProject(lead: Person, reader: Person | undefined, plan: Plan, project: Project, pool: Uint8Array, log: (line: string) => void): Promise<{ loaded: LoadedProject; throughput: Throughput }> {
  const ws = await lead.call<{ slug: string }>('POST', '/workspaces', { name: project.name });
  if (reader) await lead.call('POST', `/workspaces/${ws.slug}/grants`, { role: 'viewer', subjectKind: 'user', subjectId: (await reader.call<{ userId: string }>('GET', '/me')).userId });
  await lead.call('POST', `/workspaces/${ws.slug}/documents`, { yaml: kindYaml(project) });
  const all = [...tickets(plan, project)];
  const known = all.map((t) => t.key);
  const body = (batch: readonly GenTicket[], phase: 'items' | 'links'): Record<string, unknown> => ({ kind: project.key, reader: 'jira', from: `Jira https://tracker.example.com project ${project.key}`, mapping: MAPPING(project, lead.email), tickets: batch.map(wire), known, phase, dryRun: false });
  const t0 = performance.now();
  const itemOf = new Map<string, string>();
  for (let i = 0; i < all.length; i += BATCH) {
    const made = await lead.call<{ items: { ticket: string; item: string }[] }>('PUT', '/items/import', body(all.slice(i, i + BATCH), 'items'));
    for (const m of made.items) itemOf.set(m.ticket, m.item);
  }
  for (let i = 0; i < all.length; i += BATCH) await lead.call('PUT', '/items/import', body(all.slice(i, i + BATCH), 'links'));
  const ticketSeconds = (performance.now() - t0) / 1000;

  const files = all.flatMap((t) => t.files.map((f) => ({ item: itemOf.get(t.key), f })));
  const refusals: string[] = [];
  let sent = 0;
  let bytes = 0;
  const f0 = performance.now();
  let next = 0;
  await Promise.all(
    Array.from({ length: FILE_LANES }, async () => {
      while (next < files.length) {
        const { item, f } = files[next++]!;
        if (!item) continue;
        try {
          await lead.upload(`/items/${item}/files?name=${encodeURIComponent(f.name)}`, fileBytes(f, pool), f.contentType, `file-${f.id}`);
          sent++;
          bytes += f.size;
        } catch (err) {
          refusals.push(`${f.id} (${Math.round(f.size / 1024 / 1024)} MB): ${(err as Error).message.slice(0, 160)}`);
        }
      }
    }),
  );
  const fileSeconds = (performance.now() - f0) / 1000;
  if (project.archived) await lead.call('POST', `/workspaces/${ws.slug}/archive`);
  const comments = all.reduce((n, t) => n + t.comments.length, 0);
  log(`${project.key}: ${all.length} tickets, ${comments} comments in ${ticketSeconds.toFixed(1)} s; ${sent} files, ${(bytes / 1024 ** 3).toFixed(2)} GB in ${fileSeconds.toFixed(1)} s${refusals.length ? `; ${refusals.length} files refused` : ''}${project.archived ? '; archived' : ''}`);
  const words = [...new Set(all.slice(0, 50).flatMap((t) => t.title.toLowerCase().split(' ')))].slice(0, 20);
  return {
    loaded: { project, workspace: ws.slug, kind: project.key, keys: [...itemOf.values()].slice(0, 200), words },
    throughput: { tickets: all.length, comments, links: all.reduce((n, t) => n + t.links.length, 0), ticketSeconds, files: sent, fileBytes: bytes, fileSeconds, refusedFiles: refusals.length, refusals: refusals.slice(0, 5) },
  };
}
