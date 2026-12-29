/**
 * Snooze on a question in the talk (VAN-3141, VAN-5041 point 15): the menu
 * the Inbox's card has, in a panel that opens where there is room, since a
 * question here can sit at the foot of a narrow dock. It snoozes the item,
 * so the question leaves the Inbox and Today with it.
 */
import { useState } from 'react';
import type { AskedQuestion } from '../../../../hub/src/sprout/contract.ts';
import { Icon } from '../../kit/icon.tsx';
import { SnoozeChoices } from '../../views/snooze-menu.tsx';
import { Popover, PopoverPopup, PopoverTrigger } from '../ui/popover.tsx';
import { useAskedAgain } from './use-asked.ts';

export function SnoozeAsk({ question }: { readonly question: AskedQuestion }) {
  const again = useAskedAgain();
  const [open, setOpen] = useState(false);
  if (!question.snooze) return null;
  const done = (): void => {
    setOpen(false);
    again();
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<button type="button" className="btn sm" data-snooze-ask="true" aria-label="Snooze: put this off until later" />}>
        <Icon name="clock" size={14} />
        <span className="lbl">Snooze</span>
      </PopoverTrigger>
      <PopoverPopup align="end" padding="none" width="md">
        <div className="menu" role="menu">
          <SnoozeChoices items={[question.key]} choices={question.snooze} onDone={done} />
        </div>
      </PopoverPopup>
    </Popover>
  );
}
