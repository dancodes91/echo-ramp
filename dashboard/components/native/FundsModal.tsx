'use client';

import AccountBalanceIcon from '@mui/icons-material/AccountBalance';
import AccountBalanceWalletIcon from '@mui/icons-material/AccountBalanceWallet';
import CloseIcon from '@mui/icons-material/Close';
import PaymentsIcon from '@mui/icons-material/Payments';
import SendIcon from '@mui/icons-material/Send';
import {
  Box,
  Button,
  Dialog,
  IconButton,
  Snackbar,
  Stack,
  Typography,
} from '@mui/material';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';

import { usePlatform } from '@/components/platform/PlatformProvider';
import { copyText, shortAddress } from '@/lib/platformApi';
import { preferAccountWallet } from '@/lib/wallets';

import { ConnectBankButton } from './ConnectBankButton';
import { useNativeUi } from './NativeUiContext';

const TILES = [
  { id: 'receive' as const, label: 'Receive', icon: AccountBalanceWalletIcon },
  { id: 'send' as const, label: 'Send', icon: SendIcon },
  { id: 'add-money' as const, label: 'Add money', icon: PaymentsIcon },
  { id: 'cash-out' as const, label: 'Cash out', icon: PaymentsIcon },
  { id: 'connect-bank' as const, label: 'Connect bank', icon: AccountBalanceIcon },
];

const FUNDS_TITLES: Record<string, string> = {
  selection: 'Choose an action',
  receive: 'Receive',
  send: 'Send',
  'add-money': 'Add money',
  'cash-out': 'Cash out',
  'connect-bank': 'Connect bank',
};

export function FundsModal() {
  const { fundsOpen, fundsView, closeFunds, openFunds, openAddMoney, openCashOut } = useNativeUi();
  const { session, capabilities, can, refresh, token } = usePlatform();
  const canTransfer = can('wallet.transfer');
  const canSetUpPayments = can('setup.fiat_provider');
  const canAddMoney = capabilities?.providers.some((provider) => provider.actions.fiat_in?.allowed) ?? false;
  const canCashOut = capabilities?.providers.some((provider) => provider.actions.fiat_out?.allowed) ?? false;
  const router = useRouter();
  const [copied, setCopied] = useState(false);

  const named = session?.named_account ?? null;
  const wallet = preferAccountWallet(session?.wallets ?? []);

  const copy = async (value: string) => {
    await copyText(value);
    setCopied(true);
  };

  return (
    <>
      <Dialog open={fundsOpen} onClose={closeFunds} maxWidth="md" fullWidth>
        <Box sx={{ p: 2.75, minHeight: 280 }}>
          <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
            <Typography variant="h6">{FUNDS_TITLES[fundsView] ?? 'Funds'}</Typography>
            <IconButton onClick={closeFunds} size="small">
              <CloseIcon />
            </IconButton>
          </Stack>

          {fundsView === 'selection' ? (
            <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5 }}>
              {TILES.map((tile) => {
                const Icon = tile.icon;
                const disabled =
                  (tile.id === 'send' && !canTransfer) ||
                  (tile.id === 'add-money' && !canAddMoney) ||
                  (tile.id === 'cash-out' && !canCashOut) ||
                  (tile.id === 'connect-bank' && !canSetUpPayments);
                return (
                  <Box
                    key={tile.id}
                    component="button"
                    disabled={disabled}
                    onClick={() => {
                      if (tile.id === 'send') {
                        closeFunds();
                        router.push('/platform/move');
                        return;
                      }
                      if (tile.id === 'add-money') {
                        closeFunds();
                        openAddMoney();
                        return;
                      }
                      if (tile.id === 'cash-out') {
                        closeFunds();
                        openCashOut();
                        return;
                      }
                      openFunds(tile.id);
                    }}
                    sx={{
                      border: '1px solid',
                      borderColor: 'divider',
                      borderRadius: 2,
                      bgcolor: 'transparent',
                      color: 'text.secondary',
                      py: 3,
                      cursor: disabled ? 'not-allowed' : 'pointer',
                      opacity: disabled ? 0.45 : 1,
                      '&:hover': disabled
                        ? undefined
                        : { color: 'text.primary', borderColor: 'divider', bgcolor: 'action.hover' },
                    }}
                  >
                    <Icon />
                    <Typography sx={{ mt: 1, fontWeight: 700 }}>{tile.label}</Typography>
                    {disabled ? (
                      <Typography sx={{ fontSize: '0.7rem' }}>View only</Typography>
                    ) : null}
                  </Box>
                );
              })}
            </Box>
          ) : null}

          {fundsView === 'receive' ? (
            <Stack spacing={2}>
              {named ? (
                <Box>
                  <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
                    Rheza USD · {named.available_balance != null ? `${named.available_balance} ${named.currency}` : named.currency}
                  </Typography>
                  <Typography sx={{ fontFamily: 'ui-monospace, monospace', fontWeight: 700 }}>
                    {named.account_identifier}
                  </Typography>
                  {named.payment_reference ? (
                    <Typography color="text.secondary" sx={{ fontSize: '0.75rem', mt: 0.5 }}>
                      Ref · {named.payment_reference}
                    </Typography>
                  ) : null}
                  <Stack direction="row" spacing={1} sx={{ mt: 1 }} flexWrap="wrap" useFlexGap>
                    <Button variant="outlined" size="small" onClick={() => void copy(named.account_identifier)}>
                      Copy account
                    </Button>
                    {named.payment_reference ? (
                      <Button
                        variant="outlined"
                        size="small"
                        onClick={() => void copy(named.payment_reference!)}
                      >
                        Copy reference
                      </Button>
                    ) : null}
                  </Stack>
                </Box>
              ) : null}
              {wallet ? (
                <Box sx={{ textAlign: 'center' }}>
                  <Typography color="text.secondary" sx={{ fontSize: '0.8rem', mb: 1 }}>
                    Settlement reference
                  </Typography>
                  <QRCodeSVG value={wallet.address} size={140} includeMargin />
                  <Typography sx={{ mt: 1, fontFamily: 'ui-monospace, monospace' }}>
                    {shortAddress(wallet.address, 8)}
                  </Typography>
                  <Button variant="outlined" onClick={() => void copy(wallet.address)}>
                    Copy address
                  </Button>
                </Box>
              ) : null}
              {!named && !wallet ? (
                <Typography color="text.secondary">
                  A named account is not open yet. Finish account setup to share a settlement reference.
                </Typography>
              ) : null}
              <Button variant="text" onClick={() => openFunds('selection')}>
                Back
              </Button>
            </Stack>
          ) : null}

          {fundsView === 'connect-bank' ? (
            <Stack spacing={2}>
              <Typography color="text.secondary">
                Connect the bank you will use to send or receive fiat. You authorise each payment.
              </Typography>
              {token ? (
                <ConnectBankButton
                  token={token}
                  disabled={!canSetUpPayments}
                  onLinked={() => void refresh()}
                />
              ) : null}
              <Button variant="text" onClick={() => openFunds('selection')}>
                Back
              </Button>
            </Stack>
          ) : null}

          {fundsView === 'add-money' || fundsView === 'cash-out' ? (
            <Stack spacing={2}>
              <Typography color="text.secondary">
                Continue on the dedicated {fundsView === 'cash-out' ? 'cash out' : 'add money'} page
                so you can choose a payment method, follow the instructions, and keep a receipt.
              </Typography>
              <Button
                variant="contained"
                onClick={() => {
                  closeFunds();
                  if (fundsView === 'cash-out') {
                    openCashOut();
                  } else {
                    openAddMoney();
                  }
                }}
              >
                Continue
              </Button>
              <Button variant="text" onClick={() => openFunds('selection')}>
                Back
              </Button>
            </Stack>
          ) : null}
        </Box>
      </Dialog>
      <Snackbar
        open={copied}
        autoHideDuration={1800}
        onClose={() => setCopied(false)}
        message="Copied"
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      />
    </>
  );
}
