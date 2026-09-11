'use client';

import { Step, StepLabel, Stepper } from '@mui/material';

const STEPS = ['Choose rail', 'Pay or send', 'Confirmation'] as const;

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
