// upstream: t3code model.picker@685b2416d7a9347d9f7cce69a6bd09390fc3a863
/**
 * The model picker in the message box: Claude's mark, the model's name, and
 * its level as a word, on a button that opens a list to search and pick from, with the
 * levels in a column beside it. Sprout has one provider, so T3 Code's
 * provider tabs, favorites, and sections are not here; its search, its
 * keys, and its docked level column are.
 */
import { useRef, useState, type KeyboardEvent } from 'react';
import { takeOpenTarget } from '../composer/event-scope.ts';
import type { Effort, SproutModel, SproutModels } from '../../../../hub/src/sprout/contract.ts';
import { Button } from '../ui/button.tsx';
import { cn } from '../ui/cn.ts';
import { Combobox, ComboboxEmpty, ComboboxItem, ComboboxList, ComboboxSearchInput } from '../ui/combobox.tsx';
import { CheckIcon } from '../ui/icons.tsx';
import { Popover, PopoverPopup, PopoverTrigger } from '../ui/popover.tsx';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';
import { EFFORT_DESCRIPTIONS, EFFORT_LABELS, effortOn } from './effort.ts';
import { rankModelPickerSearch } from './model-search.ts';
import { modelOf } from './use-models.ts';
import { ClaudeMark } from '../ui/claude-mark.tsx';
import { SetChip } from '../composer/set-chip.tsx';

export interface ModelPickerProps {
  /** What the hub offers; undefined while it is read. */
  readonly models: SproutModels | undefined;
  /** The model the conversation picked; empty for the hub's default. */
  readonly model: string;
  readonly effort: Effort | undefined;
  readonly disabled?: boolean;
  /** The conversation began on its model and level, and keeps them: they show, and nothing opens. */
  readonly locked?: boolean;
  readonly onModel: (model: string) => void;
  readonly onEffort: (effort: Effort | null) => void;
  /** Opened from outside, as /model does. */
  readonly open?: boolean;
  readonly onOpenChange?: (open: boolean) => void;
}

const searchable = (m: SproutModel) => ({ driverKind: 'claude', providerDisplayName: 'Claude', name: m.name, slug: m.value });

/** Up and Down move between levels, and a typed letter finds one by its name. */
function moveBetweenRows(event: KeyboardEvent<HTMLElement>, toSearch: () => void): void {
  if (event.key === 'ArrowLeft' && !event.altKey && !event.ctrlKey && !event.metaKey) {
    event.preventDefault();
    event.stopPropagation();
    toSearch();
    return;
  }
  const arrow = event.key === 'ArrowDown' || event.key === 'ArrowUp';
  if (!arrow && (event.key.length !== 1 || event.key.trim() === '' || event.ctrlKey || event.altKey || event.metaKey || event.nativeEvent.isComposing)) return;
  const rows = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-effort-row]:not(:disabled)'));
  const index = rows.findIndex((row) => row === document.activeElement);
  const next = arrow ? rows[Math.min(rows.length - 1, Math.max(0, index + (event.key === 'ArrowDown' ? 1 : -1)))] : [...rows.slice(index + 1), ...rows.slice(0, index + 1)].find((row) => row.dataset['effortLevel']?.toLowerCase().startsWith(event.key.toLowerCase()));
  if (!next) return;
  event.preventDefault();
  event.stopPropagation();
  next.focus();
  next.scrollIntoView({ block: 'nearest' });
}

function EffortRow({ label, description, selected, tabStop, onPick }: { readonly label: string; readonly description?: string; readonly selected: boolean; readonly tabStop: boolean; readonly onPick: () => void }) {
  const row = (
    <button type="button" role="radio" aria-checked={selected} data-effort-row data-effort-level={label} tabIndex={tabStop ? 0 : -1} onClick={onPick} className="flex h-8 w-full shrink-0 cursor-pointer items-center gap-2 rounded-s px-2 text-left text-s text-ink outline-none hover:bg-hover focus-visible:bg-hover">
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {selected ? <CheckIcon aria-hidden="true" className="size-3.5" /> : null}
    </button>
  );
  return description ? <SharedTooltipTrigger render={row} label={description} side="right" /> : row;
}

export function ModelPicker({ models, model, effort, disabled, locked = false, onModel, onEffort, open: openProp, onOpenChange }: ModelPickerProps) {
  const [openOwn, setOpenOwn] = useState(false);
  const open = openProp ?? openOwn;
  const setOpen = (next: boolean): void => {
    onOpenChange?.(next);
    if (openProp === undefined) setOpenOwn(next);
  };
  const [query, setQuery] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const column = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const highlighted = useRef<string | null>(null);

  const current = modelOf(models, model);
  const efforts = current?.efforts ?? [];
  const level = effortOn(efforts, effort);
  const name = current?.name ?? (model || 'Default model');
  const list = models?.models ?? [];
  const keys = list.map((m) => m.value);
  const shown = query.trim() ? rankModelPickerSearch(list, query, searchable).map((m) => m.value) : keys;
  const nameOf = (value: string): string => list.find((m) => m.value === value)?.name ?? value;

  const focusLevels = (): void => {
    const rows = column.current;
    const row = rows?.querySelector<HTMLElement>('[data-effort-row][aria-checked="true"]') ?? rows?.querySelector<HTMLElement>('[data-effort-row]');
    row?.focus({ preventScroll: true });
  };
  const pick = (value: string): void => {
    if (disabled) return;
    if (value !== current?.value) onModel(value);
    // The column draws the new model's levels on commit; focus moves to them, as T3 Code's docked picker does.
    window.requestAnimationFrame(focusLevels);
  };
  const pickLevel = (next: Effort | null): void => {
    if (disabled) return;
    onEffort(next);
    setOpen(false);
  };

  const label = level ? `${name}, ${EFFORT_LABELS[level]} thinking` : name;
  if (locked) return <SetChip what="Model" mark={current ? <ClaudeMark className="size-3.5 shrink-0" /> : undefined} label={name} detail={level ? `${EFFORT_LABELS[level]} thinking` : undefined} locked />;
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery('');
      }}
      onOpenChangeComplete={(next) => {
        // The effort chord opens the picker on its levels.
        if (next && takeOpenTarget(trigger.current) === 'effort') focusLevels();
      }}
    >
      <PopoverTrigger render={<Button ref={trigger} size="xs" variant="ghost-muted" disabled={disabled} aria-label={`Model: ${label}`} data-chat-provider-model-picker data-composer-shortcut="modelPicker.toggle composer.effort" />}>
        {current ? <ClaudeMark className="size-3.5 shrink-0" /> : null}
        <span className="min-w-0 max-w-56 truncate" data-chat-provider-model-picker-label="true">{name}</span>
        {level ? <span className="shrink-0 text-muted">{EFFORT_LABELS[level]}</span> : null}
      </PopoverTrigger>
      <PopoverPopup padding="none" side="top" align="end" initialFocus={search} touchBackdrop>
        <div className="flex h-72 min-h-0 max-sm:h-auto max-sm:flex-col" data-model-picker-content>
          <Combobox<string>
            inline
            open
            autoHighlight
            items={keys}
            filteredItems={shown}
            filter={null}
            value={current?.value ?? null}
            onItemHighlighted={(key) => (highlighted.current = typeof key === 'string' ? key : null)}
            onValueChange={(key) => typeof key === 'string' && pick(key)}
          >
            <div className="flex min-h-0 w-64 flex-col max-sm:w-full">
              <ComboboxSearchInput
                ref={search}
                placeholder="Search models"
                aria-label="Search models"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) return;
                  if (event.key === 'Escape') {
                    event.preventDefault();
                    event.stopPropagation();
                    setOpen(false);
                    return;
                  }
                  // Right at the end of the words goes to the levels, picking the highlighted model first.
                  if (event.key === 'ArrowRight' && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.currentTarget.selectionStart === query.length) {
                    event.preventDefault();
                    event.stopPropagation();
                    if (highlighted.current && highlighted.current !== current?.value) pick(highlighted.current);
                    else focusLevels();
                  }
                }}
              />
              <ComboboxEmpty className="empty:h-0">{models ? 'No model matches.' : 'Reading the models.'}</ComboboxEmpty>
              <ComboboxList className="min-h-0 flex-1 overflow-y-auto">
                {(value: string) => (
                  <ComboboxItem key={value} value={value} className="group w-full cursor-pointer">
                    <ClaudeMark className="size-4 shrink-0" />
                    <span className="min-w-0 flex-1 truncate">{nameOf(value)}</span>
                    {value === current?.value ? <CheckIcon aria-hidden="true" className="size-3.5 shrink-0" /> : null}
                  </ComboboxItem>
                )}
              </ComboboxList>
            </div>
          </Combobox>
          <div ref={column} data-model-picker-effort className="flex min-h-0 w-48 flex-col border-line2 border-s bg-sunken p-1 max-sm:h-56 max-sm:w-full max-sm:border-s-0 max-sm:border-t" onKeyDown={(event) => moveBetweenRows(event, () => search.current?.focus())}>
            <div className="flex items-baseline gap-2 px-2 pt-1.5 pb-1 text-xs">
              <span className="font-medium text-muted">Thinking</span>
              {current ? <span className="ms-auto min-w-0 truncate text-faint">{current.name}</span> : null}
            </div>
            {efforts.length === 0 ? (
              <div className="px-2 pb-1.5 text-faint text-xs">{current ? `${current.name} takes no level.` : 'Pick a model to see its levels.'}</div>
            ) : (
              <div role="radiogroup" aria-label="Thinking" className={cn('flex flex-col gap-0.5 overflow-y-auto')}>
                <EffortRow label="Default" description="The level the model picks for itself." selected={level === undefined} tabStop={level === undefined} onPick={() => pickLevel(null)} />
                {efforts.map((e) => (
                  <EffortRow key={e} label={EFFORT_LABELS[e]} description={EFFORT_DESCRIPTIONS[e]} selected={level === e} tabStop={level === e} onPick={() => pickLevel(e)} />
                ))}
              </div>
            )}
          </div>
        </div>
      </PopoverPopup>
    </Popover>
  );
}
