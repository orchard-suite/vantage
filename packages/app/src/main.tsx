/**
 * The app's entry (VAN-5026): reads the first page's model and the frame's
 * from the shell the hub sent, seeds them, takes over links to the hub's
 * pages, and draws.
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PageModel } from '../../hub/src/web/app-page.ts';
import { FRAME_KEY, adopt, type FrameModel } from './lib/frame.ts';
import { here, takeLinks } from './lib/router.ts';
import { App } from './app.tsx';
import { AppBoundary, hearMissingCode } from './frame/release-notice.tsx';
import { pageKey, pageOf } from './lib/api.ts';
import './app.css';

interface Boot {
  readonly page: PageModel;
  readonly frame: FrameModel;
  readonly seen?: number;
}

const boot = JSON.parse(document.getElementById('vt-boot')?.textContent ?? 'null') as Boot | null;
if (!boot) throw new Error('the hub sent no first page');

const client = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } });
client.setQueryData(FRAME_KEY, adopt(boot.frame));
const first = pageOf(here());
client.setQueryData(pageKey(first), { kind: 'page', href: first, model: boot.page, ...(boot.seen !== undefined ? { seen: boot.seen } : {}) });
takeLinks();
hearMissingCode();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <AppBoundary>
        <App />
      </AppBoundary>
    </QueryClientProvider>
  </StrictMode>,
);
