'use client';

import { Step, StepLabel, Stepper } from '@mui/material';

const STEPS = ['Choose rail', 'Review details', 'Status'] as const;

export function MoneyFlowStepper({ activeStep }: { activeStep: 0 | 1 | 2 }) {
  return (
    <Stepper activeStep={activeStep} alternativeLabel sx={{ mb: 1 }}>
      {STEPS.map((label) => (
        <Step key={label}>
          <StepLabel>{label}</StepLabel>
        </Step>
      ))}
    </Stepper>
  );
}

export function moneyFlowStepFromOrder(status: string | null | undefined): 0 | 1 | 2 {
  if (!status) {
    return 1;
  }
  const value = status.toLowerCase();
  if (['confirmed', 'completed', 'settled', 'failed', 'rejected', 'cancelled', 'canceled', 'expired'].includes(value)) {
    return 2;
  }
  return 2;
}
