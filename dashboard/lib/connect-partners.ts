export type ConnectPartnerId = 'n3xt' | 'lending_pool' | 'lydiam';

export interface ConnectPartner {
  id: ConnectPartnerId;
  name: string;
  /** Shown until official partner logo assets are supplied. */
  monogram: string;
  role: string;
  description: string;
  /** Partner-hosted onboarding. Null when the partner has not published one to Rheza. */
  applicationUrl: string | null;
  available: boolean;
}

/**
 * Each partner runs its own onboarding and approval. Rheza's company verification
 * is not shared with or accepted by these partners.
 */
export const CONNECT_PARTNERS: readonly ConnectPartner[] = [
  {
    id: 'n3xt',
    name: 'N3XT',
    monogram: 'N3',
    role: 'US business account and USD ramp',
    description:
      'Hold and send USD through a US business account, and move between USD and NDD. Apply on N3XT. Once N3XT approves you, Rheza links your N3XT business to this workspace.',
    applicationUrl: 'https://n3xt.io/application',
    available: true,
  },
  {
    id: 'lending_pool',
    name: 'Trade finance pool',
    monogram: 'TP',
    role: 'Borrow capital for a trade',
    description:
      'Borrow from the pool straight into a trade vault. The pool partner and its onboarding are still being finalised.',
    applicationUrl: null,
    available: false,
  },
  {
    id: 'lydiam',
    name: 'Lydiam',
    monogram: 'LY',
    role: 'International accounts and FX',
    description:
      'Named international accounts and currency conversion for cross-border payments. Lydiam onboarding is not open from Rheza yet.',
    applicationUrl: null,
    available: false,
  },
];
