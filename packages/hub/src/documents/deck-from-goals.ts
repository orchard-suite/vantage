/**
 * A deck made from the Goals place (VAN-5054): one slide that shows a
 * cut's picture, for a meeting. A deck is drawn once and read by everyone
 * who may open its document, while the picture is each reader's own read,
 * so the slide holds the picture as its maker saw it on the day it was
 * made, as a file. Making it again brings it up to date.
 */
import type { Principal } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import { dayOf } from '../day.ts';
import { badRequest } from '../http.ts';
import { drawGoalsFor } from '../render/goals-picture.ts';
import type { MadeDeck } from './deck-from.ts';

/** `goals`, `goals/<cut>`, and `#<year>` after either: the Goals place's own address. */
const FROM = /^goals(?:\/([a-z0-9][a-z0-9:._-]*))?(?:#(\d{4}))?$/;

/** Whether a deck's source names the Goals place. */
export const isGoalsFrom = (from: string): boolean => from === 'goals' || from.startsWith('goals/') || from.startsWith('goals#');

/** The source that makes the same deck again. */
export const goalsFrom = (cut: string, year: number): string => `goals/${cut}#${year}`;

export async function deckFromGoals(ctx: AppContext, p: Principal, from: string): Promise<MadeDeck> {
  const m = FROM.exec(from);
  if (!m) throw badRequest(`a deck of goals is made from goals, goals/<cut>, or goals/<cut>#<year>, the cut being mine, everyone, or a scope by its id; ${from} is none of them`);
  const drawn = await drawGoalsFor(ctx, p, { cut: m[1], year: m[2] ? Number(m[2]) : undefined });
  if (!drawn.goals) throw badRequest(`${goalsFrom(drawn.cut.id, drawn.year)} holds no goal to draw; read the cuts with vantage_read goals`);
  const title = `Goals for ${drawn.year}, ${drawn.cut.name}`;
  const file = `assets/${drawn.name}.png`;
  const again = goalsFrom(drawn.cut.id, drawn.year);
  const markdown = [
    `## ${title} {#goals}`,
    '',
    'layout: picture',
    '',
    `![${title}, as a tree: the top goals at the head, each goal under the goals it is part of](${file})`,
    '',
    `Notes: The goals as they stood on ${dayOf()}, as the person who made this slide may see them. A branch is as wide as its share of the goal above it. A ring's two shades are what the work under a goal brought and what its owner attested, and the tick is where its period says it should stand. Make it again to bring it up to date: vantage_deck_from with from: ${again}.`,
    '',
  ].join('\n');
  return { title, markdown, data: {}, files: { [file]: await ctx.render.run('png', { svg: drawn.svg }) } };
}
