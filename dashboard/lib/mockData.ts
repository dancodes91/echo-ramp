export const MOCK_STATS = [
  { label: 'Volume (30d)', value: '$2.4M', hint: '+12% vs prior period' },
  { label: 'Sessions today', value: '148', hint: '93 completed' },
  { label: 'Completion rate', value: '91%', hint: 'Last 7 days' },
  { label: 'Active corridors', value: '3', hint: 'Off · On · W2W' },
];

export const MOCK_RECENT_ACTIVITY = [
  {
    id: 'evt_8f2a',
    event: 'order_filled',
    session: 'ses_4c4d377c',
    corridor: 'off_ramp',
    at: '2026-07-15T14:22:11Z',
  },
  {
    id: 'evt_71bc',
    event: 'transfer_completed',
    session: 'ses_a91e0021',
    corridor: 'wallet_to_wallet',
    at: '2026-07-15T13:58:40Z',
  },
  {
    id: 'evt_55d0',
    event: 'kyc_approved',
    session: 'ses_b01d8822',
    corridor: 'on_ramp',
    at: '2026-07-15T13:41:05Z',
  },
  {
    id: 'evt_33aa',
    event: 'session_created',
    session: 'ses_c77f1109',
    corridor: 'off_ramp',
    at: '2026-07-15T13:12:49Z',
  },
];

export const MOCK_SESSIONS = [
  {
    id: 'ses_4c4d377c-04f1-4c1a-949a',
    direction: 'off_ramp',
    amount: '1,000.00 USD',
    state: 'completed',
    created: '2026-07-15 10:12',
  },
  {
    id: 'ses_a91e0021-88ab-4d21-b441',
    direction: 'wallet_to_wallet',
    amount: '250.00 RLUSD',
    state: 'completed',
    created: '2026-07-15 09:58',
  },
  {
    id: 'ses_b01d8822-11ce-4f90-9102',
    direction: 'on_ramp',
    amount: '5,000.00 USD',
    state: 'compliance_pending',
    created: '2026-07-15 09:41',
  },
  {
    id: 'ses_c77f1109-22aa-4e10-8801',
    direction: 'off_ramp',
    amount: '750.00 USD',
    state: 'wallet_required',
    created: '2026-07-15 09:12',
  },
  {
    id: 'ses_d88e2210-33bb-4f20-9912',
    direction: 'on_ramp',
    amount: '2,500.00 USD',
    state: 'failed',
    created: '2026-07-14 18:04',
  },
];

export const MOCK_WEBHOOK_ENDPOINTS = [
  {
    url: 'https://api.partner.example/webhooks/echo',
    status: 'active',
    events: 'session.*, order.*',
    created: '2026-06-02',
  },
  {
    url: 'https://hooks.partner.example/ramp',
    status: 'paused',
    events: 'transfer.completed',
    created: '2026-05-18',
  },
];

export const MOCK_WEBHOOK_DELIVERIES = [
  {
    event: 'order_filled',
    status: 200,
    latency: '812ms',
    at: '2026-07-15 14:22:12',
  },
  {
    event: 'session_completed',
    status: 200,
    latency: '640ms',
    at: '2026-07-15 14:22:14',
  },
  {
    event: 'transfer_completed',
    status: 500,
    latency: '1.2s',
    at: '2026-07-15 13:58:41',
  },
  {
    event: 'kyc_approved',
    status: 200,
    latency: '410ms',
    at: '2026-07-15 13:41:06',
  },
];

export const MOCK_API_KEYS = [
  {
    label: 'Production primary',
    masked: 'echo_live_****8ada3f98',
    created: '2026-04-12',
    lastUsed: '2026-07-15 14:20',
  },
  {
    label: 'Sandbox CI',
    masked: 'echo_test_****b1412cd8',
    created: '2026-05-01',
    lastUsed: '2026-07-15 08:54',
  },
  {
    label: 'Local demo',
    masked: 'echo_dev_****local0001',
    created: '2026-07-01',
    lastUsed: 'Just now',
  },
];
