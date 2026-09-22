'use client';

import { Button, Card, CardContent, Stack, Typography } from '@mui/material';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';

import { AveniaCorridorPanel } from '@/components/native/AveniaCorridorPanel';
import { Callout } from '@/components/native/Callout';
import { FilterChips } from '@/components/native/FilterChips';
import { HoneycoinCorridorPanel } from '@/components/native/HoneycoinCorridorPanel';
import { OnMetaCorridorPanel } from '@/components/native/OnMetaCorridorPanel';
import { PageHeader } from '@/components/native/PageHeader';
import { PendingBusinessPanel } from '@/components/native/PendingBusinessPanel';
import { PageSkeleton } from '@/components/system/QueryState';
import { readLastRegion, writeLastRegion } from '@/lib/lastUsed';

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
    body: 'Honeycoin mobile money and bank rails. Settlement is USDC on Base.',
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
    body: 'OnMeta UPI/IMPS. Submit UTR after you pay.',
    provider: 'OnMeta',
  },
  {
    id: 'majors',
    title: 'Majors',
    body: 'Coming later. Use Africa, Brazil, India, or Add money for other rails.',
    provider: 'Waitlist',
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
  const fromUrl = (searchParams.get('region') as RegionId | null) ?? null;
  const [region, setRegion] = useState<RegionId | null>(fromUrl);

  useEffect(() => {
    if (fromUrl) {
      setRegion(fromUrl);
      writeLastRegion(fromUrl);
      return;
    }
    const stored = readLastRegion();
    if (stored === 'africa' || stored === 'brazil' || stored === 'india' || stored === 'majors') {
      router.replace(`/platform/corridors?region=${stored}`);
    }
  }, [fromUrl, router]);

  const select = (id: RegionId) => {
    writeLastRegion(id);
    router.replace(`/platform/corridors?region=${id}`);
  };

  return (
    <Stack spacing={3}>
      <PageHeader
        title="Payments"
        subtitle="Pick a region, then the rail. Rheza never auto-routes."
      />
      <PendingBusinessPanel />

      <FilterChips
        value={region}
        options={REGIONS.map((item) => ({ id: item.id, label: item.title }))}
        onChange={select}
      />
      {region ? (
        <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
          {REGIONS.find((item) => item.id === region)?.body}
        </Typography>
      ) : null}

      {!region ? (
        <Callout tone="info">Pick a region to open the payment form.</Callout>
      ) : null}

      {region === 'africa' ? (
        <Stack spacing={2}>
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Typography variant="h6">Honeycoin</Typography>
            <Button component={Link} href="/platform/add-money?rail=honeycoin">
              Add money
            </Button>
          </Stack>
          <HoneycoinCorridorPanel />
        </Stack>
      ) : null}

      {region === 'brazil' ? (
        <Stack spacing={2}>
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Typography variant="h6">Avenia PIX</Typography>
            <Button component={Link} href="/platform/verification?provider=avenia">
              Verification
            </Button>
          </Stack>
          <AveniaCorridorPanel />
        </Stack>
      ) : null}

      {region === 'india' ? (
        <Stack spacing={2}>
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Typography variant="h6">OnMeta INR</Typography>
            <Button component={Link} href="/platform/verification?provider=onmeta">
              Verification
            </Button>
          </Stack>
          <OnMetaCorridorPanel />
        </Stack>
      ) : null}

      {region === 'majors' ? (
        <Card>
          <CardContent>
            <Typography sx={{ fontWeight: 700 }}>Majors</Typography>
            <Typography color="text.secondary" sx={{ mt: 0.75, fontSize: '0.9rem', lineHeight: 1.5 }}>
              This corridor is not live yet. Use Africa, Brazil, or India for payments today.
            </Typography>
          </CardContent>
        </Card>
      ) : null}
    </Stack>
  );
}
