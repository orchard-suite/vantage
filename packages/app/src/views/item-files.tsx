/**
 * The item's files (VANW-358). A picture and a page show small, each a
 * link the page's viewer opens at full size (file-viewer.tsx, which the
 * page holds): in a strip while the list is shut, and beside their names
 * once it opens, with what each shows and the day it came. Any other file
 * is its name, and downloads when a browser cannot draw it. Removing asks
 * why, since the history keeps it, and deletes the file's bytes for good.
 */
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';

type File = ItemModel['files'][number];

/** Whether a file has a small picture of itself. */
const drawn = (f: File): boolean => f.preview === 'image' || f.preview === 'page';

/** A file drawn small. A page draws in a frame where nothing runs, and takes no press or focus of its own. */
function Small({ f }: { readonly f: File }) {
  return (
    <span className="if-pic">
      {f.preview === 'image' ? <img src={f.href} alt="" loading="lazy" decoding="async" /> : <iframe src={f.href} title={f.name} sandbox="" loading="lazy" tabIndex={-1} aria-hidden="true" referrerPolicy="no-referrer" />}
    </span>
  );
}

/** The pictures and pages in the order they came, so a mockup and what shipped stand side by side. */
export function FileStrip({ files }: { readonly files: ItemModel['files'] }) {
  const shown = files.filter(drawn);
  if (!shown.length) return null;
  return (
    <ul className="if-strip" aria-label="Pictures and pages">
      {shown.map((f) => (
        <li key={f.href}>
          <a href={f.href} title={f.name}>
            <Small f={f} />
            <span className="if-says">{f.caption ?? f.name}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

export function Files({ files }: { readonly files: ItemModel['files'] }) {
  const w = useWrite();
  if (!files.length) return null;
  const remove = (name: string, url: string): void => {
    const why = window.prompt(`Remove ${name}? Its file is deleted for good; the history keeps its name and why. Why does it go?`)?.trim();
    if (why) void w.run('DELETE', url, { note: why });
  };
  return (
    <>
      <ul className="if-list">
        {files.map((f) => (
          <li key={f.href}>
            {drawn(f) ? (
              <a href={f.href} tabIndex={-1} aria-hidden="true">
                <Small f={f} />
              </a>
            ) : null}
            <span className="if-words">
              <a href={f.href}>{f.name}</a>
              {f.caption ? <span className="if-says">{f.caption}</span> : null}
              <span className="if-facts">{`Attached ${f.day}, ${f.size}`}</span>
            </span>
            {f.remove ? (
              <button type="button" className="ib" aria-label={`Remove ${f.name}`} title={`Remove ${f.name}`} disabled={w.busy} onClick={() => remove(f.name, f.remove!)}>
                <Icon name="trash" size={14} />
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      <WriteError text={w.error} />
    </>
  );
}
