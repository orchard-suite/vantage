/**
 * The pane's entry (VAN-5030 point 4): waits for Office, then draws the
 * pane. In a plain browser tab, where Office never comes, it draws the pane
 * all the same, which says to open it inside Word or PowerPoint to sign in.
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { officeApi } from './office-host.ts';
import { Pane } from './pane.tsx';
import '../app.css';

const office = officeApi();
const client = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } });

const draw = (): void =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <QueryClientProvider client={client}>
        <Pane office={office} origin={location.origin} />
      </QueryClientProvider>
    </StrictMode>,
  );

if (office) void office.onReady().then(draw);
else draw();
