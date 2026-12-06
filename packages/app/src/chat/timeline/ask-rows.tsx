// upstream: t3code asks.questions@93fe0b6f6c4544437916a8a9c025bf601ca6a4d4
/**
 * What Sprout asked the person, where it asked it. A plan shows as its
 * card, with what became of it once answered. Questions show as one line
 * each with the answer given; while they wait, the card over the message
 * box takes the answers.
 */
import type { Answer } from '../../../../hub/src/sprout/contract.ts';
import { ChatIcon, CheckIcon } from '../ui/icons.tsx';
import { ProposedPlanCard } from './proposed-plan-card.tsx';
import type { TimelineRowOf } from './rows.ts';

function planOutcome(answer: Answer | undefined): string | null {
  if (answer === undefined) return null;
  if (answer.allow === true) return 'You approved the plan.';
  return answer.note ? `You asked for changes: ${answer.note}` : 'You turned the plan down.';
}

export function AskRow({ row }: { readonly row: TimelineRowOf<'ask'> }) {
  const { body, answer } = row.entry;
  if (body.kind === 'plan') {
    const outcome = planOutcome(answer);
    return (
      <div className="flex flex-col gap-2" data-row="ask">
        <ProposedPlanCard planMarkdown={body.plan} />
        {outcome ? (
          <p className="flex items-center gap-2 px-1 text-muted text-s">
            <CheckIcon className="size-3.5 shrink-0" />
            {outcome}
          </p>
        ) : null}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1 px-1 text-s" data-row="ask">
      {body.questions.map((q) => {
        const given = answer?.answers?.[q.question];
        return (
          <div key={q.question} className="flex min-w-0 items-start gap-2">
            <ChatIcon className="mt-0.5 size-3.5 shrink-0 text-muted" />
            <span className="min-w-0 wrap-anywhere">
              <span className="text-muted">{q.question}</span>
              {given !== undefined ? <span className="text-ink"> {given}</span> : null}
            </span>
          </div>
        );
      })}
    </div>
  );
}
