'use client';

import { Card, CardContent, Stack } from '@mui/material';

import { HoneycoinCorridorPanel } from '@/components/native/HoneycoinCorridorPanel';
import { PageHeader } from '@/components/native/PageHeader';
import { PendingBusinessPanel } from '@/components/native/PendingBusinessPanel';

export default function CorridorsPage() {
  return (
    <Stack spacing={3}>
      <PageHeader
        title="Corridors"
        subtitle="Region rails you pick explicitly. Honeycoin covers Africa; Avenia and OnMeta come later."
      />
      <PendingBusinessPanel />
      <Card>
        <CardContent>
          <HoneycoinCorridorPanel />
        </CardContent>
      </Card>
    </Stack>
  );
}
