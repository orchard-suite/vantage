// upstream: t3code apps/web/src/components/Sidebar.snooze.ts@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * The snooze menu's rows, read when the menu opens, and the dialog for a
 * time of the person's own: a day and a time, or a while from now. A choice
 * whose time passed while the menu stood open says so and snoozes nothing.
 */
import { useState } from 'react';
import { Button } from '../ui/button.tsx';
import { Dialog, DialogClose, DialogDescription, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from '../ui/dialog.tsx';
import { Input } from '../ui/input.tsx';
import { MenuItem, MenuItemDetail, MenuSeparator } from '../ui/menu.tsx';
import { toastManager } from '../ui/toast.tsx';
import { localSnoozeDate, localSnoozeTime, pickSnoozePreset as pickShared, resolveCustomSnooze, resolveSnoozePresets as resolveShared, type CustomSnoozeInput, type SnoozePreset } from './snooze.ts';

export { snoozeWakeLabel, type SnoozePreset } from './snooze.ts';

let timeFormat: Intl.DateTimeFormat | undefined;
const formatTime = (date: Date): string => (timeFormat ??= new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })).format(date);

/** The snooze menu, read when the menu opens. */
export function resolveSnoozePresets(now: Date): ReadonlyArray<SnoozePreset> {
  return resolveShared(now, { formatTime });
}

/** A shown menu choice as picked; one whose time passed says so. */
export function pickSnoozePreset(shown: ReadonlyArray<SnoozePreset>, id: string): SnoozePreset | undefined {
  const picked = pickShared({ shown, id, now: new Date(), formatTime });
  if (!picked) toastManager.add({ type: 'warning', title: 'Could not snooze the conversation', description: 'That snooze time has passed. Choose another time.' });
  return picked;
}

/** The rows of a snooze menu: each preset with when it wakes, then a time of the person's own. */
export function SnoozeMenuItems({ presets, onPick, onCustom }: { readonly presets: ReadonlyArray<SnoozePreset>; readonly onPick: (snoozedUntil: string) => void; readonly onCustom: () => void }) {
  return (
    <>
      {presets.map((preset) => (
        <MenuItem
          key={preset.id}
          onClick={() => {
            const picked = pickSnoozePreset(presets, preset.id);
            if (picked) onPick(picked.snoozedUntil);
          }}
        >
          <span className="flex-1">{preset.label}</span>
          {preset.whenLabel ? <MenuItemDetail>{preset.whenLabel}</MenuItemDetail> : null}
        </MenuItem>
      ))}
      <MenuSeparator />
      <MenuItem onClick={onCustom}>Custom…</MenuItem>
    </>
  );
}

const UNITS = ['minutes', 'hours', 'days'] as const;

/** A time of the person's own: a day and a time, or a while from now. */
export function CustomSnoozeDialog({ open, onOpenChange, count, onSnooze }: { readonly open: boolean; readonly onOpenChange: (open: boolean) => void; readonly count: number; readonly onSnooze: (snoozedUntil: string) => void }) {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const [input, setInput] = useState<CustomSnoozeInput>({ mode: 'date', date: localSnoozeDate(tomorrow), time: '09:00' });
  const wake = resolveCustomSnooze(input, new Date());
  const submit = () => {
    if (!wake) return;
    onOpenChange(false);
    onSnooze(wake);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{count > 1 ? `Snooze ${count} conversations` : 'Snooze the conversation'}</DialogTitle>
          <DialogDescription>It leaves the list until then, or until it needs you.</DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <form
            className="grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <div className="flex gap-2" role="radiogroup" aria-label="How to say when">
              <Button type="button" size="sm" variant={input.mode === 'date' ? 'secondary' : 'ghost'} aria-checked={input.mode === 'date'} role="radio" onClick={() => setInput({ mode: 'date', date: localSnoozeDate(tomorrow), time: localSnoozeTime(new Date(2000, 0, 1, 9)) })}>
                A day and time
              </Button>
              <Button type="button" size="sm" variant={input.mode === 'duration' ? 'secondary' : 'ghost'} aria-checked={input.mode === 'duration'} role="radio" onClick={() => setInput({ mode: 'duration', amount: '2', unit: 'hours' })}>
                A while from now
              </Button>
            </div>
            {input.mode === 'date' ? (
              <div className="flex gap-2">
                <Input type="date" aria-label="Day" value={input.date} onChange={(e) => setInput({ ...input, date: e.currentTarget.value })} />
                <Input type="time" aria-label="Time" value={input.time} onChange={(e) => setInput({ ...input, time: e.currentTarget.value })} />
              </div>
            ) : (
              <div className="flex gap-2">
                <Input type="number" min={1} aria-label="How many" value={input.amount} onChange={(e) => setInput({ ...input, amount: e.currentTarget.value })} />
                <select aria-label="Of what" className="rounded-s border border-line bg-bg px-2 text-ink text-s" value={input.unit} onChange={(e) => setInput({ ...input, unit: UNITS.find((u) => u === e.currentTarget.value) ?? 'hours' })}>
                  {UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <p className="text-muted text-xs" aria-live="polite">
              {wake ? `Wakes ${new Date(wake).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : 'Choose a time ahead.'}
            </p>
            <DialogFooter>
              <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
              <Button type="submit" disabled={!wake}>
                Snooze
              </Button>
            </DialogFooter>
          </form>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
