/** Unpublished on purpose. Sam asked for dashes until rates are cleared. */
export const unpublishedRate = '—';

/** Set when Sam publishes an enquiry address. Until then the forms do not send. */
export const contactEmail: string | null = null;

export const cta = {
  invitation: { href: '/membership', label: 'Accept your invitation' },
  signIn: { href: '/platform', label: 'Sign in' },
  memberSignIn: { href: '/platform', label: 'Already a member? Sign in' },
  how: { href: '/how-it-works', label: 'See how it works' },
  control: { href: '/how-it-works', label: 'How control works' },
  pricing: { href: '/pricing', label: 'See full pricing' },
  finance: { href: '/finance', label: 'See trade finance' },
  pool: { href: '/capital', label: 'How the pool works' },
} as const;

export const navLinks = [
  { href: '/settlement', label: 'Settlement' },
  { href: '/escrow', label: 'Escrow' },
  { href: '/finance', label: 'Trade finance' },
  { href: '/ramp', label: 'Ramp' },
  { href: '/membership', label: 'Membership' },
] as const;

export const footerColumns = [
  {
    title: 'Products',
    links: [
      { label: 'Settlement', href: '/settlement' },
      { label: 'Escrow', href: '/escrow' },
      { label: 'Trade finance', href: '/finance' },
      { label: 'Ramp', href: '/ramp' },
    ],
  },
  {
    title: 'Company',
    links: [
      { label: 'How it works', href: '/how-it-works' },
      { label: 'Pricing', href: '/pricing' },
      { label: 'Membership', href: '/membership' },
      { label: 'About', href: '/about' },
    ],
  },
  {
    title: 'For',
    links: [
      { label: 'Members', href: '/membership' },
      { label: 'Exchanges and brokers', href: '/ramp' },
      { label: 'Capital providers', href: '/capital' },
    ],
  },
  {
    title: 'Legal',
    links: [
      { label: 'Terms', href: '#legal' },
      { label: 'Privacy', href: '#legal' },
      { label: 'Cookies', href: '#legal' },
      { label: 'Risk disclosures', href: '#legal' },
    ],
  },
] as const;

export const tagline = 'Global. Owned. Transparent.';

export const legalNotice = [
  'Rheza is a company incorporated in the Isle of Man. Registration details to follow.',
  'Rheza is non-custodial: it holds no client funds, operates no omnibus account and holds no key that can move a member’s money.',
  'Named accounts, currency conversion and payout are provided by licensed third-party partners under their own authorisations.',
  'Trade finance is provided by a separate pool vehicle funded by depositors and administered by a third party, with credit approved independently of Rheza.',
  'Escrows are immutable contracts that no single party, Rheza included, can move.',
  'Nothing on this website is an offer to sell, or a solicitation of an offer to buy, any security, deposit or financial product.',
  'Services are available only to verified businesses, by invitation, and are not available in every jurisdiction.',
].join(' ');

/**
 * Currencies we intend to serve. None of these is a promise that the corridor
 * is live: each one opens only with its licensed partner.
 */
export const corridorNote =
  'Each currency is served only by the licensed partner for that corridor, and only once that partner is available to the member.';

export const corridors = [
  {
    id: 'majors',
    name: 'Majors',
    currencies: 'USD, EUR, GBP',
    trade: 'Settlement into the United States and Europe',
    coming: false,
  },
  {
    id: 'india',
    name: 'India',
    currencies: 'INR',
    trade: 'Steel exports into the United States',
    coming: false,
  },
  {
    id: 'africa',
    name: 'Africa',
    currencies: 'ZMW, NGN, GHS, KES, UGX, ZAR',
    trade: 'Copper, and the services around the large miners',
    coming: false,
  },
  {
    id: 'brazil',
    name: 'Brazil',
    currencies: 'BRL',
    trade: 'Commodity exports and local collections and payouts',
    coming: true,
  },
] as const;

export const currencyLine = 'USD · EUR · GBP · INR · ZMW · NGN · GHS · KES · UGX · ZAR · BRL (coming)';
