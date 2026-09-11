'use client';

import { TextField } from '@mui/material';
import { Controller, type Control, type FieldValues, type Path } from 'react-hook-form';

import { amountError, isValidAmount } from '@/lib/forms/amount';

export function AmountField({
  label,
  value,
  onChange,
  disabled,
  helperText,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  helperText?: string;
}) {
  const error = value.trim() === '' ? null : amountError(value);
  return (
    <TextField
      label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      size="small"
      disabled={disabled}
      error={Boolean(error)}
      helperText={error ?? helperText ?? 'Positive decimal, up to 6 fractional digits'}
    />
  );
}

export function AmountController<T extends FieldValues>({
  control,
  name,
  label,
}: {
  control: Control<T>;
  name: Path<T>;
  label: string;
}) {
  return (
    <Controller
      control={control}
      name={name}
      rules={{
        validate: (value) => {
          if (typeof value === 'string' && isValidAmount(value)) {
            return true;
          }
          return amountError(String(value ?? '')) ?? 'Enter a valid amount';
        },
      }}
      render={({ field, fieldState }) => (
        <TextField
          {...field}
          label={label}
          size="small"
          error={Boolean(fieldState.error)}
          helperText={fieldState.error?.message ?? 'Positive decimal, up to 6 fractional digits'}
        />
      )}
    />
  );
}
