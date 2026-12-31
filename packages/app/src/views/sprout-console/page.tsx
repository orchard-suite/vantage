/**
 * A page of the Sprout section of Admin (VAN-5021 point 19): its head, then
 * the blocks the hub built it from (web/sprout-console/blocks.ts). Every
 * page is this one drawing, so a new page is a new model and nothing here.
 */
import { useId, useRef, useState, type PointerEvent } from 'react';
import type { Block, Roster } from '../../../../hub/src/web/sprout-console/blocks.ts';
import type { ViewOf } from '../../../../hub/src/web/views.ts';
import { SignInFace, PageHeader } from '../../kit/marks.tsx';
import { navigate } from '../../lib/router.ts';
import { SproutHead, tabHrefs } from '../sprout-tabs.tsx';
import { Leaf } from '../your-sprout.tsx';
import { Pill, useOpening } from './acts.tsx';
import { OrgCardView } from './org-card.tsx';
import { SectionView } from './parts.tsx';
import { HotBoxes } from './room.tsx';
import { useAgain } from './again.ts';

/** Finds a person by name and opens their page. */
function Find({ b }: { readonly b: Extract<Block, { kind: 'find' }> }) {
  const id = useId();
  const [typed, setTyped] = useState(b.value);
  const go = (text: string): void => {
    const t = text.trim().toLowerCase();
    const hits = b.from.filter((w) => w.name.toLowerCase() === t);
    if (hits.length === 1 && hits[0]!.name !== b.value) navigate(`${b.href}${encodeURIComponent(hits[0]!.ref)}`);
  };
  return (
    <form
      className="scn-find"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        go(typed);
      }}
    >
      <input
        className="field"
        list={id}
        aria-label={b.label}
        placeholder={b.label}
        autoComplete="off"
        value={typed}
        onChange={(e) => {
          setTyped(e.target.value);
          go(e.target.value);
        }}
      />
      <datalist id={id}>
        {b.from.map((w) => (
          <option key={w.ref} value={w.name} />
        ))}
      </datalist>
    </form>
  );
}

function BlockView({ b, roster }: { readonly b: Block; readonly roster: Roster }) {
  switch (b.kind) {
    case 'section': return <SectionView s={b} roster={roster} />;
    case 'pair':
      return (
        <div className="scn-pair">
          <SectionView s={b.parts[0]} roster={roster} />
          <SectionView s={b.parts[1]} roster={roster} />
        </div>
      );
    case 'stats':
      return (
        <dl className="scn-stats">
          {b.stats.map((s) => (
            <div key={s.label}>
              <dt>{s.label}</dt>
              <dd>{s.value}</dd>
              <dd className={`says ${s.tone ?? ''}`}>{s.says}</dd>
            </div>
          ))}
        </dl>
      );
    case 'cards':
      return (
        <div className="scn-pair">
          {b.cards.map((c) => (
            <a key={c.title} className="ys-card" href={c.href}>
              <b>
                {c.title}
                {c.pill ? <Pill {...c.pill} /> : null}
              </b>
              <p>{c.says}</p>
              {c.when ? <p className="when">{c.when}</p> : null}
            </a>
          ))}
        </div>
      );
    case 'person':
      return (
        <div className="ys-card">
          <b>
            {b.name}
            {b.pill ? <Pill {...b.pill} /> : null}
          </b>
          <p>{b.says}</p>
        </div>
      );
    case 'find': return <Find key={b.value} b={b} />;
    case 'orgcard': return <OrgCardView key={b.version} b={b} />;
    case 'back':
      return (
        <p className="scn-back">
          <a className="btn sm ghost" href={b.href}>
            {b.label}
          </a>
        </p>
      );
    case 'note':
      return b.by ? (
        <p className={`scn-note by ${b.tone ?? ''}`}>
          <SignInFace label={b.by} />
          <span>{b.text}</span>
        </p>
      ) : (
        <p className={`scn-note ${b.tone ?? ''}`}>{b.text}</p>
      );
  }
}

/** What the mark under the pointer says, over the page. */
function useTip(): { readonly at: React.RefObject<HTMLDivElement | null>; readonly tip: { readonly text: string; readonly x: number; readonly y: number } | null; readonly move: (e: PointerEvent) => void; readonly leave: () => void } {
  const at = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{ readonly text: string; readonly x: number; readonly y: number } | null>(null);
  const move = (e: PointerEvent): void => {
    const text = (e.target as Element).closest?.('[data-tip]')?.getAttribute('data-tip');
    const r = at.current?.getBoundingClientRect();
    if (!text || !r) return setTip(null);
    setTip({ text, x: Math.min(Math.max(e.clientX - r.left, 90), Math.max(90, r.width - 90)), y: e.clientY - r.top });
  };
  return { at, tip, move, leave: () => setTip(null) };
}

export function SproutConsoleView({ view: m }: { readonly view: ViewOf<'sprout-console'> }) {
  const roster = m.roster ?? {};
  const beside = tabHrefs(m.tab);
  const head = useOpening(m.acts.filter((a) => !('href' in a && beside.has(a.href))), roster, true);
  const { at, tip, move, leave } = useTip();
  useAgain(m.again, m.live);
  return (
    <div className="scn" ref={at} onPointerMove={move} onPointerLeave={leave}>
      <SproutHead at={m.tab} title={m.title} about={m.says} {...(m.facts ? { facts: m.facts } : {})} {...(m.leaf ? { lead: <Leaf size={38} /> } : {})} {...(head.acts ? { actions: head.acts } : {})} />
      {head.under ? <div className="scn-sec">{head.under}</div> : null}
      <HotBoxes>
        {m.blocks.map((b, i) => (
          <BlockView key={b.kind === 'section' ? b.id : `${b.kind}:${i}`} b={b} roster={roster} />
        ))}
      </HotBoxes>
      {tip ? (
        <div className="scn-tip" role="presentation" style={{ left: tip.x, top: tip.y }}>
          {tip.text}
        </div>
      ) : null}
    </div>
  );
}
