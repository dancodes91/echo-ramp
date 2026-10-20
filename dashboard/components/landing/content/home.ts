export const home = {
  hero: {
    kicker: 'International trade, on your own accounts',
    title: 'Run every shipment from one place. Keep every dollar in your own name.',
    sub: 'Pay suppliers, collect from buyers, lock payment until goods arrive and get paid early on your invoices. Rheza never holds your money.',
  },
  facts: [
    {
      title: 'Named accounts, corridor by corridor',
      body: 'Local bank details in your company’s name, opened with the licensed partner for that currency.',
    },
    {
      title: 'Settled in minutes, not days',
      body: 'Value crosses the border as stablecoin. Fiat only at each end.',
    },
    {
      title: 'No one holds your funds',
      body: 'Not an agent, not a factor, not Rheza.',
    },
  ],
  problem: {
    kicker: 'The problem',
    title: 'Large trades fail on the bank, not the price.',
    body: 'At six and seven figures, a payment is more likely to be refused by the sending bank than to be overpriced. Correspondent chains take days and deduct fees along the way. Escrow agents and factors want your money or your invoices in their hands. Each step of a trade sits with a different institution, and you reconcile it by hand.',
  },
  products: {
    kicker: 'Products',
    title: 'Everything a trade needs, set up once.',
    items: [
      {
        href: '/settlement',
        title: 'Settlement',
        body: 'Pay and get paid across borders through accounts in your own name. Several licensed providers quote every payment. You choose.',
      },
      {
        href: '/escrow',
        title: 'Escrow',
        body: 'Lock payment in a contract before the supplier ships. It releases in stages as carrier and inspector evidence arrives.',
      },
      {
        href: '/finance',
        title: 'Trade finance',
        body: 'Draw against a purchase order to produce, then against the invoice once goods ship. One facility, order to payment.',
      },
      {
        href: '/ramp',
        title: 'Ramp',
        body: 'For exchanges and brokers: let large clients convert at institutional prices inside your own product.',
      },
    ],
  },
  trade: {
    kicker: 'A trade on Rheza',
    title: 'Agree, lock, ship, release, settle.',
    steps: [
      {
        n: '01',
        title: 'Agree',
        body: 'Supplier and buyer set terms, milestones and an arbiter in the app.',
      },
      {
        n: '02',
        title: 'Lock',
        body: 'The buyer funds the escrow from its own account, or has it financed.',
      },
      {
        n: '03',
        title: 'Ship',
        body: 'The supplier ships, and can draw early payment against the locked funds.',
      },
      {
        n: '04',
        title: 'Release',
        body: 'Carrier and inspector evidence releases each milestone automatically.',
      },
      {
        n: '05',
        title: 'Settle',
        body: 'The supplier is paid out in local currency, and every party is reconciled.',
      },
    ],
  },
  control: {
    kicker: 'Control',
    title: 'Your money stays yours.',
    body: 'Your fiat accounts sit at licensed partners, in your name. Your wallet is controlled by your own keys. Every deal runs on a contract with fixed rules that no one, including Rheza, can move alone. Rheza quotes, structures and records. It holds no key that moves funds.',
  },
  corridors: {
    kicker: 'Corridors',
    title: 'Built where real trade happens.',
    body: 'Copper out of Zambia. Steel from India into the United States. Collections and payouts across Africa’s currencies. Settlement into the US and Europe.',
  },
  membership: {
    kicker: 'Membership',
    title: 'Membership is by invitation.',
    body: 'Every member is invited by a business it already trades with, and nobody is paid to bring anyone in. When both sides of a trade are on Rheza, escrow opens up and finance gets cheaper for both of you.',
  },
  close: 'Settle the world’s trade on rails that businesses own and control.',
} as const;
