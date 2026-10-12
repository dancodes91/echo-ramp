'use client';

import {
  Alert,
  Button,
  Card,
  CardContent,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
} from '@mui/material';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { Callout } from '@/components/native/Callout';
import { PageHeader } from '@/components/native/PageHeader';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { applyForBusiness } from '@/lib/platformApi';

const COUNTRIES = [
  { value: 'GBR', label: 'United Kingdom' },
  { value: 'USA', label: 'United States' },
  { value: 'IMN', label: 'Isle of Man (pending registry confirmation)' },
] as const;

export default function ApplyForBusinessPage() {
  const router = useRouter();
  const { token, capabilities, refresh, switchAccount } = usePlatform();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [legalName, setLegalName] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [country, setCountry] = useState<'GBR' | 'USA' | 'IMN'>('GBR');
  const [relationship, setRelationship] = useState<'representative' | 'director' | 'ubo'>('representative');
  const [activity, setActivity] = useState('');
  const [intendedUse, setIntendedUse] = useState('payments');
  const [sourceOfFunds, setSourceOfFunds] = useState('');
  const [expectedVolume, setExpectedVolume] = useState('');
  const [currencies, setCurrencies] = useState('USD,GBP');
  const [regions, setRegions] = useState('UK,US');

  const kycOk = capabilities?.eligibility.personal_identity_capture.status === 'approved';

  const submit = async () => {
    if (!token) {
      return;
    }
    if (!kycOk) {
      router.push('/platform/you');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const application = await applyForBusiness(token, {
        legal_name: legalName,
        registration_number: registrationNumber,
        country,
        applicant_relationship: relationship,
        activity,
        intended_use: intendedUse.split(',').map((value) => value.trim()).filter(Boolean),
        source_of_funds: sourceOfFunds,
        expected_volume: expectedVolume,
        currencies: currencies.split(',').map((value) => value.trim().toUpperCase()).filter(Boolean),
        regions: regions.split(',').map((value) => value.trim()).filter(Boolean),
      });
      await switchAccount(application.account_id);
      await refresh();
      router.push(`/platform/business/${application.account_id}/verify`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the business application');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack spacing={3}>
      <PageHeader
        title="Apply for Business"
        subtitle="Complete person verification, company verification, and the Rheza business pack. Payment providers approve their own fiat capabilities separately."
      />
      <Card>
        <CardContent>
          <Stack spacing={2}>
          {!kycOk ? (
            <Callout
              tone="warning"
              title="Person KYC first"
              action={
                <Button variant="outlined" onClick={() => router.push('/platform/you')}>
                  Verify
                </Button>
              }
            >
              Complete personal identity verification before applying for a business account.
            </Callout>
          ) : null}
          <TextField label="Legal name" value={legalName} onChange={(event) => setLegalName(event.target.value)} />
          <TextField
            label="Registration number / EIN"
            value={registrationNumber}
            onChange={(event) => setRegistrationNumber(event.target.value)}
          />
          <FormControl>
            <InputLabel id="kyb-country">Country of registration</InputLabel>
            <Select
              labelId="kyb-country"
              label="Country of registration"
              value={country}
              onChange={(event) => setCountry(event.target.value as 'GBR' | 'USA' | 'IMN')}
            >
              {COUNTRIES.map((item) => (
                <MenuItem key={item.value} value={item.value}>
                  {item.label}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <FormControl>
            <InputLabel id="kyb-relationship">Your relationship</InputLabel>
            <Select
              labelId="kyb-relationship"
              label="Your relationship"
              value={relationship}
              onChange={(event) =>
                setRelationship(event.target.value as 'representative' | 'director' | 'ubo')
              }
            >
              <MenuItem value="representative">Authorised representative</MenuItem>
              <MenuItem value="director">Director</MenuItem>
              <MenuItem value="ubo">Beneficial owner</MenuItem>
            </Select>
          </FormControl>
          <TextField label="Business activity" value={activity} onChange={(event) => setActivity(event.target.value)} />
          <TextField
            label="Intended use"
            helperText="Comma-separated, for example payments, treasury"
            value={intendedUse}
            onChange={(event) => setIntendedUse(event.target.value)}
          />
          <TextField
            label="Source of funds"
            value={sourceOfFunds}
            onChange={(event) => setSourceOfFunds(event.target.value)}
          />
          <TextField
            label="Expected monthly volume"
            value={expectedVolume}
            onChange={(event) => setExpectedVolume(event.target.value)}
          />
          <TextField
            label="Currencies"
            helperText="ISO codes, comma-separated"
            value={currencies}
            onChange={(event) => setCurrencies(event.target.value)}
          />
          <TextField
            label="Operating regions"
            value={regions}
            onChange={(event) => setRegions(event.target.value)}
          />
          {error ? <Alert severity="error">{error}</Alert> : null}
          <Button variant="contained" disabled={busy || !kycOk} onClick={() => void submit()}>
            Start application
          </Button>
        </Stack>
        </CardContent>
      </Card>
    </Stack>
  );
}
