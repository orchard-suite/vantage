/**
 * A page as the words its reader sees, for a reader with no browser: the
 * daily cold reader (VAN-0014 point 10). The hub serves a page as a model
 * and the app draws it, so the page is drawn here by the app's own views,
 * once, with the frame the hub sent beside it, and read as text.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import type { PageModel } from '../../../hub/src/web/app-page.ts';
import type { FrameModel } from '../lib/frame.ts';
import { markupText } from './markup-text.ts';

/** The page as the markup its views draw. */
export async function pageMarkup(page: PageModel, frame: FrameModel): Promise<string> {
  // The views load inside a browser's globals, as they do in the app.
  if (!GlobalRegistrator.isRegistered) GlobalRegistrator.register({ url: 'https://hub.example/' });
  const [{ renderToStaticMarkup }, { QueryClient, QueryClientProvider }, { PageView }, { FRAME_KEY, adopt }] = await Promise.all([import('react-dom/server'), import('@tanstack/react-query'), import('../views/index.tsx'), import('../lib/frame.ts')]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
  client.setQueryData(FRAME_KEY, adopt(frame));
  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <PageView view={page.view} />
    </QueryClientProvider>,
  );
  // The hub and the model's client run on the runtime's own globals: give them back.
  await GlobalRegistrator.unregister();
  return html;
}

export async function pageText(page: PageModel, frame: FrameModel): Promise<string> {
  return `${page.title}\n\n${markupText(await pageMarkup(page, frame))}`;
}
