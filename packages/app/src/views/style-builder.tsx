/**
 * The style builder (VAN-3034): a steward edits a style's colors, face,
 * logo, frame, and rules beside a live preview of every layout and of the
 * decks that follow the style, each with the slides that would no longer
 * fit. It saves the `style:` block an agent patches through the styles API,
 * and publishes an edition with a note. A reader who is not a steward sees
 * it read only. The hub draws every picture.
 */
import { PageHeader } from '../kit/marks.tsx';
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { Refused, send } from '../lib/api.ts';

type Style = { [k: string]: unknown };

interface Loaded {
  readonly style: Style;
  readonly version: string;
  readonly canEdit: boolean;
  readonly editions: readonly { readonly edition: number; readonly publishedAt: string; readonly note?: string }[];
}

interface Preview {
  readonly problems: readonly string[];
  readonly contrast: readonly { readonly name: string; readonly ratio: number; readonly needs: number; readonly ok: boolean }[];
  readonly sample?: string;
  readonly decks: readonly { readonly address: string; readonly slides: number; readonly problems: readonly string[]; readonly sheet?: string }[];
  readonly more: number;
}

const COLORS: readonly (readonly [string, string])[] = [
  ['canvas', 'Canvas: the slide behind everything'],
  ['ink', 'Ink: titles and body text'],
  ['muted', 'Muted: captions, labels, the footer'],
  ['accent', 'Accent: rules, markers, the one brand color'],
  ['rule', "Rule: a table's lines (default muted)"],
  ['fill', "Fill: a table's head row (default canvas)"],
];

/** The rest of a logo set, each optional beside the logo itself. */
const LOGOS: readonly (readonly [string, string, string])[] = [
  ['logo.dark', 'Dark', 'The logo on a dark page. Without it, dark uses the logo above.'],
  ['logo.mark', 'Square', "The logo as a square sign. Your own part of the guide wears it beside your organization's name."],
  ['logo.markDark', 'Square, dark', 'The square sign on a dark page.'],
];

const HEX = /^#[0-9a-f]{6}$/i;

/** The value at a dotted path of the style. */
function at(s: Style, path: string): unknown {
  return path.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Style)[k] : undefined), s);
}

/** A copy of the style with the path set, or removed when `v` is undefined; an object left empty goes too. */
function put(s: Style, path: string, v: unknown): Style {
  const [k, ...rest] = path.split('.') as [string, ...string[]];
  const out: Style = { ...s };
  const next = rest.length ? put(out[k] && typeof out[k] === 'object' ? (out[k] as Style) : {}, rest.join('.'), v) : v;
  if (next === undefined || (rest.length && Object.keys(next as Style).length === 0)) delete out[k];
  else out[k] = next;
  return out;
}

/** An SVG the hub drew, as an image; its address is let go when it leaves. */
function Svg({ svg, alt }: { readonly svg: string; readonly alt: string }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const u = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [svg]);
  return url ? <img src={url} alt={alt} /> : null;
}

const Problems = ({ items }: { readonly items: readonly string[] }) => (
  <ul className="sb-problems">
    {items.map((t) => (
      <li key={t}>{t}</li>
    ))}
  </ul>
);

const words = (e: unknown): string => (e instanceof Refused || e instanceof Error ? e.message : 'That did not work.');

export function StyleBuilder({ view: m }: { readonly view: ViewOf<'style'> }) {
  const api = `/api/v1/styles/${m.address.split('/').map(encodeURIComponent).join('/')}`;
  const [loaded, setLoaded] = useState<Loaded>();
  const [style, setStyle] = useState<Style>({});
  const [files, setFiles] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ text: string; bad: boolean }>({ text: '', bad: false });
  const [preview, setPreview] = useState<Preview>();
  const [note, setNote] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const say = (text: string, bad = false): void => setSaid({ text, bad });
  const edit = loaded?.canEdit === true;

  const draw = useCallback(
    (s: Style, f: Record<string, string>) =>
      send<Preview>('POST', `${api}/preview`, { style: s, files: f })
        .then(setPreview)
        .catch((e: unknown) => setSaid({ text: words(e), bad: true })),
    [api],
  );

  const load = useCallback(
    () =>
      send<Loaded>('GET', api)
        .then((j) => {
          setLoaded(j);
          setStyle(j.style);
          setFiles({});
          setDirty(false);
          return draw(j.style, {});
        })
        .catch((e: unknown) => setSaid({ text: words(e), bad: true })),
    [api, draw],
  );

  useEffect(() => {
    void load();
    return () => clearTimeout(timer.current);
  }, [load]);

  /** Takes one change into the draft, and draws it again a moment after the last. */
  const change = (next: Style, f: Record<string, string> = files): void => {
    setStyle(next);
    setDirty(true);
    say('Not saved yet.');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void draw(next, f), 450);
  };
  const setAt = (path: string, v: unknown): void => change(put(style, path, v));
  const text = (path: string, keep = false) => (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setAt(path, e.target.value === '' && !keep ? undefined : e.target.value);
  const list = (path: string, by: string) => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const xs = e.target.value
      .split(by === '\n' ? /\n/ : /,/)
      .map((x) => x.trim())
      .filter(Boolean);
    setAt(path, xs.length ? xs : undefined);
  };
  const str = (path: string): string => {
    const v = at(style, path);
    return v === undefined || v === null ? '' : String(v);
  };
  const strs = (path: string, by: string): string => {
    const v = at(style, path);
    return Array.isArray(v) ? v.join(by === '\n' ? '\n' : ', ') : '';
  };
  const bool = (path: string): boolean => {
    const v = at(style, path);
    return v === undefined || Boolean(v);
  };

  const upload = (path: string, dir: string) => (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const name = `${dir}/${f.name.replace(/[^A-Za-z0-9._-]+/g, '-')}`;
    const r = new FileReader();
    r.onload = () => {
      const nextFiles = { ...files, [name]: String(r.result).split(',')[1] ?? '' };
      let next = put(style, path, name);
      if (path === 'font.regular' && !at(next, 'font.family')) next = put(next, 'font.family', f.name.replace(/[-_ ]?(Regular)?\.ttf$/i, ''));
      setFiles(nextFiles);
      change(next, nextFiles);
    };
    r.readAsDataURL(f);
  };

  const save = async (): Promise<void> => {
    setBusy(true);
    say('Saving.');
    try {
      const j = await send<{ message: string }>('PUT', api, { style, files, expectedVersion: loaded?.version });
      say(j.message.split('\n')[0] ?? '');
      await load();
    } catch (e) {
      say(words(e), true);
    } finally {
      setBusy(false);
    }
  };

  const publish = async (): Promise<void> => {
    if (dirty) return say('Save the draft first; an edition is the saved draft.', true);
    setBusy(true);
    say('Publishing.');
    try {
      const j = await send<{ edition: { edition: number }; decks: readonly { problems: readonly string[] }[] }>('POST', `${api}/publish`, { note: note.trim() });
      const bad = j.decks.filter((d) => d.problems.length).length;
      say(`Published edition ${j.edition.edition}. ${bad ? `${bad} deck(s) now have slides that do not fit.` : 'Every deck that follows it fits.'}`, bad > 0);
      setNote('');
      await load();
    } catch (e) {
      say(words(e), true);
    } finally {
      setBusy(false);
    }
  };

  const ratio = (name: string): ReactNode => {
    const c = preview?.contrast.find((x) => x.name === name);
    return <span className={c ? `sb-ratio ${c.ok ? 'ok' : 'bad'}` : 'sb-ratio'}>{c ? `${c.ratio.toFixed(2)}:1, needs ${c.needs}:1` : ''}</span>;
  };

  const color = (set: 'colors' | 'dark', key: string, label: string): ReactNode => {
    const path = `${set}.${key}`;
    const v = str(path);
    return (
      <div className="sb-color" key={path}>
        <label htmlFor={`sb-${set}-${key}`}>{label}</label>
        <span className="sb-pair">
          <input type="color" aria-label={`${label} picker`} value={HEX.test(v) ? v : ''} disabled={!edit} onChange={(e) => setAt(path, e.target.value)} />
          <input className="field" id={`sb-${set}-${key}`} placeholder="#rrggbb" spellCheck={false} autoComplete="off" value={v} disabled={!edit} onChange={text(path)} />
        </span>
        {ratio(set === 'dark' ? `dark ${key} on dark canvas` : `${key} on canvas`)}
      </div>
    );
  };

  const face = (weight: string, hint: string): ReactNode => (
    <div className="sb-file" key={weight}>
      <span className="caps">{weight}</span>
      <code>{str(`font.${weight}`) || 'none'}</code>
      <label className="btn sm">
        Upload .ttf
        <input type="file" accept=".ttf,font/ttf" hidden disabled={!edit} onChange={upload(`font.${weight}`, 'fonts')} />
      </label>
      <span className="f-hint">{hint}</span>
    </div>
  );

  const dark = Boolean(style['dark']);
  const over = (preview?.decks ?? []).filter((d) => d.problems.length).map((d) => `${d.address}: ${d.problems.length}`);
  const editions = loaded?.editions ?? [];

  return (
    <div className="sb">
      <PageHeader
        tile={{ form: 'icon', icon: 'deck' }}
        title={m.title}
        sub={[<code key="a">{m.address}</code>, loaded ? (editions[0] ? `Edition ${editions[0].edition} published` : 'Never published') : null, loaded ? <span key="p" className="pill">{edit ? 'Steward' : 'Read only'}</span> : null]}
        actions={
          <>
            <span className={said.bad ? 'sb-say bad' : 'sb-say'} role="status">
              {said.text}
            </span>
            <button className="btn" type="button" disabled={!edit || !dirty || busy} onClick={() => void save()}>
              Save draft
            </button>
          </>
        }
      />
      <div className="sb-grid">
        <form className="sb-form" autoComplete="off" onSubmit={(e) => e.preventDefault()}>
          <fieldset>
            <legend>Colors</legend>
            <p className="f-hint">Ink and muted must read at 4.5:1 on the canvas, the accent at 3:1. Each says how it reads now.</p>
            {COLORS.map(([k, l]) => color('colors', k, l))}
          </fieldset>
          <fieldset>
            <legend>Dark colors</legend>
            <label className="sb-check">
              <input type="checkbox" checked={dark} disabled={!edit} onChange={(e) => setAt('dark', e.target.checked ? { ...((style['colors'] as Style | undefined) ?? {}) } : undefined)} /> Draw decks in these colors in the dark theme
            </label>
            {dark ? <div>{COLORS.slice(0, 4).map(([k, l]) => color('dark', k, l))}</div> : null}
          </fieldset>
          <fieldset>
            <legend>Face</legend>
            <div className="sb-row">
              <label htmlFor="sb-family">Family</label>
              <input className="field" id="sb-family" placeholder="The name PowerPoint and a browser know it by" value={str('font.family')} disabled={!edit} onChange={text('font.family')} />
            </div>
            {face('regular', 'Needed: the hub measures every slide with it.')}
            {face('medium', 'Defaults to regular.')}
            {face('semibold', 'Defaults to medium.')}
            <div className="sb-row">
              <label htmlFor="sb-fallback">Fallbacks</label>
              <input className="field" id="sb-fallback" placeholder="Helvetica Neue, Arial" value={strs('font.fallback', ',')} disabled={!edit} onChange={list('font.fallback', ',')} />
            </div>
            <div className="sb-row">
              <label htmlFor="sb-licence">Licence</label>
              <select className="field" id="sb-licence" value={str('font.licence') || 'unknown'} disabled={!edit} onChange={text('font.licence')}>
                <option value="unknown">Unknown: treated as web only</option>
                <option value="web-only">Web only: the browser draws it; a PDF uses the house face</option>
                <option value="web-and-embed">Web and embed: a PDF carries the face too</option>
              </select>
            </div>
            <p className="f-hint">The hub cannot check a face's licence. Say only what the licence you hold allows.</p>
          </fieldset>
          <fieldset>
            <legend>Logo</legend>
            <div className="sb-file">
              <span className="caps">File</span>
              <code>{str('logo.file') || 'none'}</code>
              <label className="btn sm">
                Upload svg or png
                <input type="file" accept=".svg,.png,image/svg+xml,image/png" hidden disabled={!edit} onChange={upload('logo.file', 'assets')} />
              </label>
              <span className="f-hint">Shapes only: words inside a logo picture are not drawn in every export.</span>
            </div>
            {LOGOS.map(([path, name, hint]) => (
              <div className="sb-file" key={path}>
                <span className="caps">{name}</span>
                <code>{str(path) || 'none'}</code>
                <label className="btn sm">
                  Upload svg or png
                  <input type="file" accept=".svg,.png,image/svg+xml,image/png" hidden disabled={!edit || !str('logo.file')} onChange={upload(path, 'assets')} />
                </label>
                <span className="f-hint">{hint}</span>
              </div>
            ))}
            <div className="sb-row">
              <label htmlFor="sb-place">Place</label>
              <select className="field" id="sb-place" value={str('logo.place') || 'top-right'} disabled={!edit} onChange={text('logo.place')}>
                <option value="top-right">Top right</option>
                <option value="top-left">Top left</option>
                <option value="bottom-right">Bottom right</option>
                <option value="bottom-left">Bottom left</option>
              </select>
            </div>
            <div className="sb-row">
              <label htmlFor="sb-height">Height</label>
              <input className="field" id="sb-height" type="number" min={24} max={64} step={2} value={str('logo.height')} disabled={!edit} onChange={(e) => setAt('logo.height', e.target.value ? Number(e.target.value) : undefined)} />
            </div>
            <label className="sb-check">
              <input type="checkbox" checked={bool('logo.cover')} disabled={!edit} onChange={(e) => setAt('logo.cover', e.target.checked)} /> The cover carries it too
            </label>
          </fieldset>
          <fieldset>
            <legend>Frame</legend>
            <div className="sb-row">
              <label htmlFor="sb-footer">Footer</label>
              <input className="field" id="sb-footer" placeholder="{deck} is the deck's title; empty hides it" value={str('frame.footer')} disabled={!edit} onChange={text('frame.footer', true)} />
            </div>
            <div className="sb-row">
              <label htmlFor="sb-line">Fixed line</label>
              <input className="field" id="sb-line" maxLength={120} placeholder="Such as a confidentiality notice" value={str('frame.line')} disabled={!edit} onChange={text('frame.line')} />
            </div>
            <label className="sb-check">
              <input type="checkbox" checked={bool('frame.number')} disabled={!edit} onChange={(e) => setAt('frame.number', e.target.checked)} /> Number every slide
            </label>
          </fieldset>
          <fieldset>
            <legend>Rules for authors</legend>
            <p className="f-hint">What every deck in this style must do, one a line. An agent reads them before it writes a deck.</p>
            <textarea className="field" rows={4} aria-label="Rules for authors" value={strs('rules', '\n')} disabled={!edit} onChange={list('rules', '\n')} />
          </fieldset>
          {edit ? (
            <fieldset>
              <legend>Publish</legend>
              <p className="f-hint">Publishing makes the saved draft the next edition. Every deck that follows the style draws in it at once.</p>
              {over.length ? <Problems items={['Slides in these decks would not fit this draft. Their authors must cut before it reads well:', ...over]} /> : null}
              <div className="sb-row">
                <label htmlFor="sb-note">Note</label>
                <input className="field" id="sb-note" placeholder="What changed, for the people who use the style" value={note} onChange={(e) => setNote(e.target.value)} />
              </div>
              <button className="btn primary" type="button" disabled={busy} onClick={() => void publish()}>
                Publish edition
              </button>
            </fieldset>
          ) : null}
        </form>
        <section className="sb-preview" aria-label="Preview">
          {preview?.problems.length ? <Problems items={preview.problems} /> : null}
          <h2 className="sec">Every layout</h2>
          <div className="sb-sheet">{preview ? preview.sample ? <Svg svg={preview.sample} alt="Every layout drawn in this style" /> : null : <p className="none-line">Drawing the sample deck.</p>}</div>
          <h2 className="sec">Decks that follow this style</h2>
          <div>
            {preview && !preview.decks.length ? <p className="none-line">No deck follows this style yet. A deck names it with style: {m.address}, or its area makes it the default.</p> : null}
            {(preview?.decks ?? []).map((d) => (
              <div className="sb-deck" key={d.address}>
                <h3>
                  <a href={`/w/${d.address}`}>{d.address}</a>
                  <span className="pill">{d.problems.length ? `${d.problems.length} would not fit` : `${d.slides} slides fit`}</span>
                </h3>
                {d.problems.length ? <Problems items={d.problems} /> : null}
                {d.sheet ? (
                  <div className="sb-sheet">
                    <Svg svg={d.sheet} alt={`The first slides of ${d.address}`} />
                  </div>
                ) : null}
              </div>
            ))}
            {preview?.more ? <p className="f-hint">And {preview.more} more decks, checked when you publish.</p> : null}
          </div>
          <h2 className="sec">Editions</h2>
          <ul className="sb-eds">
            {loaded && !editions.length ? <li>None yet. Decks cannot name the style until it is published.</li> : null}
            {editions.map((e) => (
              <li key={e.edition}>
                Edition {e.edition}, {e.publishedAt.slice(0, 10)}: {e.note || 'no note'}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
