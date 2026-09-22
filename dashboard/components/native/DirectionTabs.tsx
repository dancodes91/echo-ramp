'use client';

import { Tab, Tabs } from '@mui/material';

export function DirectionTabs({
  value,
  onChange,
}: {
  value: 'onramp' | 'offramp';
  onChange: (value: 'onramp' | 'offramp') => void;
}) {
  return (
    <Tabs
      value={value}
      onChange={(_, next: 'onramp' | 'offramp') => onChange(next)}
      sx={{
        minHeight: 44,
        borderBottom: '1px solid',
        borderColor: 'divider',
        mb: 0.5,
      }}
    >
      <Tab value="onramp" label="Add money" />
      <Tab value="offramp" label="Cash out" />
    </Tabs>
  );
}
