/**
 * An estate's own check, as a command: the whole output is written to a
 * folder, the command runs with that folder as its last argument, and
 * any exit but 0 fails the site. Each line it prints as `path: message`
 * is a finding at that path; any other line is a finding on the site.
 * The command comes from the hub's own settings, never a publication.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { z } from 'zod';
import type { Check, Finding } from '../check.ts';

/** An estate's command checks, as the hub's settings give them. */
export const CommandCheckSpecSchema = z
  .object({
    name: z.string().regex(/^[a-z][a-z0-9-]*$/),
    command: z.tuple([z.string().min(1)], z.string()),
    /** How long it may run, in milliseconds. */
    timeoutMs: z.number().int().min(1000).max(600_000).optional(),
  })
  .strict();
export const CommandChecksSchema = z.array(CommandCheckSpecSchema);
export type CommandCheckSpec = z.output<typeof CommandCheckSpecSchema>;

export function commandCheck(spec: CommandCheckSpec): Check {
  return {
    id: spec.name,
    description: `The estate's check ${spec.name}: ${spec.command.join(' ')}`,
    async run(files, ctx) {
      const dir = mkdtempSync(join(tmpdir(), 'vantage-check-'));
      try {
        for (const f of files) {
          const file = resolve(dir, f.filename);
          if (!file.startsWith(dir + sep)) continue;
          mkdirSync(dirname(file), { recursive: true });
          writeFileSync(file, f.bytes);
        }
        const proc = Bun.spawn([...spec.command, dir], { stdout: 'pipe', stderr: 'pipe', timeout: spec.timeoutMs ?? 120_000 });
        const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
        ctx.log.info('check command', { check: spec.name, code });
        if (code === 0) return [];
        const lines = `${stdout}\n${stderr}`.split('\n').map((l) => l.replaceAll(`${dir}/`, '').trim()).filter(Boolean);
        const found: Finding[] = lines.slice(0, 50).map((l) => {
          const m = /^([^\s:][^:]*?):\s*(.+)$/.exec(l);
          return m && files.some((f) => m[1]!.startsWith(f.filename)) ? { check: spec.name, path: m[1]!, message: m[2]! } : { check: spec.name, path: '-', message: l };
        });
        return found.length ? found : [{ check: spec.name, path: '-', message: `exited ${code}` }];
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  };
}
