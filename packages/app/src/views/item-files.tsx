/**
 * The item's files, each a download, with a remove control beside each
 * file the reader may remove. Removing asks why, since the history keeps
 * it, and deletes the file's bytes for good.
 */
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';

export function Files({ files }: { readonly files: ItemModel['files'] }) {
  const w = useWrite();
  if (!files.length) return null;
  const remove = (name: string, url: string): void => {
    const why = window.prompt(`Remove ${name}? Its file is deleted for good; the history keeps its name and why. Why does it go?`)?.trim();
    if (why) void w.run('DELETE', url, { note: why });
  };
  return (
    <section className="cs-files">
      <h2>Files</h2>
      <ul className="dec-links">
        {files.map((f) => (
          <li key={f.href}>
            <a href={f.href}>{f.name}</a> <span className="caps">{f.size}</span>
            {f.remove ? (
              <button type="button" className="ib" aria-label={`Remove ${f.name}`} title={`Remove ${f.name}`} disabled={w.busy} onClick={() => remove(f.name, f.remove!)}>
                <Icon name="trash" size={14} />
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      <WriteError text={w.error} />
    </section>
  );
}
