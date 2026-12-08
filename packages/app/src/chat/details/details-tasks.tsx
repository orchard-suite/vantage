// upstream: t3code thread.details@7d506d4d63e9dedb4fa6feee44b38ed2ed41436b
/**
 * The agent's latest task list, from T3's details tasks: collapsed, or in a
 * short card, it keeps only the step under way; opened, every step with its
 * state. Sprout's list is the agent's todo list.
 */
import { useState } from 'react';
import type { Todo } from '../../../../hub/src/sprout/contract.ts';
import { Button } from '../ui/button.tsx';
import { cn } from '../ui/cn.ts';
import { CheckIcon, ChevronDownIcon, RecordIcon } from '../ui/icons.tsx';
import { ThreadDetailsSection } from './details-parts.tsx';

const STATUS_LABEL: Readonly<Record<Todo['status'], string>> = { pending: 'Pending', in_progress: 'Running', completed: 'Completed' };

/** The step under way, or the next one waiting. */
export function currentTodo(todos: readonly Todo[]): Todo | undefined {
  return todos.find((t) => t.status === 'in_progress') ?? todos.find((t) => t.status === 'pending');
}

export function ThreadDetailsTasks({ todos, compact }: { readonly todos: readonly Todo[]; readonly compact: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const done = todos.filter((t) => t.status === 'completed').length;
  const current = currentTodo(todos);
  const count = <span className={cn('font-medium text-xs tabular-nums', done === todos.length ? 'text-ok-ink' : 'text-muted')}>{`${done}/${todos.length}`}</span>;

  if (compact) {
    return (
      <ThreadDetailsSection headingId="thread-details-tasks-heading" title="Tasks" showHeading={false} data-thread-details-compact-rows>
        <div className="flex h-6 min-w-0 items-center gap-2 px-2.5 text-xs">
          <span className="shrink-0 text-muted">Tasks</span>
          <span className="min-w-0 flex-1 truncate text-ink2">{current?.content ?? 'All done'}</span>
          {count}
        </div>
      </ThreadDetailsSection>
    );
  }

  const shown = expanded ? todos : current ? [current] : [];
  return (
    <ThreadDetailsSection
      headingId="thread-details-tasks-heading"
      title="Tasks"
      actions={
        <Button variant="ghost" size="micro" aria-expanded={expanded} aria-label={`${expanded ? 'Collapse' : 'Expand'} tasks, ${done} of ${todos.length} completed`} onClick={() => setExpanded((v) => !v)}>
          {count}
          <ChevronDownIcon className={cn('size-3 shrink-0 transition-transform duration-(--d-1)', !expanded && '-rotate-90')} />
        </Button>
      }
    >
      <ul data-thread-details-task-list className="m-0 flex max-h-48 list-none flex-col overflow-y-auto p-0 text-xs">
        {!expanded && !current ? <li className="px-2.5 py-1 text-faint">All done</li> : null}
        {shown.map((todo, index) => (
          <li key={`${index}:${todo.content}`} className="flex min-w-0 items-start gap-2 px-2.5 py-1">
            <span aria-hidden className={cn('flex h-4 shrink-0 items-center [&>svg]:size-3.5', todo.status === 'completed' ? 'text-ok-ink' : todo.status === 'in_progress' ? 'text-accent' : 'text-faint')}>
              {todo.status === 'completed' ? <CheckIcon /> : <RecordIcon />}
            </span>
            <span className={cn('min-w-0 flex-1 wrap-anywhere', todo.status === 'completed' ? 'text-faint' : todo.status === 'in_progress' ? 'text-ink' : 'text-muted')}>
              <span className="sr-only">{STATUS_LABEL[todo.status]}: </span>
              {todo.status === 'in_progress' ? todo.activeForm || todo.content : todo.content}
            </span>
          </li>
        ))}
      </ul>
    </ThreadDetailsSection>
  );
}
