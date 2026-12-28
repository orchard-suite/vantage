/**
 * The start sheet (VAN-5063, VAN-3211): one sheet starts an initiative
 * whole, or from the top up to a part in the middle. It lists the parts in
 * the order they run, the agent time they likely take, and what they wait
 * on outside the initiative, and one press starts them. Initiatives, a
 * drag on Builders, and Timeline's sheet all open it.
 */
import { minutesText, startPlan, type StartAsk, type ScheduleData, type ScheduleProgram } from '@vantage/layout/core';
import { h } from '../dom.ts';
import { alertEl } from '../editor/alert.ts';

export interface StartSheetHost {
  /** Starts the work; answers why when the hub refuses. */
  send(ask: StartAsk): Promise<string | undefined>;
  close(): void;
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** Fills the sheet with the start of `stream`, whole or from its top up to `upTo`; false when the schedule has no such initiative. */
export function fillStartSheet(sheet: HTMLElement, d: ScheduleData, p: ScheduleProgram, stream: string, upTo: string | undefined, host: StartSheetHost): boolean {
  const plan = startPlan(d, p, stream, upTo);
  if (!plan) return false;
  const top = plan.upTo !== undefined;
  const before = plan.parts.length - 1;
  sheet.replaceChildren();
  sheet.classList.add('in-start');
  sheet.setAttribute('aria-label', top ? 'Start from the top' : 'Start this epic');
  const head = h('div', 'rm-sheet-head');
  const shut = h('button', undefined, 'Close');
  shut.type = 'button';
  shut.addEventListener('click', () => host.close());
  head.append(h('span', 'in-eyebrow', top ? 'Start from the top' : 'Start this epic'), shut);
  const name = plan.stream.short ?? plan.stream.title;
  const title = top && before > 0 ? `${plan.upTo!.short ?? plan.upTo!.title} needs ${plural(before, 'part')} before it` : top ? (plan.upTo!.short ?? plan.upTo!.title) : name;
  const says = top
    ? `This starts the top of ${name} and stops after ${plan.upTo!.key}. Each part starts when nothing it waits on is open, with a builder of its own.`
    : `This starts its ${plural(plan.parts.length, 'open part')}, each with a builder of its own. A part starts when nothing it waits on is open. You hear when each ships, and when one needs you.`;
  const time = plan.parts.length ? ` Likely ${minutesText(plan.likely)} of agent time, ${minutesText(plan.late)} at the latest.` : '';
  sheet.append(head, h('h2', undefined, title), h('p', 'in-says', says + time));
  const list = h('ol', 'in-seq');
  for (const c of plan.parts) {
    const li = h('li', c.live ? 'live' : undefined);
    const words = h('span', 'in-seq-name', c.short ?? c.title);
    const key = h('span', 'rm-key', c.live ? `${c.key} · at work` : c.key);
    li.append(words, key);
    list.appendChild(li);
  }
  if (plan.parts.length) sheet.appendChild(list);
  if (plan.outside.length) {
    const more = h('p', undefined, `${plan.outside.map((w) => `${w.part} waits on ${w.key}${w.title ? ` (${w.title})` : ''}`).join('; ')}. The builder takes those parts once their waits clear.`);
    sheet.appendChild(alertEl('bad', ['Waits outside this epic.'], { more }));
  }
  if (p.asks && plan.ask) sheet.appendChild(h('p', 'in-note', `You do not start builders here. ${p.asks} can say yes, and it starts then.`));
  if (plan.held.length) sheet.appendChild(h('p', 'in-note', `${plan.held.map((x) => `${x.key} is started already, by ${x.by}`).join('; ')}, and goes on as it is.`));
  const foot = h('div', 'in-foot');
  if (plan.ask) {
    const ask = plan.ask;
    const word = p.asks ? 'Ask to start' : 'Start';
    const go = h('button', 'sc-act primary', word);
    go.type = 'button';
    const status = h('p', 'in-status');
    status.setAttribute('role', 'status');
    go.addEventListener('click', () => {
      go.disabled = true;
      go.textContent = p.asks ? 'Asking' : 'Starting';
      void host.send(ask).then((why) => {
        if (why) {
          go.disabled = false;
          go.textContent = word;
          status.textContent = why;
          status.classList.add('bad');
          return;
        }
        go.remove();
        status.textContent = p.asks ? `Asked. It starts when ${p.asks} says yes.` : `Started. A builder takes ${plan.parts[0]?.key ?? stream} first, as soon as one is free.`;
      });
    });
    foot.append(go, status);
  } else if (plan.why) foot.appendChild(h('p', 'in-status', plan.why));
  if (plan.stream.url) {
    const a = h('a', 'rm-open', `Open ${plan.stream.key}`);
    a.href = plan.stream.url;
    foot.appendChild(a);
  }
  sheet.appendChild(foot);
  sheet.hidden = false;
  (foot.querySelector<HTMLButtonElement>('button') ?? shut).focus();
  return true;
}
