/**
 * The chief of staff's card in parts, drawn the same on the dock's menu and
 * on Today: its head, the lines of its news, and whether that news gives
 * the person a reason to come back.
 */
import type { ReactNode } from 'react';
import type { ChiefLine, ChiefNews } from '../../../hub/src/sprout/chief-news-shape.ts';
import { CHIEF } from '../chat/list/list-row.tsx';
import { cn } from '../chat/ui/cn.ts';
import { BriefcaseIcon, ChevronRightIcon } from '../chat/ui/icons.tsx';
import { Icon, type IconName } from '../kit/icon.tsx';

/** How many lines of news a card shows. */
const LINES = 3;

const SAYS: Readonly<Record<ChiefLine['what'], { readonly word: string; readonly icon: IconName; readonly mark: string; readonly ink: string }>> = {
  asks: { word: 'Asks you', icon: 'chat', mark: 'bg-warn-bg text-warn-ink', ink: 'text-warn-ink' },
  needs: { word: 'Needs you', icon: 'chat', mark: 'bg-warn-bg text-warn-ink', ink: 'text-warn-ink' },
  stopped: { word: 'Stopped', icon: 'close', mark: 'bg-bad-bg text-bad-ink', ink: 'text-bad-ink' },
  shipped: { word: 'Shipped', icon: 'check', mark: 'bg-ok-bg text-ok-ink', ink: 'text-ok-ink' },
};

/** How many lines wait on the person, and whether news came since they last read the chat. */
export function reasonIn(news: ChiefNews | undefined, seen: string | undefined): { readonly waits: number; readonly fresh: boolean } {
  return {
    waits: news?.lines.filter((l) => l.what === 'asks' || l.what === 'needs').length ?? 0,
    fresh: news?.at !== undefined && (seen === undefined || Date.parse(news.at) > Date.parse(seen)),
  };
}

/** What the card leaves out: "2 more shipped" when it is all of one kind, else "2 more". */
function moreOf(rest: readonly ChiefLine[]): string {
  const only = rest.every((l) => l.what === rest[0]!.what) && (rest[0]!.what === 'shipped' || rest[0]!.what === 'stopped') ? ` ${rest[0]!.what}` : '';
  return `${rest.length} more${only}`;
}

export function NewsLines({ lines }: { readonly lines: readonly ChiefLine[] }) {
  return (
    <span className="mt-2.75 grid gap-1.75 border-t border-[color-mix(in_srgb,var(--leaf)_20%,transparent)] pt-2.5">
      {lines.slice(0, LINES).map((l) => {
        const s = SAYS[l.what];
        return (
          <span key={`${l.what}:${l.key}:${l.text}`} className="flex gap-2 leading-4.5">
            <span className={cn('grid size-4.5 shrink-0 place-items-center rounded-pill', s.mark)}>
              <Icon name={s.icon} size={11} />
            </span>
            <span className="min-w-0 wrap-anywhere text-ink2">
              <b className={cn('font-semibold', s.ink)}>{s.word}</b> {l.text}
            </span>
          </span>
        );
      })}
      {lines.length > LINES ? <span className="ps-6.5 text-muted text-s">{moreOf(lines.slice(LINES))}</span> : null}
    </span>
  );
}

export function ChiefHead({ sub, children }: { readonly sub: string; readonly children: ReactNode }) {
  return (
    <span className="flex items-center gap-2.75">
      <span className="grid size-9.5 shrink-0 place-items-center rounded-ml bg-(--leaf) text-panel">
        <BriefcaseIcon className="size-5" />
      </span>
      <span className="grid min-w-0 flex-1">
        <strong className="font-display font-normal text-2xl leading-6">{CHIEF}</strong>
        <span className="text-muted text-s leading-4">{sub}</span>
      </span>
      {children}
    </span>
  );
}

const OPEN = 'inline-flex items-center gap-0.75 rounded-pill border border-line2 bg-raise py-1 ps-2.75 pe-1.75 font-medium text-s leading-4';

/** The word that opens the chat: a mark on a card that is itself the button, or the button. */
export function OpenPill({ onOpen }: { readonly onOpen?: () => void }) {
  const inner = (
    <>
      Open <ChevronRightIcon className="size-3.25" />
    </>
  );
  return onOpen ? (
    <button type="button" className={cn(OPEN, 'cursor-pointer hover:bg-hover')} aria-label="Open your chief of staff" onClick={onOpen}>
      {inner}
    </button>
  ) : (
    <span className={OPEN}>{inner}</span>
  );
}
