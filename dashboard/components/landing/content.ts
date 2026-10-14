import { SETTLEMENT_SENTENCE } from '@/lib/portal-language';

export const cta = {
  openAccount: { href: '/platform/business/apply', label: 'Open account' },
  signIn: { href: '/platform', label: 'Sign in' },
} as const;

export const navLinks = [
  { href: '#product', label: 'Product' },
  { href: '#regions', label: 'Regions' },
  { href: '#security', label: 'Security' },
  { href: '#faq', label: 'FAQ' },
] as const;

export const hero = {
  eyebrow: 'Business accounts',
  headline: 'One account for every way your business moves money.',
  subline:
    'Add money, pay, and cash out from one USD balance. Owners and admins approve every payment. Rheza never holds the money.',
  previewLabel: 'Account preview',
  availableLabel: 'Available',
  /** Palette-sheet sample. A design figure, not a live balance. */
  sampleTarget: 1_240_000,
  sampleFraction: '.00',
  sampleCurrency: 'USD',
  activity: [
    { title: 'Paid supplier', detail: 'Brazil', tone: 'out' as const },
    { title: 'Added money', detail: 'United States', tone: 'in' as const },
    { title: 'Cash out to bank', detail: 'In your name', tone: 'out' as const },
  ],
};

export const capabilities = [
  {
    id: 'usd',
    title: 'USD balance',
    body: 'One available balance for the business, shown in US dollars.',
  },
  {
    id: 'regions',
    title: 'Four regions',
    body: 'Pay and collect in the United States, Brazil, India, and Africa.',
  },
  {
    id: 'approvals',
    title: 'Owner approvals',
    body: 'Owners and admins approve before money moves.',
  },
  {
    id: 'keys',
    title: 'You hold the keys',
    body: 'Rheza never holds your money.',
  },
] as const;

export const story = {
  eyebrow: 'Product',
  title: 'Add, pay, and cash out without switching tools.',
  lede: 'The same account covers the payment, the approval, and the record.',
};

export const chapters = [
  {
    id: 'add',
    kicker: '01  Add money',
    title: 'Bring funds in by card or bank.',
    body: 'In the United States, add money by card or a standing bank transfer. Other regions open after verification.',
    amount: '25,000.00',
    meta: 'Card or bank',
    status: 'Amount',
  },
  {
    id: 'pay',
    kicker: '02  Pay',
    title: 'Send it once the right people approve.',
    body: 'Pay a supplier, or another Rheza account. Nothing leaves until the required owners and admins approve.',
    amount: '25,000.00',
    meta: 'Supplier · Brazil',
    status: 'Waiting for approval',
  },
  {
    id: 'cash',
    kicker: '03  Cash out',
    title: 'Return it to a bank in your name.',
    body: 'Cash out after you approve the payment. The account keeps the record.',
    amount: '25,000.00',
    meta: 'Bank payout',
    status: 'Confirmed',
  },
] as const;

export const mapSize = { width: 760, height: 380 };

export const availabilityNote = 'Availability depends on verification.';

export const regions = [
  {
    id: 'us',
    name: 'United States',
    method: 'Card or bank',
    detail: 'Add money by card or bank transfer. Cash out to a bank account in your name.',
    x: 150,
    y: 118,
  },
  {
    id: 'br',
    name: 'Brazil',
    method: 'PIX',
    detail: 'Add money and cash out with PIX.',
    x: 214,
    y: 268,
  },
  {
    id: 'af',
    name: 'Africa',
    method: 'Mobile money and bank',
    detail: 'Collect and pay out through mobile money or a bank account.',
    x: 412,
    y: 214,
  },
  {
    id: 'in',
    name: 'India',
    method: 'UPI or bank',
    detail: 'Add money by UPI or bank transfer. Cash out to a bank account.',
    x: 558,
    y: 198,
  },
] as const;

export const regionSection = {
  eyebrow: 'Regions',
  title: 'Pay where the business actually works.',
  lede: 'Four regions from one account. Each one opens only after that region is verified.',
};

export const security = {
  eyebrow: 'Security',
  title: 'Money moves only after the business is cleared.',
  points: [
    {
      title: 'Approvals',
      body: 'Owners and admins approve payments. A payment does not go out on one person’s say-so.',
    },
    {
      title: 'Identity',
      body: 'The people who run the business confirm who they are before the account can move money.',
    },
    {
      title: 'Sanctions',
      body: 'Every business is screened against sanctions before money can move.',
    },
    {
      title: 'Custody',
      body: 'Rheza never holds your money.',
    },
  ],
};

export const stepsSection = {
  eyebrow: 'Open an account',
  title: 'Three steps, then the account is ready to use.',
};

export const steps = [
  {
    n: '01',
    title: 'Tell us about your business',
    body: 'The company, the people who own it, and the person who controls it.',
  },
  {
    n: '02',
    title: 'Verify identity',
    body: 'Those people confirm who they are. We review the application before anything moves.',
  },
  {
    n: '03',
    title: 'Start moving money',
    body: 'Add money, pay, and cash out from the same USD balance.',
  },
] as const;

export const faqSection = {
  eyebrow: 'Questions',
  title: 'Straight answers before you apply.',
};

export const faq = [
  {
    id: 'custody',
    q: 'Does Rheza hold my money?',
    a: 'No. Rheza never holds your money. You approve payments, and the account stays in your control.',
  },
  {
    id: 'countries',
    q: 'Which countries can I pay?',
    a: `United States, Brazil, India, and Africa. ${availabilityNote}`,
  },
  {
    id: 'apply',
    q: 'What do I need to apply?',
    a: 'Business details, the individuals who own or control the business, and an identity check. The account cannot move money until that review is done.',
  },
  {
    id: 'approve',
    q: 'Who has to approve a payment?',
    a: 'Owners and admins. A payment does not go out until the required approvals are in.',
  },
  {
    id: 'add',
    q: 'How do I add money?',
    a: 'By card or bank in the United States. Brazil, India, and Africa use their own local methods, and each one depends on verification.',
  },
  {
    id: 'cash',
    q: 'How do I cash out?',
    a: 'To a bank account in your name, after you approve the payment. Local cash-out follows the rules of that region.',
  },
  {
    id: 'settlement',
    q: 'How does settlement work?',
    a: SETTLEMENT_SENTENCE,
  },
  {
    id: 'screening',
    q: 'Is every business screened?',
    a: 'Yes. Sanctions screening runs before the account can move money. If screening is unavailable, the account stays blocked.',
  },
] as const;

export const finalCta = {
  title: 'Open the account. Keep the control.',
  body: 'Apply with the business details. We review identity and sanctions before the first payment.',
};

/**
 * Placeholder for Sam. Replace before launch. Do not treat this as published legal copy.
 */
export const legalPlaceholder =
  'Placeholder for Sam: Rheza is a technology company, not a bank. Payment services are provided by regulated partners. Terms and Privacy pages are not published yet.';

export const footerColumns = [
  {
    title: 'Product',
    links: navLinks.map((link) => ({ label: link.label, href: link.href })),
  },
  {
    title: 'Company',
    links: [
      { label: cta.openAccount.label, href: cta.openAccount.href },
      { label: cta.signIn.label, href: cta.signIn.href },
    ],
  },
  {
    title: 'Legal',
    links: [
      { label: 'Terms', href: '#legal' },
      { label: 'Privacy', href: '#legal' },
    ],
  },
] as const;
