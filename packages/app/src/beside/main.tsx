/**
 * The entry of the panel beside another Orchard app's page (VAN-5030). It
 * answers the app as soon as this file runs, ahead of the chat, so the app
 * knows the hub is there even while the person is still signed out.
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PanelEnd } from '@orchard-suite/ui/sprout';
import { besideDock } from '../frame/dock-store.ts';
import { AppBoundary, hearMissingCode } from '../frame/release-notice.tsx';
import { Beside } from './beside.tsx';
import { Member, membersNamed } from './member.ts';
import { closesWith, doAsk } from './wire.ts';
import '../app.css';

const from = besideDock();
const member: Member = new Member(new PanelEnd(membersNamed()), (m) => doAsk(m, member, from));
closesWith(from, member);
hearMissingCode();

const client = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } });
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <AppBoundary>
        <Beside member={member} from={from} />
      </AppBoundary>
    </QueryClientProvider>
  </StrictMode>,
);
