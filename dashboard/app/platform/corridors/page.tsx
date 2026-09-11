'use client';

import { Card, CardContent, Stack } from '@mui/material';

import { AveniaCorridorPanel } from '@/components/native/AveniaCorridorPanel';
import { HoneycoinCorridorPanel } from '@/components/native/HoneycoinCorridorPanel';
import { OnMetaCorridorPanel } from '@/components/native/OnMetaCorridorPanel';
import { PageHeader } from '@/components/native/PageHeader';
import { PendingBusinessPanel } from '@/components/native/PendingBusinessPanel';

export default function CorridorsPage() {
  return (
    <Stack spacing={3}>
      <PageHeader
        title="Corridors"
        subtitle="Region rails you pick explicitly. Honeycoin covers Africa; Avenia covers Brazil PIX; OnMeta covers India INR."
      />
      <PendingBusinessPanel />
      <Card>
        <CardContent>
          <HoneycoinCorridorPanel />
        </CardContent>
      </Card>
      <Card>
        <CardContent>
          <AveniaCorridorPanel />
        </CardContent>
      </Card>
      <Card>
        <CardContent>
          <OnMetaCorridorPanel />
        </CardContent>
      </Card>
    </Stack>
  );
}
