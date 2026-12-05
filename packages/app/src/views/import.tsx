/**
 * Import a drawing: drop or choose a draw.io, Visio (or Lucidchart's VSDX
 * export), Ilograph, Mermaid, or PlantUML file, read the import report,
 * then import. The bytes go to the drawings API twice: once to preview,
 * once to save, so nothing is kept until the reader says.
 */
import { useRef, useState, type DragEvent } from 'react';
import type { DrawingReport } from '../../../hub/src/api/share.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { sendBytes } from '../lib/api.ts';
import { navigate } from '../lib/router.ts';

const FORMATS = [
  ['.drawio', 'draw.io', 'Pages, containers, styles', 'amber'],
  ['.vsdx', 'Visio', 'Also Lucidchart exports', 'blue'],
  ['.yaml', 'Ilograph', 'Resources and perspectives', 'pink'],
  ['.mmd', 'Mermaid', 'Also blocks in Markdown', 'emerald'],
  ['.puml', 'PlantUML', 'Components and sequences', 'teal'],
] as const;

const FORMAT_NAMES: Readonly<Record<string, string>> = { vsdx: 'Visio or Lucidchart', drawio: 'draw.io', ilograph: 'Ilograph', mermaid: 'Mermaid', plantuml: 'PlantUML', markdown: 'Markdown' };

const TYPES = ['service', 'api', 'web', 'mobile', 'database', 'cache', 'storage', 'search', 'queue', 'topic', 'function', 'worker', 'job', 'gateway', 'loadbalancer', 'cdn', 'dns', 'firewall', 'tunnel', 'identity', 'secret', 'monitoring', 'pipeline', 'repo', 'registry', 'model', 'vm', 'external', 'users', 'actor', 'cloud', 'network', 'subnet', 'cluster', 'resourcegroup', 'subscription', 'file'];

const LAYOUTS = [
  ['keep', 'Keep where things are', 'Boxes stay pinned to the original drawing. Good for a first look.'],
  ['auto', 'Let Vantage lay it out', 'Flow by meaning, labels get their own room, arrows route around boxes.'],
] as const;

type Layout = (typeof LAYOUTS)[number][0];
const SHOWN_TYPES = 40;
const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** The notes a report carries, worst first. */
export function reportNotes(r: DrawingReport): readonly (readonly ['bad' | 'warn', string])[] {
  const notes: (readonly ['bad' | 'warn', string])[] = [...r.errors.map((m) => ['bad', m] as const), ...r.warnings.slice(0, 6).map((m) => ['warn', m] as const)];
  const dropped = r.counts.dropped;
  if (dropped) notes.push(['warn', dropped === 1 ? '1 shape was left out: it had no text, or nothing to attach to.' : `${dropped} shapes were left out: they had no text, or nothing to attach to.`]);
  const missed = r.pictures.missed.length;
  if (missed) notes.push(['warn', missed === 1 ? '1 icon had no match and is drawn as a plain box.' : `${missed} icons had no match and are drawn as plain boxes.`]);
  return notes;
}

function Report({ r, layout, onLayout, over, onType }: { readonly r: DrawingReport; readonly layout: Layout; readonly onLayout: (l: Layout) => void; readonly over: Readonly<Record<string, string>>; readonly onType: (id: string, type: string) => void }) {
  return (
    <>
      <div className="imp-file">
        <b className="mono">{r.filename}</b>
        <span>{`${FORMAT_NAMES[r.format] ?? r.format}, ${plural(r.pages.length, 'page', 'pages')}`}</span>
      </div>
      <div className="imp-stats">
        {(
          [
            [r.counts.nodes, 'boxes'],
            [r.counts.relations, 'arrows'],
            [r.counts.containers, 'containers'],
            [r.pages.length, r.pages.length === 1 ? 'view' : 'views'],
          ] as const
        ).map(([n, l]) => (
          <div key={l} className="imp-stat">
            <b>{n}</b>
            <span>{l}</span>
          </div>
        ))}
      </div>
      <div className="imp-sec">
        <div className="caps">Pages become views</div>
        <ul className="imp-pages">
          {r.pages.map((p, i) => (
            <li key={i}>
              <span className="mono">{p.name}</span>
              <span className="imp-arrow">to</span>
              <b>{p.view}</b>
            </li>
          ))}
        </ul>
      </div>
      {reportNotes(r).map(([tone, text], i) => (
        <div key={i} className={`banner ${tone}`}>
          <span>{text}</span>
        </div>
      ))}
      {r.format === 'drawio' || r.format === 'vsdx' ? (
        <div className="imp-sec">
          <div className="caps">Layout</div>
          <div className="imp-layout" role="radiogroup" aria-label="Layout">
            {LAYOUTS.map(([id, title, text]) => (
              <label key={id} className="imp-opt">
                <input type="radio" name="imp-layout" value={id} checked={layout === id} onChange={() => onLayout(id)} />
                <span>
                  <b>{title}</b>
                  <span>{text}</span>
                </span>
              </label>
            ))}
          </div>
        </div>
      ) : null}
      {r.typed.length ? (
        <div className="imp-sec">
          <div className="imp-sec-head">
            <span className="caps">Types we guessed</span>
            <span className="f-hint">Change any that look wrong</span>
          </div>
          <ul className="imp-types">
            {r.typed.slice(0, SHOWN_TYPES).map((g) => (
              <li key={g.id}>
                <span className="nm">{g.name}</span>
                <select className="field" aria-label={`Type of ${g.name}`} value={over[g.id] ?? g.type} onChange={(e) => onType(g.id, e.currentTarget.value)}>
                  <option value="">No type</option>
                  {(TYPES.includes(g.type) ? TYPES : [...TYPES, g.type]).map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </li>
            ))}
          </ul>
          {r.typed.length > SHOWN_TYPES ? <p className="f-hint">{`And ${r.typed.length - SHOWN_TYPES} more, each set from its label.`}</p> : null}
        </div>
      ) : null}
    </>
  );
}

type Stage = { readonly at: 'choose' } | { readonly at: 'reading'; readonly file: File } | { readonly at: 'review'; readonly file: File; readonly report: DrawingReport } | { readonly at: 'failed'; readonly file: File };

export function ImportView({ view: m }: { readonly view: ViewOf<'import'> }) {
  const input = useRef<HTMLInputElement>(null);
  const [stage, setStage] = useState<Stage>({ at: 'choose' });
  const [layout, setLayout] = useState<Layout>('keep');
  const [over, setOver] = useState<Readonly<Record<string, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dragging, setDragging] = useState(false);
  const step = stage.at === 'choose' ? 0 : 1;
  const home = `/w/${encodeURIComponent(m.workspace)}`;

  const pick = (file: File | undefined): void => {
    if (!file) return;
    setOver({});
    setLayout('keep');
    setError(null);
    setStage({ at: 'reading', file });
    sendBytes<{ report: DrawingReport }>(`${m.api}?filename=${encodeURIComponent(file.name)}&preview=true`, file).then(
      (j) => setStage({ at: 'review', file, report: j.report }),
      (e: Error) => {
        setStage({ at: 'failed', file });
        setError(e.message);
      },
    );
  };
  const again = (): void => {
    if (input.current) input.current.value = '';
    setStage({ at: 'choose' });
    setError(null);
  };
  const save = (): void => {
    if (stage.at !== 'review') return;
    setSaving(true);
    setError(null);
    const types = Object.keys(over).length ? `&types=${encodeURIComponent(JSON.stringify(over))}` : '';
    sendBytes<{ url: string }>(`${m.api}?filename=${encodeURIComponent(stage.file.name)}&layout=${layout}${types}`, stage.file).then(
      (j) => navigate(j.url),
      (e: Error) => {
        setSaving(false);
        setError(e.message);
      },
    );
  };
  const onType = (id: string, type: string): void => {
    if (stage.at !== 'review') return;
    const guessed = stage.report.typed.find((g) => g.id === id)?.type;
    setOver((o) => {
      const { [id]: _, ...rest } = o;
      return type === guessed ? rest : { ...rest, [id]: type };
    });
  };
  const dragOn = (e: DragEvent): void => {
    e.preventDefault();
    setDragging(true);
  };
  const dragOff = (e: DragEvent): void => {
    e.preventDefault();
    setDragging(false);
  };
  const r = stage.at === 'review' ? stage.report : null;
  const goLabel = saving ? 'Importing' : !r ? 'Import' : r.errors.length ? 'Import anyway' : `Import ${plural(r.pages.length, 'view', 'views')}`;

  return (
    <section className="imp dialog" aria-labelledby="imp-title">
      <header>
        <div className="imp-words">
          <h1 id="imp-title">Import a drawing</h1>
          <p>{`Bring a drawing in from another tool. Its boxes and arrows come with it, and each page becomes a view in ${m.name}.`}</p>
        </div>
      </header>
      <ol className="imp-steps" aria-label="Steps">
        {['Choose a file', 'Review', 'Done'].map((label, j) => (
          <li key={label} data-state={j < step ? 'done' : j === step ? 'now' : 'todo'} {...(j === step ? { 'aria-current': 'step' as const } : {})}>
            <i>{j + 1}</i>
            {label}
          </li>
        ))}
      </ol>
      <div className="imp-body">
        <label className={`imp-drop${dragging ? ' over' : ''}`} hidden={stage.at !== 'choose'} onDragEnter={dragOn} onDragOver={dragOn} onDragLeave={dragOff} onDrop={(e) => { dragOff(e); pick(e.dataTransfer.files[0]); }}>
          <input ref={input} type="file" className="sr-only" accept=".drawio,.xml,.vsdx,.yaml,.yml,.ilograph,.mmd,.mermaid,.puml,.plantuml,.pu,.iuml,.md" onChange={(e) => pick(e.currentTarget.files?.[0])} />
          <span className="shapes" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <b>
            Drop a file here, or <u>choose one</u>
          </b>
          <span className="f-hint">Up to 25 MB. Nothing is saved until you import.</span>
        </label>
        <div className="imp-formats" aria-label="What we can read">
          {FORMATS.map(([ext, label, note, fam]) => (
            <div key={ext} className="imp-fmt">
              <span className={`imp-ext fam-${fam}`}>{ext}</span>
              <span>
                <b>{label}</b>
                <span>{note}</span>
              </span>
            </div>
          ))}
        </div>
        <div className="imp-report" aria-live="polite">
          {stage.at === 'reading' ? <p className="f-hint">{`Reading ${stage.file.name}`}</p> : null}
          {r ? <Report r={r} layout={layout} onLayout={setLayout} over={over} onType={onType} /> : null}
        </div>
        <div role="alert">
          {error ? (
            <div className="banner bad">
              <span>{error}</span>
            </div>
          ) : null}
        </div>
      </div>
      <footer>
        <span className="f-hint">Anything can change later, in the YAML or by steering the layout.</span>
        {stage.at !== 'choose' ? (
          <button className="btn ghost" type="button" onClick={again}>
            Choose another
          </button>
        ) : null}
        <a className="btn" href={home}>
          Cancel
        </a>
        <button className="btn primary" type="button" disabled={!r || saving} onClick={save}>
          {goLabel}
        </button>
      </footer>
    </section>
  );
}
