// upstream: t3code timeline.plan@93fe0b6f6c4544437916a8a9c025bf601ca6a4d4
/**
 * A plan Sprout proposes, as a card in the conversation: its title, the
 * plan as formatted text, folded to a preview when it is long, and a menu
 * that copies it or downloads it as Markdown. T3's card also saves the
 * plan into the thread's workspace; Sprout has no workspace, so it has no
 * such item.
 */
import { memo, useState } from 'react';
import { useCopy } from '../lib/use-copy.ts';
import { ChatMarkdown } from '../markdown/chat-markdown.tsx';
import { Badge } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import { cn } from '../ui/cn.ts';
import { EllipsisIcon } from '../ui/icons.tsx';
import { Menu, MenuItem, MenuPopup, MenuTrigger } from '../ui/menu.tsx';
import { toastManager } from '../ui/toast.tsx';
import { buildCollapsedProposedPlanPreviewMarkdown, buildProposedPlanMarkdownFilename, downloadPlanAsTextFile, normalizePlanMarkdownForExport, proposedPlanTitle, stripDisplayedPlanMarkdown } from './proposed-plan.ts';

export const ProposedPlanCard = memo(function ProposedPlanCard({ planMarkdown }: { readonly planMarkdown: string }) {
  const [expanded, setExpanded] = useState(false);
  const { copy, copied } = useCopy((error) => toastManager.add({ type: 'error', title: 'Could not copy plan', description: error.message }));
  const title = proposedPlanTitle(planMarkdown) ?? 'Proposed plan';
  const lineCount = planMarkdown.split(/\r\n?|\n/).length;
  const canCollapse = planMarkdown.length > 900 || lineCount > 20;
  const collapsed = canCollapse && !expanded;
  const saveContents = normalizePlanMarkdownForExport(planMarkdown);

  return (
    <div className="rounded-2xl border border-line2 bg-raise p-4 sm:p-5" data-proposed-plan="true">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Badge variant="secondary">Plan</Badge>
          <h3 className="truncate font-medium text-ink text-m" data-thread-find-text="true">
            {title}
          </h3>
        </div>
        <Menu>
          <MenuTrigger render={<Button aria-label="Plan actions" size="icon-xs" variant="outline" />}>
            <EllipsisIcon aria-hidden="true" className="size-4" />
          </MenuTrigger>
          <MenuPopup align="end">
            <MenuItem onClick={() => copy(saveContents)}>{copied ? 'Copied!' : 'Copy to clipboard'}</MenuItem>
            <MenuItem onClick={() => downloadPlanAsTextFile(buildProposedPlanMarkdownFilename(planMarkdown), saveContents)}>Download as markdown</MenuItem>
          </MenuPopup>
        </Menu>
      </div>
      <div className="mt-4">
        <div className={cn('relative', collapsed && 'max-h-104 overflow-hidden')} data-thread-find-text="true">
          <ChatMarkdown text={collapsed ? buildCollapsedProposedPlanPreviewMarkdown(planMarkdown, { maxLines: 10 }) : stripDisplayedPlanMarkdown(planMarkdown)} />
          {collapsed ? <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-linear-to-t from-raise via-raise/80 to-transparent" /> : null}
        </div>
        {canCollapse ? (
          <div className="mt-4 flex justify-center">
            <Button size="sm" variant="outline" data-scroll-anchor-ignore onClick={() => setExpanded((value) => !value)}>
              {expanded ? 'Collapse plan' : 'Expand plan'}
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
});
