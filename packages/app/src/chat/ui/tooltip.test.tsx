import { withDom } from '../../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { act, fireEvent, render } from '@testing-library/react';
import { page, settle } from '../testing/page.ts';
import { SharedTooltipProvider, SharedTooltipTrigger } from './shared-tooltip.tsx';
import { Tooltip, TooltipPopup, TooltipScrollDismissArea, TooltipTrigger } from './tooltip.tsx';

withDom();

function TimelineAction({ shared }: { shared: boolean }) {
  if (shared) {
    return (
      <SharedTooltipProvider>
        <SharedTooltipTrigger label="Description" render={<button type="button" />}>
          Timeline action
        </SharedTooltipTrigger>
      </SharedTooltipProvider>
    );
  }
  return (
    <Tooltip>
      <TooltipTrigger delay={0}>Timeline action</TooltipTrigger>
      <TooltipPopup>Description</TooltipPopup>
    </Tooltip>
  );
}

/** Moves the pointer onto an element the way a mouse does. */
function hover(element: Element): void {
  fireEvent.pointerEnter(element, { pointerType: 'mouse' });
  fireEvent.mouseEnter(element);
  fireEvent.mouseMove(element);
}

function unhover(element: Element, to: Element = document.body): void {
  fireEvent.pointerLeave(element, { pointerType: 'mouse', relatedTarget: to });
  fireEvent.mouseLeave(element, { relatedTarget: to });
}

/** Longer than the rest a pointer takes before a tooltip opens, and than the grace it gets before one closes. */
const REST_MS = 700;
const showing = (text: string): boolean => page().queryByText(text) !== null;

describe('a tooltip', () => {
  test('a path wraps between its folders and still reads as the whole path', async () => {
    const path = '/tmp/reports/quarterly-summary.png';
    const view = render(
      <Tooltip>
        <TooltipTrigger delay={0}>Quarterly summary</TooltipTrigger>
        <TooltipPopup variant="path">{path}</TooltipPopup>
      </Tooltip>,
    );
    hover(view.getByRole('button', { name: 'Quarterly summary' }));
    await settle();
    const filename = page().getByText('quarterly-summary.png');
    const popup = filename.closest<HTMLElement>('[data-slot="tooltip-popup"]')!;
    expect(popup.textContent).toBe(path);
    // The popup takes the pointer while open, so a person can select the path.
    expect(popup.className).toContain('data-open:pointer-events-auto');
  });

  for (const c of [
    { shared: false, focus: 'mouse', keptOpen: false },
    { shared: false, focus: 'keyboard', keptOpen: true },
    { shared: true, focus: 'mouse', keptOpen: false },
    { shared: true, focus: 'keyboard', keptOpen: true },
  ]) {
    test(`scrolling with a ${c.focus}-focused hovered trigger (shared: ${c.shared}) keeps it open: ${c.keptOpen}`, async () => {
      let scrolls = 0;
      const view = render(
        <TooltipScrollDismissArea data-testid="timeline" onScrollCapture={() => scrolls++} className="h-32 overflow-y-auto">
          <TimelineAction shared={c.shared} />
          <div className="h-96" />
        </TooltipScrollDismissArea>,
      );
      const trigger = view.getByRole('button', { name: 'Timeline action' });
      if (c.focus === 'keyboard') {
        fireEvent.keyDown(document.body, { key: 'Tab' });
        act(() => trigger.focus());
      }
      hover(trigger);
      await settle(REST_MS);
      expect(showing('Description')).toBe(true);

      fireEvent.scroll(view.getByTestId('timeline'));
      expect(scrolls).toBe(1);

      await settle(REST_MS);
      expect(showing('Description')).toBe(c.keptOpen);
    });
  }

  test('a nested tooltip closes when the pointer leaves both its trigger and the one around it', async () => {
    const view = render(
      <SharedTooltipProvider>
        <div>
          <SharedTooltipTrigger label="Conversation details" side="right" render={<div />}>
            <span>Conversation title</span>
            <SharedTooltipTrigger label="Settle conversation" render={<button type="button" />}>
              Settle
            </SharedTooltipTrigger>
          </SharedTooltipTrigger>
          <button type="button">Outside</button>
        </div>
      </SharedTooltipProvider>,
    );
    const button = view.getByRole('button', { name: 'Settle' });
    const outside = view.getByRole('button', { name: 'Outside' });
    hover(button.parentElement!);
    hover(button);
    await settle(REST_MS);
    expect(showing('Settle conversation')).toBe(true);

    unhover(button, outside);
    unhover(button.parentElement!, outside);
    hover(outside);
    await settle(REST_MS);
    expect(showing('Settle conversation')).toBe(false);
    expect(showing('Conversation details')).toBe(false);
  });

  test('a disabled item that says why shows its reason on hover, when it opts in', async () => {
    const view = render(
      <SharedTooltipProvider>
        <SharedTooltipTrigger label="Unavailable in a side chat" disabled={false} render={<div role="option" aria-disabled="true" {...({ disabled: true } as object)} />}>
          Disabled item
        </SharedTooltipTrigger>
      </SharedTooltipProvider>,
    );
    hover(view.getByRole('option', { name: 'Disabled item' }));
    await settle(REST_MS);
    expect(showing('Unavailable in a side chat')).toBe(true);
  });
});
