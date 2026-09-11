'use client';

import { Alert, Button, Card, CardContent, Stack, Typography } from '@mui/material';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

import { AveniaCorridorPanel } from '@/components/native/AveniaCorridorPanel';
import { HoneycoinCorridorPanel } from '@/components/native/HoneycoinCorridorPanel';
import { OnMetaCorridorPanel } from '@/components/native/OnMetaCorridorPanel';
import { PageHeader } from '@/components/native/PageHeader';
import { PendingBusinessPanel } from '@/components/native/PendingBusinessPanel';
import { NotConfiguredState } from '@/components/system/NotConfiguredState';
import { PageSkeleton } from '@/components/system/QueryState';

type RegionId = 'africa' | 'brazil' | 'india' | 'majors';

const REGIONS: Array<{
  id: RegionId;
  title: string;
  body: string;
  provider: string;
}> = [
  {
    id: 'africa',
    title: 'Africa',
    body: 'Honeycoin mobile money and bank rails. Settlement is USDC on Base. Honeycoin does not KYC the end user.',
    provider: 'Honeycoin',
  },
  {
    id: 'brazil',
    title: 'Brazil',
    body: 'Avenia PIX. Quotes last 15 seconds. Level 1 KYC is required before tickets.',
    provider: 'Avenia',
  },
  {
    id: 'india',
    title: 'India',
    body: 'OnMeta UPI/IMPS. Submit UTR after pay. Basic KYC limits are typically ₹100,000/tx and ₹20,000/day.',
    provider: 'OnMeta',
  },
  {
    id: 'majors',
    title: 'Majors',
    body: 'Lydiam/BCB cheap FX. Catalog-only until onboarded. Echo will not auto-pick this over Bridge.',
    provider: 'Coming soon',
  },
];

export default function CorridorsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <CorridorsBody />
    </Suspense>
  );
}

function CorridorsBody() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const region = (searchParams.get('region') as RegionId | null) ?? null;

  return (
    <Stack spacing={3}>
      <PageHeader
        title="Corridors"
        subtitle="Region first, then the rail you pick. Echo never auto-routes across regions."
      />
      <PendingBusinessPanel />

      <Stack
        direction={{ xs: 'column', md: 'row' }}
        spacing={2}
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' },
          gap: 2,
        }}
      >
        {REGIONS.map((item) => (
          <Card
            key={item.id}
            variant={region === item.id ? 'outlined' : undefined}
            sx={{
              cursor: 'pointer',
              outline: region === item.id ? '2px solid' : 'none',
              outlineColor: 'primary.main',
            }}
            onClick={() => router.replace(`/platform/corridors?region=${item.id}`)}
          >
            <CardContent>
              <Typography sx={{ fontWeight: 700 }}>{item.title}</Typography>
              <Typography color="text.secondary" sx={{ fontSize: '0.8rem', mt: 0.5 }}>
                {item.provider}
              </Typography>
              <Typography sx={{ fontSize: '0.85rem', mt: 1 }}>{item.body}</Typography>
            </CardContent>
          </Card>
        ))}
      </Stack>

      {!region ? (
        <Alert severity="info">
          Pick a region. Add money and cash out also land here when you choose a corridor rail.
        </Alert>
      ) : null}

      {region === 'africa' ? (
        <Card>
          <CardContent>
            <Stack direction="row" justifyContent="space-between" sx={{ mb: 2 }}>
              <Typography variant="h6">Honeycoin</Typography>
              <Button size="small" component={Link} href="/platform/add-money?rail=honeycoin">
                Add money
              </Button>
            </Stack>
            <HoneycoinCorridorPanel />
          </CardContent>
        </Card>
      ) : null}

      {region === 'brazil' ? (
        <Card>
          <CardContent>
            <Stack direction="row" justifyContent="space-between" sx={{ mb: 2 }}>
              <Typography variant="h6">Avenia PIX</Typography>
              <Button size="small" component={Link} href="/platform/verification?provider=avenia">
                Verification
              </Button>
            </Stack>
            <AveniaCorridorPanel />
          </CardContent>
        </Card>
      ) : null}

      {region === 'india' ? (
        <Card>
          <CardContent>
            <Stack direction="row" justifyContent="space-between" sx={{ mb: 2 }}>
              <Typography variant="h6">OnMeta INR</Typography>
              <Button size="small" component={Link} href="/platform/verification?provider=onmeta">
                Verification
              </Button>
            </Stack>
            <OnMetaCorridorPanel />
          </CardContent>
        </Card>
      ) : null}

      {region === 'majors' ? (
        <NotConfiguredState
          title="Majors rails are not live"
          description="Lydiam/BCB stay catalog-only. Open Connections to see them listed. A pending majors connection never disables Privy banking or a working corridor."
          action={
            <Button size="small" variant="outlined" component={Link} href="/platform/connections">
              Open Connections
            </Button>
          }
        />
      ) : null}
    </Stack>
  );
}
