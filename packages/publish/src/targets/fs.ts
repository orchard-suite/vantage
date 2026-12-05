/**
 * Writes artifacts into a directory. The simplest target, and the one tests use.
 *
 * A site (VAN-3089) is the directory's whole content: the send is built
 * beside it and takes its place in one rename, so a reader never sees half
 * of one send and half of another, and a file the send leaves out is gone.
 * A file the directory already holds, byte for byte, is linked, not copied.
 */
import { existsSync, linkSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { z } from 'zod';
import { timed, type Artifact, type Target, type TargetContext } from '../target.ts';

const Config = z.object({ path: z.string().min(1).describe('Directory to write into; created when missing') }).strict();

/** Where an artifact goes under a directory; none may land outside it. */
function placed(dir: string, a: Artifact): string {
  const file = resolve(dir, a.filename);
  if (!file.startsWith(dir + sep)) throw new Error(`${a.filename} is outside ${dir}`);
  return file;
}

const same = (file: string, bytes: Uint8Array): boolean => existsSync(file) && Buffer.compare(readFileSync(file), bytes) === 0;

/** A whole site in place of the directory, at once. */
function replaceWith(ctx: TargetContext<z.output<typeof Config>>, dir: string, artifacts: readonly Artifact[]): { linked: number } {
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const next = join(dirname(dir), `.${basename(dir)}.next-${stamp}`);
  const old = join(dirname(dir), `.${basename(dir)}.old-${stamp}`);
  let linked = 0;
  try {
    for (const a of artifacts) {
      const file = placed(next, a);
      mkdirSync(dirname(file), { recursive: true });
      const before = join(dir, a.filename);
      if (same(before, a.bytes)) {
        linkSync(before, file);
        linked++;
      } else writeFileSync(file, a.bytes);
    }
    mkdirSync(next, { recursive: true });
    if (existsSync(dir)) renameSync(dir, old);
    renameSync(next, dir);
  } finally {
    rmSync(next, { recursive: true, force: true });
    rmSync(old, { recursive: true, force: true });
  }
  ctx.log.info('site replaced', { dir, files: artifacts.length, linked });
  return { linked };
}

export const fsTarget: Target<z.output<typeof Config>> = {
  id: 'fs',
  description: 'A directory on the hub host or a mounted share',
  configSchema: Config,
  async publish(ctx, artifacts) {
    const dir = resolve(ctx.config.path);
    ctx.log.info('publish start', { target: 'fs', dir, artifacts: artifacts.length });
    mkdirSync(dirname(dir), { recursive: true });
    const site = artifacts.length > 0 && artifacts.every((a) => a.kind === 'site');
    return timed('fs', async () => {
      if (site) replaceWith(ctx, dir, artifacts);
      else mkdirSync(dir, { recursive: true });
      const written = artifacts.map((a) => {
        const file = placed(dir, a);
        if (!site) {
          mkdirSync(dirname(file), { recursive: true });
          writeFileSync(file, a.bytes);
          ctx.log.debug('wrote', { file, bytes: a.bytes.byteLength });
        }
        return { artifact: a.filename, location: file, bytes: a.bytes.byteLength };
      });
      ctx.log.info('publish end', { target: 'fs', written: written.length });
      return { written, skipped: [] };
    }, ctx.now);
  },
};
