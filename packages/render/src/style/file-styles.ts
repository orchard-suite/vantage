/**
 * Styles on a disk: a deck in a file names a style as a path from its own
 * folder (`style: ../brand/acme` or `../brand/acme.vantage.yaml`), and the
 * style's faces and logo are read from beside the style file.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { loadModelFromFile } from '@vantage/model';
import type { AssetSource } from '../hrefs.ts';
import type { HeldStyle, StyleSource } from './style.ts';

export class FileStyleSource implements StyleSource {
  private readonly held = new Map<string, HeldStyle | undefined>();

  constructor(private readonly dir: string) {}

  get(ref: string): HeldStyle | undefined {
    if (!this.held.has(ref)) this.held.set(ref, this.load(ref));
    return this.held.get(ref);
  }

  private load(ref: string): HeldStyle | undefined {
    const base = resolve(this.dir, ref);
    const file = [base, `${base}.vantage.yaml`, `${base}.yaml`].find((f) => /\.ya?ml$/.test(f) && existsSync(f));
    const model = file ? loadModelFromFile(file).model : undefined;
    if (!model) return undefined;
    const folder = dirname(file!);
    const assets: AssetSource = {
      read: (path) => {
        try {
          return new Uint8Array(readFileSync(join(folder, path)));
        } catch {
          return undefined;
        }
      },
    };
    return { model, assets };
  }
}
