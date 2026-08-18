'use client';

import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import {
  Alert,
  Box,
  Card,
  CardContent,
  Chip,
  IconButton,
  Snackbar,
  Stack,
  Typography,
} from '@mui/material';
import { useEffect, useState } from 'react';

import { ConnectBankButton } from '@/components/native/ConnectBankButton';
import { PendingBusinessPanel } from '@/components/native/PendingBusinessPanel';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { copyText, listPlatformBankLinks, type PlatformBankLink } from '@/lib/platformApi';

export default function CashPage() {
  const { token, session, activeAccount, refresh } = usePlatform();
  const [links, setLinks] = useState<PlatformBankLink[]>([]);
  const [copied, setCopied] = useState(false);
  const named = session?.named_account ?? null;

  const loadLinks = async () => {
    if (!token || !activeAccount) {
      return;
    }
    const result = await listPlatformBankLinks(token, activeAccount.account_id);
    setLinks(result.bank_links);
  };

  useEffect(() => {
    void loadLinks();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, activeAccount?.account_id]);

  const copy = async (value: string) => {
    await copyText(value);
    setCopied(true);
  };

  return (
    <Stack spacing={3}>
      <PendingBusinessPanel />
      <Card>
        <CardContent>
          <Typography variant="h6">Your Echo USD account</Typography>
          {named ? (
            <Stack spacing={1.5} sx={{ mt: 2 }}>
              <DetailRow
                label="Beneficiary"
                value={activeAccount?.display_name ?? 'Echo account'}
                onCopy={() => void copy(activeAccount?.display_name ?? '')}
              />
              <DetailRow
                label="Account / IBAN"
                value={named.account_identifier}
                onCopy={() => void copy(named.account_identifier)}
              />
              <DetailRow label="Currency" value={named.currency} />
              <DetailRow label="Status" value={named.status} />
              <Alert severity="warning">
                Include the account reference when you pay in. Missing it can delay or lose the
                deposit.
              </Alert>
            </Stack>
          ) : (
            <Typography color="text.secondary" sx={{ mt: 2 }}>
              USD account opens when you add money. You can still connect a payout bank below.
            </Typography>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
            <Typography variant="h6">Linked banks</Typography>
            {token ? (
              <ConnectBankButton
                token={token}
                onLinked={() => {
                  void refresh();
                  void loadLinks();
                }}
              />
            ) : null}
          </Stack>
          {links.length === 0 ? (
            <Typography color="text.secondary">
              No bank connected. You can still receive on your Echo account details.
            </Typography>
          ) : (
            <Stack spacing={1.5}>
              {links.map((link) => (
                <Box
                  key={link.id}
                  sx={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    px: 2,
                    py: 1.5,
                    borderRadius: 2,
                    bgcolor: 'background.paperElevation',
                  }}
                >
                  <Box>
                    <Typography sx={{ fontWeight: 700 }}>
                      {link.institution_name ?? 'Linked bank'}
                    </Typography>
                    <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
                      {link.masked_account_number ?? '••••'} · {link.provider}
                    </Typography>
                  </Box>
                  <Chip size="small" label={link.status} color="success" />
                </Box>
              ))}
            </Stack>
          )}
        </CardContent>
      </Card>
      <Snackbar
        open={copied}
        autoHideDuration={1800}
        onClose={() => setCopied(false)}
        message="Copied"
      />
    </Stack>
  );
}

function DetailRow({
  label,
  value,
  onCopy,
}: {
  label: string;
  value: string;
  onCopy?: () => void;
}) {
  return (
    <Stack direction="row" justifyContent="space-between" alignItems="center">
      <Box>
        <Typography color="text.secondary" sx={{ fontSize: '0.75rem' }}>
          {label}
        </Typography>
        <Typography sx={{ fontFamily: label.includes('IBAN') ? 'ui-monospace, monospace' : 'inherit' }}>
          {value}
        </Typography>
      </Box>
      {onCopy ? (
        <IconButton onClick={onCopy} size="small" aria-label={`Copy ${label}`}>
          <ContentCopyIcon fontSize="small" />
        </IconButton>
      ) : null}
    </Stack>
  );
}
