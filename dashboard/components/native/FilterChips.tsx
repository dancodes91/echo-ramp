'use client';

import { Chip, Stack } from '@mui/material';

export function FilterChips<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T | null;
  options: Array<{ id: T; label: string }>;
  onChange: (id: T) => void;
}) {
  return (
    <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
      {options.map((option) => {
        const selected = option.id === value;
        return (
          <Chip
            key={option.id}
            label={option.label}
            onClick={() => onChange(option.id)}
            color={selected ? 'primary' : 'default'}
            variant={selected ? 'filled' : 'outlined'}
          />
        );
      })}
    </Stack>
  );
}
