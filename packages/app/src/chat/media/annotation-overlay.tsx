// upstream: t3code timeline.images@81067ae2c3be73c6986eb40c315527df1d700d67
/**
 * Draws over a draft's picture in place: the surface covers the picture
 * exactly and the toolbar floats above it, so nothing around the picture
 * moves while the person draws. Strokes paint straight into the SVG on
 * pointer input, so drawing never draws React again.
 */
import { use, useEffect, useEffectEvent, useRef, useState, type PointerEvent } from 'react';
import { MARK_INK, MARK_SIZE } from '../../../../render/src/tokens.ts';
import { isMac } from '../composer/dispatch.ts';
import { Button } from '../ui/button.tsx';
import { cn } from '../ui/cn.ts';
import { ArrowIcon, EraserIcon, PencilIcon, TypeIcon, UndoIcon } from '../ui/icons.tsx';
import { Input } from '../ui/input.tsx';
import { addStrokePoint, openStrokePath, startStroke, strokeBounds, type StrokeGeometry } from './annotation-stroke.ts';
import {
  arrowPath,
  flattenAnnotatedImage,
  LABEL_FONT_FAMILY,
  LABEL_FONT_WEIGHT,
  labelColors,
  labelOutlineWidth,
  positionLabel,
  resolveColor,
  STROKE_COLORS,
  type EditedImage,
  type ImageAnnotationStatus,
  type ImageAnnotationTarget,
  type LabelDraft,
  type Mark,
  type TextLabel,
} from './annotation.ts';
import { ZoomableImageNaturalSize } from './zoomable-image.tsx';

const TOOL_SHORTCUTS = { d: 'draw', e: 'erase', a: 'arrow', t: 'text' } as const;
type AnnotationTool = (typeof TOOL_SHORTCUTS)[keyof typeof TOOL_SHORTCUTS];
const SVG_NS = 'http://www.w3.org/2000/svg';

const COLOR_LABELS: Record<string, string> = {
  [MARK_INK.accent]: 'Theme color',
  [MARK_INK.red]: 'Red',
  [MARK_INK.orange]: 'Orange',
  [MARK_INK.green]: 'Green',
  [MARK_INK.white]: 'White',
  [MARK_INK.black]: 'Black',
};

const TOOLS: readonly { readonly tool: AnnotationTool; readonly label: string; readonly name: string; readonly Glyph: typeof PencilIcon; readonly narrow: string }[] = [
  { tool: 'draw', label: 'Draw freehand (D)', name: 'Draw', Glyph: PencilIcon, narrow: 'max-sm:sr-only' },
  { tool: 'arrow', label: 'Draw an arrow (A)', name: 'Arrow', Glyph: ArrowIcon, narrow: 'max-lg:sr-only' },
  { tool: 'text', label: 'Add a text label (T)', name: 'Text', Glyph: TypeIcon, narrow: 'max-lg:sr-only' },
  { tool: 'erase', label: 'Erase a stroke (E)', name: 'Erase', Glyph: EraserIcon, narrow: 'max-sm:sr-only' },
];

interface ActiveStroke {
  readonly kind: 'draw' | 'arrow';
  readonly pointerId: number;
  readonly color: string;
  readonly width: number;
  readonly geometry: StrokeGeometry;
  readonly closedPaths: string[];
  readonly group: SVGGElement;
  path: SVGPathElement;
}

function ImageTextLabel({ label }: { readonly label: TextLabel }) {
  return (
    <text x={label.x} y={label.y} fill={label.color} stroke={label.outline} strokeWidth={labelOutlineWidth(label.size)} fontFamily={LABEL_FONT_FAMILY} fontWeight={LABEL_FONT_WEIGHT} fontSize={label.size} direction="ltr" className="whitespace-pre [paint-order:stroke]">
      {label.text}
    </text>
  );
}

export function ImageAnnotationOverlay({ target, onStatusChange, onSaved, onExit }: { readonly target: ImageAnnotationTarget; readonly onStatusChange: (status: ImageAnnotationStatus) => void; readonly onSaved: (edited: EditedImage) => void; readonly onExit: () => void }) {
  const naturalSize = use(ZoomableImageNaturalSize);
  const [tool, setTool] = useState<AnnotationTool>('draw');
  const [color, setColor] = useState<string>(MARK_INK.accent);
  const [marks, setMarks] = useState<readonly Mark[]>([]);
  const [history, setHistory] = useState<readonly (readonly Mark[])[]>([]);
  const [labelDraft, setLabelDraft] = useState<LabelDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const liveLayerRef = useRef<SVGGElement>(null);
  const activeStrokeRef = useRef<ActiveStroke | null>(null);
  const nextMarkIdRef = useRef(0);
  const labelInputRef = useRef<HTMLInputElement | null>(null);
  const doneButtonRef = useRef<HTMLButtonElement>(null);

  const attachLabelInput = (input: HTMLInputElement | null) => {
    labelInputRef.current = input;
    input?.focus({ preventScroll: true });
  };

  const showMarks = (next: readonly Mark[]) => {
    setMarks(next);
    onStatusChange({ dirty: next.length > 0 || activeStrokeRef.current !== null, saving });
  };

  const commit = (next: readonly Mark[]) => {
    setHistory((current) => [...current, marks]);
    showMarks(next);
  };

  const finishLabel = (): readonly Mark[] => {
    if (!labelDraft) return marks;
    setLabelDraft(null);
    if (!labelDraft.mark) return marks;
    nextMarkIdRef.current += 1;
    const next = [...marks, labelDraft.mark];
    commit(next);
    return next;
  };

  const cancelLabel = () => {
    setLabelDraft(null);
    onStatusChange({ dirty: marks.length > 0, saving });
  };

  const selectTool = (next: AnnotationTool) => {
    finishLabel();
    setTool(next);
  };

  const undo = () => {
    if (labelDraft) {
      cancelLabel();
      return;
    }
    const previous = history.at(-1);
    if (!previous || saving) return;
    setHistory(history.slice(0, -1));
    showMarks(previous);
  };

  const done = async () => {
    if (saving || activeStrokeRef.current) return;
    const next = finishLabel();
    if (next.length === 0) {
      onExit();
      return;
    }
    setSaving(true);
    setFailed(false);
    onStatusChange({ dirty: true, saving: true });
    const file = await flattenAnnotatedImage(target, next, naturalSize).catch(() => null);
    const edited = file ? await target.save(file).catch(() => null) : null;
    if (edited) {
      onSaved(edited);
      return;
    }
    setSaving(false);
    setFailed(true);
    onStatusChange({ dirty: true, saving: false });
  };

  const handleKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape' && labelDraft) {
      event.preventDefault();
      event.stopPropagation();
      cancelLabel();
      doneButtonRef.current?.focus({ preventScroll: true });
      return;
    }
    if (event.target instanceof HTMLInputElement) return;
    const mac = isMac();
    const mod = mac ? event.metaKey : event.ctrlKey;
    const otherMod = mac ? event.ctrlKey : event.metaKey;
    const key = event.key.toLowerCase();
    if (mod && !otherMod && !event.altKey && !event.shiftKey && key === 'z') {
      event.preventDefault();
      undo();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    // Enter on a focused button presses that button instead.
    if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement)) {
      event.preventDefault();
      void done();
      return;
    }
    if (Object.hasOwn(TOOL_SHORTCUTS, key)) selectTool(TOOL_SHORTCUTS[key as keyof typeof TOOL_SHORTCUTS]);
  });
  // Drawing keys work anywhere in the preview, and Done takes focus so Enter saves.
  useEffect(() => {
    doneButtonRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => handleKey(event);
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') handleKey(event);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keydown', onEscape, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('keydown', onEscape, true);
    };
  }, []);

  const toViewPoint = (event: PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const scale = naturalSize.width / rect.width;
    return { x: Math.round((event.clientX - rect.left) * scale * 10) / 10, y: Math.round((event.clientY - rect.top) * scale * 10) / 10, scale };
  };

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0 || saving || activeStrokeRef.current) return;
    doneButtonRef.current?.focus({ preventScroll: true });
    event.preventDefault();
    const { x, y, scale } = toViewPoint(event);
    if (tool === 'erase') {
      const arrowId = event.target instanceof SVGPathElement ? event.target.dataset['arrow'] : undefined;
      const index = marks.findLastIndex((mark) => {
        if (mark.kind === 'arrow') return arrowId === String(mark.id);
        if (arrowId !== undefined) return false;
        const { bounds } = mark;
        return x >= bounds.x && x <= bounds.x + bounds.width && y >= bounds.y && y <= bounds.y + bounds.height;
      });
      if (index >= 0) commit(marks.filter((_, candidate) => candidate !== index));
      return;
    }
    if (tool === 'text') {
      finishLabel();
      setLabelDraft({ anchor: { x, y }, ...labelColors(color), size: MARK_SIZE.label * scale, input: '', mark: null });
      labelInputRef.current?.focus({ preventScroll: true });
      return;
    }
    const layer = liveLayerRef.current;
    if (!layer) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const strokeColor = resolveColor(color);
    const width = MARK_SIZE.stroke * scale;
    const group = document.createElementNS(SVG_NS, 'g');
    group.setAttribute('stroke', strokeColor);
    group.setAttribute('stroke-width', String(width));
    const path = group.appendChild(document.createElementNS(SVG_NS, 'path'));
    layer.appendChild(group);
    activeStrokeRef.current = { kind: tool, pointerId: event.pointerId, color: strokeColor, width, geometry: startStroke({ x, y }), closedPaths: [], group, path };
    onStatusChange({ dirty: true, saving });
  };

  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const active = activeStrokeRef.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const { x, y } = toViewPoint(event);
    const [first] = active.geometry.points;
    if (active.kind === 'arrow' && first) {
      active.path.setAttribute('d', arrowPath(first, { x, y }, active.width, naturalSize) ?? '');
      return;
    }
    const closedPath = addStrokePoint(active.geometry, { x, y });
    if (closedPath) {
      active.path.setAttribute('d', closedPath);
      active.closedPaths.push(closedPath);
      active.path = active.group.appendChild(document.createElementNS(SVG_NS, 'path'));
    }
    active.path.setAttribute('d', openStrokePath(active.geometry));
  };

  const finishStroke = (event: PointerEvent<SVGSVGElement>) => {
    const active = activeStrokeRef.current;
    if (!active || active.pointerId !== event.pointerId) return;
    activeStrokeRef.current = null;
    active.group.remove();
    const [first] = active.geometry.points;
    const path = active.kind === 'arrow' ? event.type === 'pointerup' && first && arrowPath(first, toViewPoint(event), active.width, naturalSize) : active.geometry.points.length >= 2 && [...active.closedPaths, openStrokePath(active.geometry)].join(' ');
    if (!path) {
      onStatusChange({ dirty: marks.length > 0, saving });
      return;
    }
    nextMarkIdRef.current += 1;
    const shape = active.kind === 'arrow' ? { kind: 'arrow' as const } : { kind: 'draw' as const, bounds: strokeBounds(active.geometry, active.width) };
    commit([...marks, { ...shape, id: nextMarkIdRef.current, color: active.color, width: active.width, path }]);
  };

  return (
    <>
      <svg
        viewBox={`0 0 ${naturalSize.width} ${naturalSize.height}`}
        preserveAspectRatio="none"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-label={`Draw on ${target.name}`}
        role="img"
        className={cn('absolute inset-0 size-full touch-none rounded-l', tool === 'draw' || tool === 'arrow' ? 'cursor-crosshair' : tool === 'text' ? 'cursor-text' : 'cursor-pointer')}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
        onLostPointerCapture={(event) => {
          if (event.target === event.currentTarget) finishStroke(event);
        }}
      >
        {marks.map((mark) => (mark.kind === 'text' ? <ImageTextLabel key={mark.id} label={mark} /> : <path key={mark.id} data-arrow={mark.kind === 'arrow' ? mark.id : undefined} d={mark.path} stroke={mark.color} strokeWidth={mark.width} />))}
        {labelDraft?.mark ? <ImageTextLabel label={labelDraft.mark} /> : null}
        <g ref={liveLayerRef} />
      </svg>
      {labelDraft ? (
        <div
          className="absolute z-10 w-48 rounded-m bg-raise"
          style={{
            left: `clamp(0px, ${(labelDraft.anchor.x / naturalSize.width) * 100}%, calc(100% - 12rem))`,
            top: labelDraft.anchor.y > naturalSize.height / 2 ? `max(0px, calc(${(labelDraft.anchor.y / naturalSize.height) * 100}% - 2.25rem))` : `calc(${(labelDraft.anchor.y / naturalSize.height) * 100}% + 1.75rem)`,
          }}
        >
          <Input
            ref={attachLabelInput}
            size="compact"
            aria-label="Text label"
            placeholder="Text label"
            value={labelDraft.input}
            onChange={(event) => {
              const input = event.target.value;
              const mark = positionLabel(labelDraft, input, naturalSize, nextMarkIdRef.current + 1);
              setLabelDraft({ ...labelDraft, input, mark });
              if (Boolean(mark) !== Boolean(labelDraft.mark)) onStatusChange({ dirty: mark !== null || marks.length > 0, saving });
            }}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.nativeEvent.isComposing || event.keyCode === 229 || event.key !== 'Enter') return;
              event.preventDefault();
              finishLabel();
              doneButtonRef.current?.focus({ preventScroll: true });
            }}
          />
        </div>
      ) : null}
      {/* Floats above the picture and takes no room, so drawing moves nothing. */}
      <div className="absolute bottom-full left-1/2 z-10 mb-2 flex w-max max-w-[calc(100vw-7rem)] -translate-x-1/2 flex-col items-center gap-1 rounded-l border border-line bg-raise p-1 text-ink shadow-2">
        <div className="flex flex-wrap items-center justify-center gap-1">
          <div role="group" aria-label="Drawing tool" className="flex items-center gap-0.5">
            {TOOLS.map(({ tool: each, label, name, Glyph, narrow }) => (
              <Button key={each} variant="ghost" size="sm" aria-label={label} aria-pressed={tool === each} className={cn(tool === each && 'bg-press')} onClick={() => selectTool(each)}>
                <Glyph />
                <span className={narrow}>{name}</span>
              </Button>
            ))}
          </div>
          <div role="radiogroup" aria-label="Stroke color" className="flex items-center px-1">
            {STROKE_COLORS.map((swatch) => (
              <button
                key={swatch}
                type="button"
                role="radio"
                aria-checked={color === swatch}
                aria-label={COLOR_LABELS[swatch]}
                onClick={() => {
                  setColor(swatch);
                  if (tool === 'erase') setTool('draw');
                  setLabelDraft((current) => {
                    if (!current) return null;
                    const colors = labelColors(swatch);
                    return { ...current, ...colors, mark: current.mark ? { ...current.mark, ...colors } : null };
                  });
                }}
                className={cn('flex size-7 items-center justify-center rounded-m outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset', color === swatch && 'bg-press')}
              >
                <span className="size-4 rounded-full ring-1 ring-line2 ring-inset" style={{ background: swatch }} />
              </button>
            ))}
          </div>
          <Button variant="ghost" size="sm" onClick={undo} disabled={(!labelDraft && history.length === 0) || saving} aria-label="Undo">
            <UndoIcon />
            <span className="max-sm:sr-only">Undo</span>
          </Button>
          <Button ref={doneButtonRef} size="sm" onClick={() => void done()} disabled={saving}>
            Done
          </Button>
        </div>
        {failed ? (
          <p role="alert" className="m-0 px-2 pb-1 text-bad-ink text-xs">
            The drawing could not be saved. Try again or cancel.
          </p>
        ) : null}
      </div>
    </>
  );
}
