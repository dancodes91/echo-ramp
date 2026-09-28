'use client';

import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  MenuItem,
  Stack,
  Step,
  StepLabel,
  Stepper,
  TextField,
  Typography,
} from '@mui/material';
import { useEffect, useState } from 'react';

import { usePlatform } from '@/components/platform/PlatformProvider';
import { ConfirmMoneyDialog } from '@/components/system/ConfirmMoneyDialog';
import { LiveStatusChip } from '@/components/system/LiveStatusChip';
import { useToast } from '@/components/system/ToastProvider';
import { savePlatformKybPack } from '@/lib/platformApi';
import { queryKeys } from '@/lib/query/keys';
import { useKybPack } from '@/lib/query/hooks';
import { useQueryClient } from '@tanstack/react-query';

const STEPS = ['Business', 'Address', 'Parties', 'Intent', 'Documents', 'Review'] as const;

type Pack = {
  legalBusinessName?: string;
  businessTradeName?: string;
  businessRegistrationNumber?: string;
  countryOfRegistration?: string;
  taxIdNumber?: string;
  incorporationDate?: string;
  businessLegalForm?: string;
  industry?: string;
  registeredAddress?: {
    country?: string;
    city?: string;
    addressLine1?: string;
    addressLine2?: string;
    postcode?: string;
  };
  hasOperationalAddress?: 'yes' | 'no';
  directors?: Array<{ name: string; email: string; idNumber?: string }>;
  beneficialOwners?: Array<{ name: string; email: string; ownershipPercentage?: string }>;
  businessDocuments?: Array<{ type: string; fileName: string }>;
  contactEmail?: string;
  businessPhone?: string;
  businessWebsite?: string;
  businessActivityDescription?: string;
  intendedAccountUse?: string[];
  primarySourceOfFunds?: string;
  expectedMonthlyVolume?: string;
  typicalTransactionSize?: string;
  primaryCurrencies?: string[];
  primaryCounterpartyRegions?: string[];
  acceptTerms?: boolean;
};

const emptyParty = { name: '', email: '' };
const emptyAddress = { country: '', city: '', addressLine1: '', addressLine2: '', postcode: '' };

function asPack(raw: Record<string, unknown> | undefined): Pack {
  return (raw ?? {}) as Pack;
}

export function EchoKybPackCard({ embedded = false }: { embedded?: boolean }) {
  const { token, activeAccount } = usePlatform();
  const toast = useToast();
  const queryClient = useQueryClient();
  const packQuery = useKybPack();
  const [step, setStep] = useState(0);
  const [pack, setPack] = useState<Pack>({
    registeredAddress: { ...emptyAddress },
    directors: [{ ...emptyParty }],
    beneficialOwners: [{ ...emptyParty }],
    businessDocuments: [{ type: 'article_of_incorporation', fileName: '' }],
    hasOperationalAddress: 'no',
    acceptTerms: false,
  });
  const [busy, setBusy] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);

  useEffect(() => {
    if (!packQuery.data) {
      return;
    }
    const next = asPack(packQuery.data.pack);
    setPack({
      ...next,
      registeredAddress: { ...emptyAddress, ...next.registeredAddress },
      directors: next.directors?.length ? next.directors : [{ ...emptyParty }],
      beneficialOwners: next.beneficialOwners?.length ? next.beneficialOwners : [{ ...emptyParty }],
      businessDocuments: next.businessDocuments?.length
        ? next.businessDocuments
        : [{ type: 'article_of_incorporation', fileName: '' }],
    });
  }, [packQuery.data]);

  const patch = (partial: Pack) => setPack((current) => ({ ...current, ...partial }));

  const persist = async (submit: boolean) => {
    if (!token || !activeAccount) {
      return;
    }
    setBusy(true);
    try {
      await savePlatformKybPack(token, activeAccount.account_id, { pack, submit });
      await queryClient.invalidateQueries({ queryKey: queryKeys.kybPack(activeAccount.account_id) });
      toast.success(submit ? 'KYB pack submitted' : 'Draft saved');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save KYB pack');
    } finally {
      setBusy(false);
    }
  };

  const form = (
        <Stack spacing={2}>
          {embedded ? null : (
            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Typography variant="h6">Rheza business pack</Typography>
              <LiveStatusChip status={packQuery.data?.status ?? 'draft'} />
            </Stack>
          )}
          {embedded ? null : (
            <Alert severity="info">
              Complete once here. Each rail still has to accept you. Pending on one rail does not
              block another. Honeycoin has no end-user KYC API. Avenia and OnMeta still run their
              hosted checks; we only prefill or import where those APIs exist.
            </Alert>
          )}
          <Stepper activeStep={step} alternativeLabel>
            {STEPS.map((label) => (
              <Step key={label}>
                <StepLabel>{label}</StepLabel>
              </Step>
            ))}
          </Stepper>
          {step === 0 ? (
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
                gap: 2,
              }}
            >
              <TextField
                label="Legal business name"
                value={pack.legalBusinessName ?? ''}
                onChange={(event) => patch({ legalBusinessName: event.target.value })}
              />
              <TextField
                label="Trade name"
                value={pack.businessTradeName ?? ''}
                onChange={(event) => patch({ businessTradeName: event.target.value })}
              />
              <TextField
                label="Registration number"
                value={pack.businessRegistrationNumber ?? ''}
                onChange={(event) => patch({ businessRegistrationNumber: event.target.value })}
              />
              <TextField
                label="Country of registration"
                value={pack.countryOfRegistration ?? ''}
                onChange={(event) => patch({ countryOfRegistration: event.target.value })}
              />
              <TextField
                label="Tax ID"
                value={pack.taxIdNumber ?? ''}
                onChange={(event) => patch({ taxIdNumber: event.target.value })}
              />
              <TextField
                label="Contact email"
                type="email"
                value={pack.contactEmail ?? ''}
                onChange={(event) => patch({ contactEmail: event.target.value })}
                helperText="Used to prefill OnMeta and Privy/Bridge when those rails need an email."
              />
            </Box>
          ) : null}
          {step === 1 ? (
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
                gap: 2,
              }}
            >
              <TextField
                label="Address line 1"
                value={pack.registeredAddress?.addressLine1 ?? ''}
                onChange={(event) =>
                  patch({
                    registeredAddress: { ...pack.registeredAddress, addressLine1: event.target.value },
                  })
                }
              />
              <TextField
                label="City"
                value={pack.registeredAddress?.city ?? ''}
                onChange={(event) =>
                  patch({ registeredAddress: { ...pack.registeredAddress, city: event.target.value } })
                }
              />
              <TextField
                label="Postcode"
                value={pack.registeredAddress?.postcode ?? ''}
                onChange={(event) =>
                  patch({
                    registeredAddress: { ...pack.registeredAddress, postcode: event.target.value },
                  })
                }
              />
              <TextField
                label="Country"
                value={pack.registeredAddress?.country ?? ''}
                onChange={(event) =>
                  patch({
                    registeredAddress: { ...pack.registeredAddress, country: event.target.value },
                  })
                }
              />
            </Box>
          ) : null}
          {step === 2 ? (
            <Stack spacing={1.5}>
              <Typography variant="subtitle2">Director</Typography>
              <TextField
                label="Name"
                value={pack.directors?.[0]?.name ?? ''}
                onChange={(event) =>
                  patch({
                    directors: [{ ...(pack.directors?.[0] ?? emptyParty), name: event.target.value }],
                  })
                }
              />
              <TextField
                label="Email"
                value={pack.directors?.[0]?.email ?? ''}
                onChange={(event) =>
                  patch({
                    directors: [{ ...(pack.directors?.[0] ?? emptyParty), email: event.target.value }],
                  })
                }
              />
              <Typography variant="subtitle2">Beneficial owner</Typography>
              <TextField
                label="Name"
                value={pack.beneficialOwners?.[0]?.name ?? ''}
                onChange={(event) =>
                  patch({
                    beneficialOwners: [
                      { ...(pack.beneficialOwners?.[0] ?? emptyParty), name: event.target.value },
                    ],
                  })
                }
              />
              <TextField
                label="Email"
                value={pack.beneficialOwners?.[0]?.email ?? ''}
                onChange={(event) =>
                  patch({
                    beneficialOwners: [
                      { ...(pack.beneficialOwners?.[0] ?? emptyParty), email: event.target.value },
                    ],
                  })
                }
              />
              <TextField
                label="Ownership %"
                value={pack.beneficialOwners?.[0]?.ownershipPercentage ?? ''}
                onChange={(event) =>
                  patch({
                    beneficialOwners: [
                      {
                        ...(pack.beneficialOwners?.[0] ?? emptyParty),
                        ownershipPercentage: event.target.value,
                      },
                    ],
                  })
                }
              />
            </Stack>
          ) : null}
          {step === 3 ? (
            <Stack spacing={1.5}>
              <TextField
                label="Business activity"
                multiline
                minRows={3}
                value={pack.businessActivityDescription ?? ''}
                onChange={(event) => patch({ businessActivityDescription: event.target.value })}
              />
              <TextField
                select
                label="Expected monthly volume"
                value={pack.expectedMonthlyVolume ?? ''}
                onChange={(event) => patch({ expectedMonthlyVolume: event.target.value })}
              >
                {['under_50k', '50k_250k', '250k_1m', '1m_10m', 'over_10m'].map((item) => (
                  <MenuItem key={item} value={item}>
                    {item}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                label="Primary currencies (comma separated)"
                value={(pack.primaryCurrencies ?? []).join(', ')}
                onChange={(event) =>
                  patch({
                    primaryCurrencies: event.target.value
                      .split(',')
                      .map((item) => item.trim())
                      .filter(Boolean),
                  })
                }
              />
            </Stack>
          ) : null}
          {step === 4 ? (
            <Stack spacing={1.5}>
              <Alert severity="info">
                Store document references only (type + file name). Rheza does not upload files in
                this cut.
              </Alert>
              <TextField
                label="Document type"
                value={pack.businessDocuments?.[0]?.type ?? ''}
                onChange={(event) =>
                  patch({
                    businessDocuments: [
                      {
                        type: event.target.value,
                        fileName: pack.businessDocuments?.[0]?.fileName ?? '',
                      },
                    ],
                  })
                }
              />
              <TextField
                label="File name"
                value={pack.businessDocuments?.[0]?.fileName ?? ''}
                onChange={(event) =>
                  patch({
                    businessDocuments: [
                      {
                        type: pack.businessDocuments?.[0]?.type ?? 'article_of_incorporation',
                        fileName: event.target.value,
                      },
                    ],
                  })
                }
              />
            </Stack>
          ) : null}
          {step === 5 ? (
            <Stack spacing={1.5}>
              <Typography sx={{ fontSize: '0.9rem' }}>
                {pack.legalBusinessName || 'Unnamed business'} · {pack.countryOfRegistration || '—'} ·{' '}
                {pack.contactEmail || 'no email'}
              </Typography>
              <Button
                variant={pack.acceptTerms ? 'contained' : 'outlined'}
                onClick={() => patch({ acceptTerms: !pack.acceptTerms })}
              >
                {pack.acceptTerms ? 'Terms accepted' : 'Accept terms to submit'}
              </Button>
            </Stack>
          ) : null}
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            <Button disabled={step === 0 || busy} onClick={() => setStep((current) => current - 1)}>
              Back
            </Button>
            {step < STEPS.length - 1 ? (
              <Button variant="contained" disabled={busy} onClick={() => setStep((current) => current + 1)}>
                Next
              </Button>
            ) : (
              <Button
                variant="contained"
                disabled={busy || !pack.acceptTerms}
                onClick={() => setConfirmSubmit(true)}
              >
                Submit pack
              </Button>
            )}
            <Button variant="text" disabled={busy} onClick={() => void persist(false)}>
              Save draft
            </Button>
          </Stack>
          <ConfirmMoneyDialog
            open={confirmSubmit}
            busy={busy}
            title="Submit business pack"
            description="This saves the Rheza pack for this account. It is not a payment."
            confirmLabel="Submit pack"
            rows={[
              { label: 'Business', value: pack.legalBusinessName || 'Unnamed business' },
              { label: 'Country', value: pack.countryOfRegistration || '—' },
              { label: 'Email', value: pack.contactEmail || '—' },
            ]}
            onClose={() => setConfirmSubmit(false)}
            onConfirm={() => {
              setConfirmSubmit(false);
              void persist(true);
            }}
          />
        </Stack>
  );

  if (embedded) {
    return form;
  }

  return (
    <Card>
      <CardContent>{form}</CardContent>
    </Card>
  );
}
