'use client';

import { useState } from 'react';
import { AppShell } from '@/components/app/app-shell';
import { PageHeader } from '@/components/app/page-header';
import { Dialog } from '@/components/ui/modal';
import { Button } from '@/components/ui/primitives';
import { useToast } from '@/components/ui/toast';
import {
  AlertsSection,
  BadgesSection,
  ButtonsSection,
  FormsSection,
  Section,
} from './sections-basic';
import {
  AmountsSection,
  EmptyErrorSection,
  FeesSection,
  LoadingSection,
  TableSection,
  TimelineSection,
  WalletStatesSection,
} from './sections-data';

/**
 * The dev-only component showcase (/app/_design): every component in every state, inside the real AppShell with a
 * made-up person and organization. It never calls the API and 404s in production. All data here is sample data.
 */

const DEMO_ORGS = [
  { id: 'demo-1', name: 'Sample Studio', role: 'OWNER' },
  { id: 'demo-2', name: 'Sample Holdings', role: 'ADMIN' },
];

function OverlaysSection() {
  const [dialog, setDialog] = useState(false);
  const toast = useToast();
  return (
    <Section id="overlays" title="Dialog and toast">
      <div className="flex flex-wrap gap-3">
        <Button full={false} variant="secondary" onClick={() => setDialog(true)}>
          Open dialog
        </Button>
        <Button full={false} variant="secondary" onClick={() => toast('Link copied')}>
          Show success toast
        </Button>
        <Button
          full={false}
          variant="secondary"
          onClick={() => toast('Could not save. Try again.', 'danger')}
        >
          Show error toast
        </Button>
      </div>
      <Dialog
        open={dialog}
        onClose={() => setDialog(false)}
        title="Cancel this payment?"
        description="Sample dialog. Nothing is saved."
        footer={
          <>
            <Button full={false} variant="secondary" onClick={() => setDialog(false)}>
              Keep it
            </Button>
            <Button full={false} variant="destructive" onClick={() => setDialog(false)}>
              Cancel payment
            </Button>
          </>
        }
      >
        <p className="text-body text-text-muted">
          The payment has not been signed yet, so cancelling costs nothing.
        </p>
      </Dialog>
    </Section>
  );
}

export function DesignShowcase() {
  return (
    <AppShell
      user={{ name: 'Sample Person', email: 'sample@example.test' }}
      orgs={DEMO_ORGS}
      activeOrgId="demo-1"
      interactive={false}
      pathnameOverride="/app"
    >
      <PageHeader
        title="Design showcase"
        description="Every component in every state. Sample data only; this page does not exist in production."
      />
      <div className="space-y-12">
        <ButtonsSection />
        <FormsSection />
        <AlertsSection />
        <BadgesSection />
        <AmountsSection />
        <FeesSection />
        <TimelineSection />
        <TableSection />
        <OverlaysSection />
        <LoadingSection />
        <EmptyErrorSection />
        <WalletStatesSection />
      </div>
    </AppShell>
  );
}
