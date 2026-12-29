/**
 * Sprout's plan waits for a yes: a notice over the message box says so and
 * holds Approve. Words sent from the box go back instead, as the change the
 * person asks for, and Sprout plans again. T3 Code's plan ends its turn and
 * has no such wait, so this notice is the chat's own; it wears T3's notice
 * card.
 */
import { createElement } from 'react';
import { Button } from '../ui/button.tsx';
import { PlanIcon } from '../ui/icons.tsx';
import type { ComposerBannerStackItem } from './banner.tsx';

export function planApprovalBannerItem(onApprove: () => void, approving: boolean, agent: string): ComposerBannerStackItem {
  return {
    id: 'plan-approval',
    variant: 'info',
    icon: createElement(PlanIcon),
    title: `${agent} waits for a yes to its plan`,
    description: 'Approve it, or say what to change and send.',
    actions: createElement(Button, { size: 'xs', onClick: onApprove, disabled: approving }, approving ? 'Approving...' : 'Approve plan'),
  };
}
