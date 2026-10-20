import { unpublishedRate } from './site';

export const howItWorks = {
  kicker: 'How it works',
  title: 'Rheza moves the deal. It never holds the money.',
  sub: 'Onboard once, and every product runs on accounts and keys that belong to you. Licensed partners perform every regulated step. Contracts with fixed rules do the rest.',
  onboard: {
    title: 'Onboard once',
    body: 'One verification of your business opens named accounts for the corridors its licensed partner serves, and a stablecoin wallet you control. A payment can become an escrow, an escrow can be financed, and the collection details on your invoices are the same ones that repay a financed deal. Nothing is set up twice.',
  },
  roles: {
    title: 'Who does what',
    columns: ['Party', 'Role', 'Holds your money?'],
    rows: [
      ['You', 'Hold your accounts and keys. Approve every payment.', 'Yes, in your own name'],
      [
        'Licensed rail partners',
        'Issue named accounts, convert currency, pay out.',
        'Only as your account provider, in your name',
      ],
      [
        'Escrow contracts',
        'Lock payment for a deal. Release on evidence.',
        'Yes, under fixed rules no single party can change',
      ],
      [
        'Lending pool',
        'Funds trade finance from depositors’ capital.',
        'Its own depositors’ capital only',
      ],
      ['Rheza', 'Quotes, routes, structures deals, keeps records, co-signs evidence.', 'No'],
    ],
  },
  commitments: {
    title: 'Control, written into the design.',
    items: [
      'No omnibus accounts. Every fiat account is in your name, owned by you in law and in operation. Rheza cannot instruct it.',
      'Your keys. Your stablecoin wallet is controlled by your own credentials. Rheza holds no key that can move your funds.',
      'Fixed contracts. Escrows have no owner, no admin key and no upgrade path.',
      'Independent evidence. Money releases on signatures from carriers, inspectors and counterparties. Rheza can never release money on its own signature.',
      'Nothing trapped. Every escrow and deal runs on clocks, and always ends in a release, a refund or a ruling.',
      'Audited and visible. Contracts are audited before launch, and every rate, fee and state is visible to both sides of a deal.',
    ],
  },
  compliance: {
    title: 'Regulated steps, performed by regulated firms.',
    body: 'Every member is verified before its accounts open. Account issuance, currency conversion and payout are performed by licensed partners under their own authorisations, in each corridor they serve. Because Rheza never holds client funds, there is no client-money pool sitting between you and your money.',
  },
  compare: {
    title: 'Old way, new way',
    rows: [
      ['A bank account per currency, opened country by country', 'Local details in each corridor a partner serves, from one onboarding'],
      ['One bank’s FX spread, rarely visible', 'Several providers quoted side by side'],
      ['Correspondent chains: days, fees deducted on the way', 'Stablecoin across the border: minutes, fiat only at each end'],
      ['Large transfers refused to unfamiliar destinations', 'Named-to-named accounts that clear'],
      ['An agent holds your money; you carry its insolvency risk', 'A contract holds it; no one can move it alone'],
      ['Funds frozen in a dispute, waiting for a court', 'A named arbiter rules; the contract executes'],
      ['One lender to produce, another for invoices', 'One facility, order to payment'],
      ['Status chased by email, reconciled by hand', 'Every state live in the app, reconciled automatically'],
    ],
  },
} as const;

export const pricing = {
  kicker: 'Pricing',
  title: 'Pay when value moves. See what we take.',
  sub: 'Per transaction, no subscription. Every quote shows the provider’s rate, partner fees and Rheza’s fee as one all-in cost, so the price you compare is the price you pay.',
  note: 'Rates are not published yet. Finance is cheapest when both sides of a trade are members and payment is already locked in escrow.',
  columns: ['Product', 'Rheza fee', 'Charged on'],
  rows: [
    ['Cross-border settlement', unpublishedRate, 'Payment amount, paid by payer, payee or split'],
    ['Escrow', unpublishedRate, 'Amount released to the supplier only'],
    ['Trade finance', unpublishedRate, 'Amount advanced, for its term. One fee, fixed at draw'],
    ['Ramp', unpublishedRate, 'Conversion amount, paid by client or platform'],
  ],
  never: [
    'Subscriptions or account fees',
    'A margin hidden inside the FX rate',
    'Refunded or lapsed escrows',
    'Arrangement or deal fees on top of the finance fee',
    'Yield on your balances: we never hold them',
    'Rebates from the providers we rank: a router paid by the providers it ranks is not choosing your best price',
  ],
} as const;

export const capital = {
  gate: 'This page is for professional and institutional investors.',
  confirm: 'Confirm',
  leave: 'Leave',
  kicker: 'For capital providers',
  title: 'Exposure to real, evidenced trade.',
  sub: 'Rheza members’ trade finance is funded by an independent lending pool. Every advance is tied to a specific shipment, checked against evidence before it draws, and visible in a published loan tape.',
  cta: 'Make an enquiry',
  structure: [
    {
      title: 'An independent pool',
      body: 'The pool is a separate vehicle, administered by a third-party fund administrator. Rheza holds no stake in it and earns nothing from its capital.',
    },
    {
      title: 'Credit approved independently',
      body: 'Debtors and members are approved, with limits, by credit protection providers or a named manager. Rheza originates and services deals. It does not approve credit.',
    },
    {
      title: 'Draws checked in code',
      body: 'Each advance draws only when the evidence its product requires, such as a purchase order or a carrier-issued bill of lading, is present and verified.',
    },
    {
      title: 'Rheza is paid last',
      body: 'Rheza’s margin sits behind the pool and credit protection in each deal’s payment order, and part of it is held back until the deal repays.',
    },
  ],
  protection: {
    title: 'Protection, in order',
    items: [
      'Member collateral. Members lock deposits against their own obligations, first loss on their own deals.',
      'Credit insurance. Policies placed through the insurance market on approved debtors.',
      'Reserve. A first-loss reserve funded from every deal.',
      'Senior depositors sit behind all three.',
    ],
  },
  liquidity: {
    title: 'Liquidity',
    body: 'A liquidity buffer is held in cash or same-day instruments. Capital not needed by members is lent on capped wholesale lines to other trade finance lenders, so the pool is not left idle while member lending grows.',
  },
  transparency: {
    title: 'Transparency',
    body: 'Positions are live on-chain. A monthly loan tape reports every deal, its status and its repayment. The book is visible, not described.',
  },
  enquiry: {
    title: 'Allocating to trade finance?',
    body: 'Tell us about your mandate and we’ll share the pool documentation under NDA.',
  },
  fields: ['Name', 'Organisation', 'Role', 'Investor type', 'Indicative allocation', 'Jurisdiction', 'Message'],
  investorTypes: ['Fund', 'Family office', 'Treasury', 'Platform', 'Other'],
  notice:
    'Nothing on this page is an offer to sell, or a solicitation of an offer to buy, any security, deposit or financial product. Participation in the pool is available only to eligible investors under the pool’s own documentation. Capital is at risk.',
} as const;

export const membership = {
  kicker: 'Membership',
  title: 'Invited by the businesses you already trade with.',
  sub: 'Rheza is a members’ network. Every member is sponsored by an existing member, and nobody is paid to bring anyone in.',
  why: {
    title: 'A network you can trade with.',
    body: 'When a member invites a counterparty, its own record stands behind the invitation. That keeps the network made of businesses that trade, pay and deliver. It is also why finance on Rheza costs less: credit extended inside a network of vouched-for counterparties is safer credit.',
  },
  serve: {
    title: 'Who we serve',
    items: [
      {
        title: 'Exporters and suppliers',
        body: 'Get paid faster, in the currency you need, without waiting on correspondent banks or handing your invoices to a factor.',
      },
      {
        title: 'Importers and buyers',
        body: 'See proof of shipment before money moves, and take longer terms without straining your suppliers.',
      },
      {
        title: 'Groups with several companies',
        body: 'Every entity’s balances, approvals and payments under one login, with no shared accounts.',
      },
    ],
    note: 'Rheza is built for recurring, six- and seven-figure trade: businesses with regular shipments and counterparties in at least one of our corridors.',
  },
  invite: {
    title: 'Bring your counterparties',
    body: 'Every supplier or buyer you invite unlocks escrow and lower-cost finance for both of you. You invite the businesses you already trade with. The closed-loop pricing pays for the invitation.',
  },
  accept: {
    title: 'Accept your invitation',
    steps: [
      'Open the link in your invitation.',
      'Verify your business and its owners.',
      'Your named accounts and wallet open for the corridors that partner serves, and for every product.',
      'Start with your first payment, escrow or draw.',
    ],
    note: 'No invitation? Ask a supplier or buyer who already uses Rheza. We don’t admit members directly.',
  },
} as const;

export const about = {
  kicker: 'About Rheza',
  title: 'Settle the world’s trade on rails that businesses own and control.',
  why: {
    title: 'Why we built Rheza',
    paragraphs: [
      'International trade still runs on institutions that each take hold of something: a bank holds the account, an agent holds the escrow, a factor holds the invoice. Every handover adds days, fees and a party whose failure becomes yours.',
      'The tools now exist to run the same steps without the handovers. Accounts can sit in the business’s own name in the corridors a licensed partner serves. Value can cross a border in minutes. A contract can hold payment under rules nobody can bend. Rheza puts those pieces together for the businesses that move real goods: copper out of Zambia, steel out of India, goods into the United States.',
    ],
  },
  principles: [
    {
      title: 'Global',
      body: 'One layer across the corridors where real trade happens, so a payment settles the same way wherever the counterparty sits.',
    },
    {
      title: 'Owned',
      body: 'Businesses hold their own keys and accounts. Rheza orchestrates the movement of value and never takes possession of it.',
    },
    {
      title: 'Transparent',
      body: 'Every rate, fee and settlement state is visible to both sides of a deal before any money moves. Trust is a property of the system, not a promise.',
    },
  ],
  company: {
    title: 'The company',
    body: 'Rheza is an Isle of Man company. It holds no client funds, operates no omnibus account and holds no key that can move a member’s money. Named accounts, currency conversion and payout are performed by licensed partners under their own authorisations.',
  },
  founder:
    'Rheza was founded by Sam Dorrer, who has spent his career across fintech, offshore financial services and compliance, and sits on the board of Digital Isle of Man.',
  contact: {
    title: 'Contact',
    members: 'Members: through the app.',
    platforms: 'Platforms and capital providers: enquiry address to follow.',
    press: 'Press: enquiry address to follow.',
  },
} as const;

export const faqPage = {
  kicker: 'Questions',
  title: 'Straight answers.',
  items: [
    {
      id: 'custody',
      q: 'Does Rheza hold my money?',
      a: 'No. Your fiat accounts are in your name at licensed partners, your wallet is controlled by your own keys, and escrowed funds sit in contracts no single party can move. Rheza holds no key that can move your funds.',
    },
    {
      id: 'partners',
      q: 'Who are the licensed partners?',
      a: 'Regulated account, conversion and payout providers in each corridor, each acting under its own authorisations. Names are not published on this site.',
    },
    {
      id: 'join',
      q: 'How do I join?',
      a: 'By invitation from an existing member, usually a supplier or buyer you already trade with. We don’t admit members directly.',
    },
    {
      id: 'stablecoin',
      q: 'Why stablecoin?',
      a: 'It is how value crosses the border in minutes rather than days. You pay and receive in fiat at each end. The stablecoin leg is the transport, not something you need to hold.',
    },
    {
      id: 'wallet',
      q: 'Do I need a crypto wallet or technical knowledge?',
      a: 'No. Your wallet is created when you onboard and is controlled by your own credentials, approved through the app like any other payment.',
    },
    {
      id: 'cost',
      q: 'What does it cost?',
      a: 'A fee per transaction, shown beside the provider’s rate before you confirm. No subscription and no account fees. Rates are not published yet.',
    },
    {
      id: 'dispute',
      q: 'What happens if there’s a dispute over an escrow?',
      a: 'The arbiter both sides named when the escrow was created reviews the evidence and signs a ruling to release, refund or split. The contract executes it directly.',
    },
    {
      id: 'silence',
      q: 'What if the other side goes silent?',
      a: 'Every escrow runs on deadlines. If a milestone isn’t evidenced or disputed in time, it releases or refunds automatically. Money is never trapped.',
    },
    {
      id: 'confidential',
      q: 'Will my buyer know I’ve financed an invoice?',
      a: 'Not with confidential factoring. Your buyer pays your own collection details as normal, and the advance is repaid from those collections.',
    },
    {
      id: 'credit',
      q: 'Who decides whether I can get finance?',
      a: 'Credit is approved independently of Rheza, by credit protection providers or a named manager, with a limit for you and for each buyer. Each draw then needs the evidence its product requires.',
    },
    {
      id: 'corridors',
      q: 'Which currencies and corridors do you cover?',
      a: 'USD, EUR, GBP, INR, and ZMW, NGN, GHS, KES, UGX and ZAR. BRL is coming. Each corridor opens only when its licensed partner is available to the member.',
    },
    {
      id: 'entities',
      q: 'Can I run several companies on one account?',
      a: 'Yes. Each entity keeps its own accounts, balances and approvals, under one login and with no shared accounts.',
    },
    {
      id: 'books',
      q: 'Does it connect to my accounting system?',
      a: 'Yes. Payments reconcile to invoices and post to your accounting or ERP system automatically.',
    },
    {
      id: 'where',
      q: 'Where is Rheza based?',
      a: 'The Isle of Man.',
    },
  ],
} as const;
