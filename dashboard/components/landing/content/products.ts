export const settlement = {
  kicker: 'Settlement',
  title: 'Pay and get paid in every corridor, from accounts in your own name.',
  sub: 'Local bank details for your business come from the licensed partner in each corridor. Every payment is quoted by several licensed providers, crosses the border in minutes and reconciles into your books.',
  why: {
    title: 'The money is there. The bank says no.',
    body: 'A sending bank that does not recognise the destination refuses the transfer. A correspondent chain adds days and takes fees on the way through. One bank quotes one FX rate and rarely shows you the margin. Rheza removes each of those steps.',
  },
  gets: [
    {
      title: 'Local details in your name',
      body: 'Collect through named accounts at licensed partners, in the currencies that partner serves. Your buyers pay a local account, not a foreign one.',
    },
    {
      title: 'Several quotes on every payment',
      body: 'Licensed providers quote side by side. You see each provider’s rate, partner fees and Rheza’s fee as one all-in cost, and pick.',
    },
    {
      title: 'Minutes, not days',
      body: 'Value crosses the border as stablecoin. Fiat appears only at each end, in the payer’s and payee’s own accounts.',
    },
    {
      title: 'Named to named',
      body: 'Payments clear between accounts in the parties’ own names, which is what gets large transfers through.',
    },
    {
      title: 'Every entity, one login',
      body: 'Hold balances and approve payments for each company in your group, with no shared accounts between them.',
    },
    {
      title: 'Reconciled for you',
      body: 'Payments match to invoices and post to your accounting or ERP system automatically.',
    },
  ],
  moves: {
    title: 'How a payment moves',
    steps: [
      'You request a payment, or your buyer pays your local collection details.',
      'Licensed providers quote. You choose the best all-in price.',
      'The provider converts and the value crosses as stablecoin.',
      'A rail partner pays out in local currency to the named account at the far end.',
      'Both sides see the settled state, and the payment reconciles.',
    ],
  },
  price: {
    title: 'The fee sits beside the rate, never inside it.',
    body: 'Rheza charges per payment. There is no subscription, no account fee, no margin hidden in the FX rate, and no rebate from the providers we rank. Published rates are not set yet.',
  },
} as const;

export const escrow = {
  kicker: 'Escrow',
  title: 'Lock payment before the goods ship. Release it when the evidence arrives.',
  sub: 'The buyer’s money sits in a contract that neither side, nor Rheza, can move alone. The supplier sees it committed before shipping. The buyer sees exactly what releases it.',
  old: {
    title: 'An escrow agent holds your money. You carry its risk.',
    body: 'A traditional escrow means a bank or lawyer holding the buyer’s funds in a client account, checking couriered paper by hand and wiring the money days later. In a dispute, the agent freezes everything and waits for a court. If the agent fails, both sides are exposed.',
  },
  points: [
    {
      title: 'No one holds the money',
      body: 'Each deal gets its own contract, with no owner and no admin key. Rheza is never a signer.',
    },
    {
      title: 'Fixed at creation',
      body: 'Parties, arbiter, release conditions and payout addresses are set when the escrow is created and cannot be changed.',
    },
    {
      title: 'Released on evidence',
      body: 'Funds release in stages, such as shipment and delivery, when independent parties sign: the carrier’s bill of lading, an inspector’s report, the counterparty’s confirmation.',
    },
    {
      title: 'Disputes end in a decision',
      body: 'You name an arbiter up front. Their signed ruling to release, refund or split is executed by the contract directly.',
    },
    {
      title: 'Nothing gets stuck',
      body: 'Every escrow runs on deadlines. Silence from one side ends in a release or an automatic refund, never a deadlock.',
    },
    {
      title: 'Visible to both sides',
      body: 'The locked balance and every condition are visible to supplier and buyer throughout.',
    },
  ],
  finance: {
    title: 'The cheapest finance on the platform.',
    body: 'Once payment is locked, the supplier can draw early payment against it. The buyer’s cash is already committed, so the risk is lower and so is the rate. The buyer can also have the escrow itself financed and pay later.',
  },
  who: {
    title: 'Who it is for',
    body: 'Escrow works when both sides of a trade are Rheza members, because both need to see the locked funds and act on them. Invite the counterparty you already trade with, and both of you get escrow and lower-cost finance.',
  },
  price:
    'Rheza earns when the trade completes, not when an escrow opens. Nothing is charged on refunded or lapsed escrows. Network costs are covered within the fee. Arbiter fees go to the arbiter, paid from the losing side’s deposit. The rate is not published yet.',
} as const;

export const finance = {
  kicker: 'Trade finance',
  title: 'One facility, from purchase order to final payment.',
  sub: 'Draw against an order to produce. The advance converts into invoice finance when the goods ship. Your buyer pays your own account as normal, and never needs to know.',
  old: {
    title: 'Two lenders, two applications, weeks of paper.',
    body: 'A supplier takes a bridge loan to produce, then refinances it with a factor once the invoice exists. Each lender runs its own credit committee, sets its own limits and wants its own documents. The factor tells your buyer to pay them instead of you.',
  },
  draws: [
    {
      product: 'Pre-shipment finance',
      who: 'Suppliers',
      how: 'Working capital against a purchase order, before goods exist.',
    },
    {
      product: 'Confidential factoring',
      who: 'Suppliers',
      how: 'Early payment on an invoice once goods ship. Your buyer keeps paying your account.',
    },
    {
      product: 'Payables finance',
      who: 'Buyers',
      how: 'Pay your supplier early and settle later, against your signed approval.',
    },
    {
      product: 'Escrow-backed early pay',
      who: 'Suppliers',
      how: 'Draw against payment already locked in escrow.',
    },
    {
      product: 'Two-sided trade cycle',
      who: 'Both',
      how: 'Finance the whole trade when supplier and buyer are both members.',
    },
  ],
  points: [
    {
      title: 'Approved once, checked every time',
      body: 'You and your buyers are approved once, with a limit. Each draw then goes ahead only when the evidence it needs, such as a purchase order or a carrier-issued bill of lading, has been checked.',
    },
    {
      title: 'One fee, fixed at draw',
      body: 'You see the full cost of each advance before you take it. No arrangement fees on top. The rate is not published yet.',
    },
    {
      title: 'Repaid from your own collections',
      body: 'Your buyer pays the collection details on your invoice. Those same details repay the advance, automatically and confidentially.',
    },
    {
      title: 'Cheaper when both sides are members',
      body: 'Closed-loop deals, where your counterparty is also on Rheza, carry the lowest rates on the platform.',
    },
  ],
  pool: {
    title: 'Where the money comes from',
    body: 'Finance is funded by an independent lending pool of institutional and individual capital, administered by a third party. Credit is approved independently of Rheza and protected by member collateral, credit insurance and a reserve. Rheza originates and services deals. It does not lend its own money or hold yours.',
  },
} as const;

export const ramp = {
  kicker: 'Ramp, for exchanges and brokers',
  title: 'Keep your largest deposits on your own platform.',
  sub: 'Embed one widget and your six- and seven-figure clients convert fiat to stablecoin at institutional prices, without leaving your product. The stablecoin lands straight in their account with you.',
  cta: 'Talk to us about integrating',
  problem: {
    title: 'Large clients leave to convert.',
    body: 'A client moving a large sum does not want a retail ramp’s spread. So they go to an OTC desk, convert there, and may never bring the funds back. Every large deposit that converts elsewhere is a deposit you might not see.',
  },
  sees: [
    {
      title: 'Several quotes, side by side',
      body: 'Licensed providers and direct lines to major stablecoin issuers quote every conversion. The client picks the best all-in price.',
    },
    {
      title: 'One clear number',
      body: 'Provider rate, partner fees and Rheza’s fee shown together, before anything moves.',
    },
    {
      title: 'Straight into their account',
      body: 'You pass the client’s deposit address. Stablecoin settles there, not with Rheza and not with a third party.',
    },
    {
      title: 'Their own named account',
      body: 'Clients fund from fiat accounts in their own name at licensed partners.',
    },
  ],
  takes: [
    'No build beyond embedding the widget.',
    'No funds handled: Rheza never touches client money, and neither do you until it lands.',
    'No new licence for you: licensed partners perform every conversion under their own authorisations.',
  ],
  price:
    'A fee per conversion, paid by the client or the platform. Rheza pays no revenue share: you earn on the deposits landing in your own accounts. The rate is not published yet.',
  contact: {
    title: 'Run an exchange or brokerage?',
    body: 'Tell us about your client base and typical ticket sizes, and we’ll walk you through the integration.',
  },
  fields: ['Name', 'Company', 'Role', 'Platform type', 'Monthly large-ticket volume', 'Message'],
  platformTypes: ['Exchange', 'Broker', 'OTC', 'Other'],
} as const;
