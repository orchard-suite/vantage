// upstream: t3code asks.questions@5860bfcc94085d5f1496f85ad251960f8606aa6e
/**
 * What Sprout asked the person, where it asked it. A plan shows as its
 * own row: its card, with what became of it once answered. Questions show as one line
 * each with the answer given; while they wait, the card over the message
 * box takes the answers. A secret shows as its private card while Sprout
 * waits for it, then as one line that says how it ended.
 */
import type { Answer } from '../../../../hub/src/sprout/contract.ts';
import { ChatIcon, CheckIcon } from '../ui/icons.tsx';
import { ProposedPlanCard } from './proposed-plan-card.tsx';
import { SecretRequestCard } from './secret-request-card.tsx';
import type { TimelineRowOf } from './rows.ts';

function planOutcome(answer: Answer | undefined): string | null {
  if (answer === undefined) return null;
  if (answer.allow === true) return 'You approved the plan.';
  return answer.note ? `You asked for changes: ${answer.note}` : 'You turned the plan down.';
}

/** A plan Sprout proposed, as its card, with what became of it once answered. */
export function ProposedPlanRow({ row }: { readonly row: TimelineRowOf<'proposed-plan'> }) {
  const outcome = planOutcome(row.answer);
  return (
    <div className="flex flex-col gap-2" data-row="proposed-plan">
      <ProposedPlanCard planMarkdown={row.plan} />
      {outcome ? (
        <p className="flex items-center gap-2 px-1 text-muted text-s">
          <CheckIcon className="size-3.5 shrink-0" />
          {outcome}
        </p>
      ) : null}
    </div>
  );
}

export function AskRow({ row }: { readonly row: TimelineRowOf<'ask'> }) {
  const { body, answer } = row.entry;
  if (body.kind === 'secret') return <SecretRequestCard id={row.entry.id} body={body} answer={answer} />;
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
