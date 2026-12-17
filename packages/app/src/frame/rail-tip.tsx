/**
 * A rail button's label, in the app's own tooltip (VAN-5075 point 7): it
 * shows after a short rest, then at once on the next button while the
 * pointer moves down the rail.
 */
import { Tooltip as Primitive } from '@base-ui/react/tooltip';
import type { ReactElement, ReactNode } from 'react';
import { RAIL_TIP_MS } from '../../../render/src/tokens.ts';
import { Tooltip, TooltipPopup, TooltipTrigger } from '../chat/ui/tooltip.tsx';

/** Groups the rail's tooltips, so once one shows the next shows at once. */
export function RailTips({ children }: { readonly children: ReactNode }) {
  return <Primitive.Provider delay={RAIL_TIP_MS}>{children}</Primitive.Provider>;
}

/** `render` with its label beside it on hover and focus. */
export function RailTip({ label, render, children }: { readonly label: ReactNode; readonly render: ReactElement; readonly children?: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger render={render}>{children}</TooltipTrigger>
      <TooltipPopup side="right" sideOffset={8}>
        {label}
      </TooltipPopup>
    </Tooltip>
  );
}
