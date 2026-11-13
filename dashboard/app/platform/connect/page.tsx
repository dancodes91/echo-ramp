'use client';

import { Box, Button, Chip, Stack, Typography } from '@mui/material';
import { ExternalLink } from 'lucide-react';

import { Callout } from '@/components/native/Callout';
import { CatalogCard } from '@/components/native/CatalogCard';
import { PageHeader } from '@/components/native/PageHeader';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { CONNECT_PARTNERS, type ConnectPartner } from '@/lib/connect-partners';
import { useBusinessWallets } from '@/lib/query/hooks';

type PartnerStatus = { label: string; color: 'default' | 'success' | 'warning' };

const COMING_SOON: PartnerStatus = { label: 'Coming soon', color: 'default' };

function n3xtStatus(query: ReturnType<typeof useBusinessWallets>): PartnerStatus {
  if (query.isPending) {
    return { label: 'Checking', color: 'default' };
  }
  if (query.isError) {
    return { label: 'Status unavailable', color: 'warning' };
  }
  return query.data?.linked
    ? { label: 'Linked', color: 'success' }
    : { label: 'Not connected', color: 'default' };
}

function PartnerMark({ partner }: { partner: ConnectPartner }) {
  return (
    <Box
      aria-hidden
      sx={{
        width: 56,
        height: 56,
        borderRadius: '12px',
        border: '1px solid',
        borderColor: 'divider',
        bgcolor: 'background.paper',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontWeight: 700,
        fontSize: '1rem',
        letterSpacing: '0.04em',
        color: partner.available ? 'text.primary' : 'text.secondary',
      }}
    >
      {partner.monogram}
    </Box>
  );
}

export default function ConnectPage() {
  const { activeAccount } = usePlatform();
  const isBusiness = activeAccount?.type.toLowerCase() === 'business';
  const businessWallets = useBusinessWallets();

  const statusFor = (partner: ConnectPartner): PartnerStatus | null => {
    if (!partner.available) {
      return COMING_SOON;
    }
    if (partner.id === 'n3xt' && isBusiness) {
      return n3xtStatus(businessWallets);
    }
    return null;
  };

  return (
    <Stack spacing={3}>
      <PageHeader
        title="Connect"
        subtitle="Partners that run their own onboarding. Each partner reviews your business directly."
      />
      <Callout tone="info">
        Rheza company verification stays with Rheza. Partners do not receive or rely on it, and approval
        by a partner does not change your Rheza account status.
      </Callout>
      {!isBusiness ? (
        <Callout tone="locked">Switch to a business account to connect partners to a workspace.</Callout>
      ) : null}
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
          gap: 2,
        }}
      >
        {CONNECT_PARTNERS.map((partner) => {
          const status = statusFor(partner);
          return (
            <CatalogCard
              key={partner.id}
              preview={<PartnerMark partner={partner} />}
              title={partner.name}
              body={partner.description}
              meta={
                <Stack spacing={0.75}>
                  <Typography color="text.secondary" sx={{ fontSize: '0.8rem', fontWeight: 600 }}>
                    {partner.role}
                  </Typography>
                  {status ? (
                    <Chip size="small" label={status.label} color={status.color} sx={{ alignSelf: 'flex-start' }} />
                  ) : null}
                </Stack>
              }
              action={
                partner.applicationUrl && partner.available && status?.label !== 'Linked' ? (
                  <Button
                    variant="contained"
                    component="a"
                    href={partner.applicationUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    disabled={!isBusiness}
                    endIcon={<ExternalLink size={16} strokeWidth={1.5} aria-hidden />}
                  >
                    Apply with {partner.name}
                  </Button>
                ) : null
              }
            />
          );
        })}
      </Box>
    </Stack>
  );
}
