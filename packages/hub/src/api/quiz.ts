/** The guide's questions over HTTP (VAN-5101): a person's answers on a page, and the quiz that ends a part. */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { partBadge } from '../badges/progress.ts';
import { againQuiz, answerInQuiz, answerOnPage, startQuiz } from '../guide/quiz.ts';
import { guideAt } from '../guide/of.ts';
import { SHIPPED_KEY } from '../guide/shipped.ts';
import { body, principal } from './common.ts';

const Guide = z.string().min(1).max(300).default(SHIPPED_KEY);
const Choice = z.string().min(1).max(200);
const Id = z.string().min(1).max(40);
const PageAnswer = z.object({ guide: Guide, page: z.string().min(1).max(160), question: Id, choice: Choice }).strict();
const Start = z.object({ guide: Guide, quiz: z.string().min(1).max(160) }).strict();
const QuizAnswer = z.object({ guide: Guide, question: Id, choice: Choice }).strict();
const Again = z.object({ guide: Guide }).strict();

export function quizRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const tag = 'help';
  const auth = 'user';
  const guide = `${SHIPPED_KEY} (Vantage's own, the default), or space/document`;
  const QUIZ = '{ id, quiz, title, questions: [{ id, ask, choices }], right, of }';

  reg.add({ method: 'post', path: '/help/answers', summary: "Answer a question on a page of a guide, as a person signed in. The answer says whether it was right, and why", tag, auth, body: { guide, page: 'the page, by its id', question: 'the question, by its id', choice: 'the answer picked, in its own words' }, responses: { '200': '{ right, why, href }' } });
  app.post('/help/answers', async (c) => {
    const p = principal(c);
    const a = await body(c, PageAnswer);
    return c.json(await answerOnPage(ctx.db, p, await guideAt(ctx, p, a.guide), a.page, a.question, a.choice));
  });

  reg.add({ method: 'post', path: '/help/quizzes', summary: 'Start a quiz of a guide: up to ten questions, drawn anew each time', tag, auth, body: { guide, quiz: 'the quiz, by its id: a part of the guide, words, or all' }, responses: { '200': QUIZ } });
  app.post('/help/quizzes', async (c) => {
    const p = principal(c);
    const a = await body(c, Start);
    return c.json(await startQuiz(ctx.db, p, await guideAt(ctx, p, a.guide), a.quiz));
  });

  reg.add({ method: 'post', path: '/help/quizzes/:id/answers', summary: 'Answer a question of a quiz. The last answer ends it: how many were right, and the pages to read again', tag, auth, params: ['id'], body: { guide, question: 'the question, by its id', choice: 'the answer picked, in its own words' }, responses: { '200': '{ right, why, href, end?: { right, of, passed, look, pages, badge? } }' } });
  app.post('/help/quizzes/:id/answers', async (c) => {
    const p = principal(c);
    const a = await body(c, QuizAnswer);
    const book = await guideAt(ctx, p, a.guide);
    const told = await answerInQuiz(ctx.db, p, book, c.req.param('id'), a.question, a.choice);
    if (!told.end) return c.json(told);
    const badge = await partBadge(ctx.db, p, book, c.req.param('id'), told.end);
    return c.json({ ...told, end: { ...told.end, ...(badge ? { badge } : {}) } });
  });

  reg.add({ method: 'post', path: '/help/quizzes/:id/again', summary: 'Bring back what was wrong in a quiz, in new words where its page has them. What was right is kept', tag, auth, params: ['id'], body: { guide }, responses: { '200': QUIZ } });
  app.post('/help/quizzes/:id/again', async (c) => {
    const p = principal(c);
    const a = await body(c, Again);
    return c.json(await againQuiz(ctx.db, p, await guideAt(ctx, p, a.guide), c.req.param('id')));
  });

  return app;
}
