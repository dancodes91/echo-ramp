# Call prep — API Infrastructure: Lydiam & BCB

**Meeting:** Thursday 25 Jun · 15:00–16:00 (Google Meet)  
**Attendees:** Sam, Echo backend (you), Lydiam, BCB  
**Goal:** Confirm BCB API permissions under Lydiam programme, KYC/KYB handoff model, and leave with sandbox access.

**Pre-call alignment with Sam (key decisions already made):**
- Echo integrates via **Lydiam** (not BCB direct) — Lydiam is the regulated face to BCB for retail
- **Mandatory routing via Lydiam** — inbound and outbound legs (fiat and crypto) must pass through Lydiam/BCB so they can run KYT and Travel Rule. Echo does not build screening; Echo must not design flows that bypass Lydiam.
- BCB does not do individual/retail KYC — end users onboard **under Lydiam's programme**
- Non-custodial model still applies: per-user virtual accounts, no Echo omnibus, no standing payment authority
- BCB direct API access may still be possible with **BCB-issued permissions scoped under Lydiam's programme**
- Echo must build a **partner-agnostic KYC/KYB pack** — Lydiam first, but not the only partner

**References:** [Lydiam](https://www.lydiamgroup.com/) · [Lydiam Compliance](https://www.lydiamgroup.com/compliance) · [BCB API docs](https://docs.bcb.group/docs/introduction) · [BCB Trading](https://www.bcbgroup.com/trading/) · [BLINC](https://www.bcbgroup.com/blinc-instant-payments/)

**Integration requirements doc (share with Lydiam/BCB):** [`LYDIAM_BCB_INTEGRATION_REQUIREMENTS.md`](./LYDIAM_BCB_INTEGRATION_REQUIREMENTS.md)

---

## 1. Who does what (say this to align the room)

**Echo** builds the embeddable Ramp widget and orchestration API — sessions, KYC (Sumsub), quotes, orders, ledger. Echo does **not** hold user fiat or crypto, does **not** initiate bank payouts or crypto sends on its own, and does **not** run on-chain screening (KYT) or Travel Rule — those sit with Lydiam/BCB as regulated entities.

**Lydiam** ([lydiamgroup.com](https://www.lydiamgroup.com/)) is the regulated programme partner. **BCB does not deal directly with retail end users** — Lydiam is the regulated entity that faces BCB on behalf of the programme. Lydiam's role: retail KYC/KYB programme ownership, regulated face to BCB, commercial relationship, and the mechanism by which end users come under the Lydiam/BCB programme umbrella. Lydiam has no public developer API. Compliance: [lydiamgroup.com/compliance](https://www.lydiamgroup.com/compliance).

**BCB Group** is the technical infrastructure — virtual accounts, fiat rails, payment API, BLINC, and trading (FIX). **BCB permissions** determine what Echo can technically call under the Lydiam programme. BCB API docs: [docs.bcb.group](https://docs.bcb.group).

**Integrators** (separate from today's call) are third-party apps that embed the Echo widget for their end users.

The programme structure:

```
Integrator app
  → Echo (orchestration — sessions, KYC pack, ledger, widget)
    → Lydiam (programme/compliance — retail KYC umbrella, regulated face to BCB)
      → BCB (virtual accounts, rails, payments, trading, BLINC)
        → End user bank / end user crypto wallet (user-owned)
```

**Key clarification from Sam:** non-custodial means all parties are Lydiam/BCB clients by definition. Lydiam/BCB have stated Echo will **probably need to route via them** on inbound and outbound so they can run KYT and Travel Rule — this is a **routing requirement**, not just a KYC sponsorship arrangement. The open question is **what permissions BCB grants Echo** under the Lydiam programme (VA create, webhooks, quote path — but not omnibus sweep or standing payment authority).

---

## 2. Opening — what to say (≈2 min)

> Thanks for making the time. I'm on the Echo backend side with Sam on Ramp v1.
>
> We understand the programme structure: Echo is orchestration only, Lydiam is the regulated programme layer that faces BCB for retail, and BCB is the infrastructure. End users come under the Lydiam programme umbrella — BCB does not deal with retail KYC directly.
>
> Echo stays non-custodial: no wallet keys, no pooled balances, per-user virtual accounts, user-initiated bank payouts.
>
> Sam has confirmed Echo will integrate via Lydiam. What I want to confirm today is: the exact KYC/KYB handoff (Echo/Sumsub data to Lydiam, then Lydiam to BCB for VA provisioning), what BCB permissions Echo gets under the programme, and the quote/trade path for ramp execution.

---

## 3. Echo's understanding of the flows — say in speaking style

### 3.1 KYC/KYB handoff — new understanding

> Echo runs KYC in the widget using Sumsub. After verification Echo builds a **KYC/KYB pack** — normalised identity, address, DOB — and submits it to Lydiam. Lydiam uses that to onboard the user under the BCB programme. Only after Lydiam approves does Echo call BCB to create a virtual account for that user.
>
> This is designed to be partner-agnostic: Lydiam is the first compliance partner, but the KYC pack format and handoff mechanism should work for future partners too.

### 3.2 Off-ramp (stablecoin → fiat) — high ticket

> The user opens a session in the Echo widget and completes KYC (Sumsub). Echo submits the KYC pack to Lydiam; Lydiam approves under the BCB programme. Echo creates a BCB virtual account for the user — their own named IBAN.
>
> Echo requests a quote **via Lydiam** (not a direct counterparty path that bypasses Lydiam). The user accepts and sends stablecoin from their own wallet to the **Lydiam/BCB programme deposit address** — Echo does not move crypto. Lydiam runs **inbound KYT and Travel Rule** on that on-chain receipt before execution continues.
>
> After clearance, ramp/FX executes through the agreed path (BCB FIX, Lydiam desk, or other — TBC). Fiat lands on the end user's virtual account (not an Echo omnibus). BCB sends Echo a deposit webhook. Echo records it in the ledger and moves the order forward.
>
> Finally, the user withdraws fiat to their external bank via Plaid — user-authenticated. Echo presents the instruction but never sweeps or pulls on its own authority.

### 3.3 On-ramp (fiat → stablecoin)

> User links bank (Plaid), then pushes fiat themselves to their named virtual IBAN. BCB notifies Echo when fiat is received. Conversion is requested **via Lydiam**. Stablecoin is released to the wallet address the user supplied **through Lydiam's outbound compliance gate** (KYT + Travel Rule on outbound) — not an Echo wallet and not a path that bypasses Lydiam.

### 3.4 Where BLINC fits (assumption to confirm)

> Our assumption is BLINC is for Lydiam ↔ BCB ↔ liquidity institutional settlement, not end-user retail bank payouts. Please confirm.

---

## 4. What Echo has already built (brief — if they ask)

> Echo has a dev environment, session create/get with idempotency, and an adapter layer split: `FiatRailsAdapter` for virtual accounts and deposit webhooks, and `RoutingAdapter` for quote/order execution. Both stubbed pending sandbox credentials and confirmation of the quote/trade path.
>
> Also scoping a `ComplianceHandoffAdapter` for KYC/KYB pack submission — needs to confirm Lydiam's required pack format and delivery method.
>
> Full requirements: [`LYDIAM_BCB_INTEGRATION_REQUIREMENTS.md`](./LYDIAM_BCB_INTEGRATION_REQUIREMENTS.md).

---

## 5. Non-custodial boundaries — state clearly

> Fixed for Echo v1 — confirm Lydiam/BCB programme supports these:
>
> - Echo has **no wallet keys** and **no pooled user balances**.
> - Each end user gets a **dedicated BCB virtual account** attributable to them, not a shared Echo pot.
> - Every outbound bank payment is **user-authenticated** — Echo presents instructions only.
> - Echo is **orchestration-only**. On-chain screening (KYT) and Travel Rule are Lydiam/BCB's responsibility — confirmed by Sam.
> - Echo API credentials from BCB must be **scoped** to VA create, webhooks, read — **not** standing payment initiation authority.

---

## 6. Essential questions for the call

**Bold** = must answer today.

### A. Integration path and BCB permissions (first 10 min)

1. **Echo integrates via Lydiam — does Echo get direct BCB API credentials (scoped under the Lydiam programme), or does Echo call a Lydiam API endpoint?**
2. **What BCB API permissions are granted to Echo under this programme?** (VA create, webhooks, quote/FIX — and explicitly what is NOT permitted, e.g. payment initiation)
3. Who provisions sandbox `client_id` / `client_secret` — BCB to Echo, or only Lydiam holds BCB credentials?
4. What is the **onboarding path for Echo** to get API access under the Lydiam programme?

### B. KYC/KYB handoff — Lydiam as retail programme layer (15 min)

5. **BCB does not deal with retail KYC directly — confirmed?** Lydiam is the programme sponsor for end-user onboarding.
6. **What does Lydiam's KYC/KYB pack require from Echo?** Fields: name, DOB, address, nationality, document type, Sumsub applicant ID — confirm required set.
7. How does Echo **submit the pack to Lydiam** — Lydiam API endpoint, SFTP, portal, or webhook?
8. Does Lydiam **re-KYC** the user, or accept Echo/Sumsub data as sufficient?
9. After pack submitted, what is Lydiam's **approval timeline** before BCB VA can be created?
10. Does Lydiam require **KYB** for integrators (Echo's partner platforms) as well as end-user KYC?

### C. Virtual accounts / named IBANs (10 min)

11. **Confirm per end-user virtual account** under Lydiam's segregated BCB parent account — owner = end user, not Echo omnibus.
12. After BCB returns **202 Accepted** — how does Echo get the assigned IBAN? Webhook, poll, or `GET`?
13. Launch corridors: **USD, GBP, EUR** — all supported? USD schema: `International` type?
14. Can VA receive inbound deposits before owner bank details are set?
15. Account closure process?

### D. Webhooks and reconciliation (5 min)

16. **Who registers Echo's webhook URL** — BCB Customer Success or Lydiam?
17. Webhook types: VA created, deposit (`credit: true`), payment completed, payment failed.
18. Confirm `X-BCB-SIGNATURE` HMAC-SHA256 and how Echo receives the signing secret.
19. Sandbox webhook source IP: `34.105.186.34` — correct?
20. Which field uniquely maps a deposit to an end user — `iban`, `correlationId`, or `reference`?

### E. Trading / ramp / crypto — mandatory Lydiam routing (10 min)

Note: BCB's public REST docs do not expose quote/order endpoints. FIX requires account manager setup. Lydiam may front this. Sam has been told Echo **must route via Lydiam** so Lydiam can run KYT and Travel Rule on inbound and outbound.

21. **Confirm:** all crypto inbound (off-ramp) and outbound (on-ramp) must pass through Lydiam/BCB — Echo cannot call a counterparty (e.g. OTC desk) directly?
22. For **$10k+** fiat ↔ stablecoin: BCB FIX, Lydiam desk, voice OTC, or Lydiam REST API above BCB FIX?
23. Is there a programmatic **quote → accept → execute** flow with expiry?
24. Supported stablecoins at v1: **RLUSD, USDC, USDT** — which?
25. Off-ramp: who provides the **on-chain deposit address** — Lydiam/BCB programme wallet?
26. On-ramp: who initiates the **outbound stablecoin send** to the user's wallet after compliance clearance?
27. What are the **compliance checkpoint statuses** Echo receives (pending KYT, cleared, rejected)?
28. Does Ripple OTC desk remain in the chain (behind Lydiam) or does BCB/Lydiam replace it entirely?

### F. Payments and user-initiated outbound (5 min)

26. **Can Echo operate without ever calling BCB `POST .../virtual/{iban}/payment`** — user-initiated via Plaid only?
27. Must user external bank be pre-registered as BCB beneficiary before payout?

### G. BLINC (3 min)

28. Is BLINC only Lydiam ↔ BCB institutional settlement — not visible to end users?
29. Does Echo need BLINC integration in v1?

### H. Compliance routing (3 min)

30. **Mandatory routing** — confirm Echo routes all inbound/outbound value via Lydiam so Lydiam can run KYT and Travel Rule (Sam, June 2026).
31. What does Echo receive when compliance blocks a leg — webhook, API status, or manual review queue?
32. Geographic restrictions — US persons, UK retail?

---

## 7. Suggested agenda (60 min)

| Time | Topic |
|------|--------|
| 0–5 | Echo intro + non-custodial model + programme structure confirmation |
| 5–15 | BCB permissions + API access under Lydiam programme |
| 15–30 | KYC/KYB pack handoff — format, delivery, Lydiam approval |
| 30–40 | Virtual accounts: per-user, IBAN delivery, USD |
| 40–48 | Webhooks + reconciliation |
| 48–55 | Trading/ramp execution path |
| 55–60 | Sandbox access + next steps |

---

## 8. Closing — what to say

> To summarise what Echo needs to start building: confirmation of BCB API permissions under the Lydiam programme, the KYC/KYB pack format and delivery mechanism for Lydiam, sandbox BCB credentials, virtual account IBAN delivery after 202, webhook setup, and the quote/trade path.
>
> If Lydiam and BCB can share API docs or partner onboarding pack and a sandbox timeline, Echo can implement adapters in the next sprint.

---

## 9. Post-call notes (fill in during call)

| Item | Answer | Owner |
|------|--------|-------|
| BCB API access model (direct creds vs Lydiam API) | | |
| BCB permissions granted to Echo | | |
| Sandbox `client_id` / `client_secret` | | |
| Segregated BCB `accountId` | | |
| KYC/KYB pack required fields | | |
| KYC pack delivery method (API / SFTP / portal) | | |
| Lydiam approval timeline post-KYC submission | | |
| VA create → IBAN delivery mechanism | | |
| Webhook registration process | | |
| Mandatory routing via Lydiam (inbound + outbound) | | |
| Quote/trade API (FIX / Lydiam desk / other) | | |
| On-chain deposit address owner (off-ramp) | | |
| Outbound crypto send owner (on-ramp) | | |
| Compliance checkpoint statuses Echo receives | | |
| Launch currencies + stablecoins | | |
| Off-ramp payout model (Plaid only vs BCB payment API) | | |
| Travel Rule / KYT owner | Lydiam/BCB — route via them | Sam |
| Next steps / sandbox ETA | | |

---

## Appendix A — Lydiam (from public site)

Sources: [lydiamgroup.com](https://www.lydiamgroup.com/) · [/solutions](https://www.lydiamgroup.com/solutions) · [/platform](https://www.lydiamgroup.com/platform) · [/compliance](https://www.lydiamgroup.com/compliance)

**No public API or developer portal.** Integration is relationship and compliance-led. Lydiam is the regulated face to BCB for retail — BCB does not deal with retail KYC directly.

| Capability | Detail | Relevance to Echo Ramp |
|------------|--------|------------------------|
| Named virtual IBANs (own name) | USD, GBP, EUR; FPS, SEPA, ACH/SWIFT | Core to first-to-first bank UX |
| Crypto on/off-ramp | Segregated wallets; BTC, ETH, USDC listed | Ramp layer — confirm RLUSD support |
| Global FX + trading | 24/7; wholesale rates | Possible quote/execution layer |
| Single onboarding | One KYC for all services | How does this map to Echo/Sumsub per user? |
| Payment corridors | 180+ countries; FPS/CHAPS, SEPA, ACH/SWIFT | US, UK, EU corridors |
| Regulated entities | See table below | Programme compliance framework |

**Regulated entities:**

| Entity | Jurisdiction | Registration |
|--------|-------------|-------------|
| Lydiam Group Ltd | England & Wales | Commercial |
| Flumen Pay LLC | United States | FinCEN MSB 31000310875949; FINTRAC C10001396 |
| Lydiam Pay Corp. | Canada | FINTRAC MSB C10001604 |
| Lydiam Group Sp. z o.o. | Poland | VASP register RDWW-1486 |
| Lydiam Group L.L.C-FZ | UAE (Meydan Free Zone) | Commercial |

---

## Appendix B — BCB API quick reference (for Echo adapters)

| Item | Value |
|------|--------|
| Docs | https://docs.bcb.group/docs/introduction |
| Sandbox | `https://api.uat.bcb.group` |
| Production | `https://api.bcb.group` |
| Auth | `POST /v1/auth/oauth/token` → Bearer JWT |
| Create virtual account | `POST /v2/accounts/{accountId}/virtual` (async 202) |
| List virtual accounts | `GET /v2/accounts/{accountId}/virtual` |
| Pay from virtual account | `POST /v1/accounts/{accountId}/virtual/{iban}/payment` |
| Authorise payment | `POST /v5/payments/authorise` |
| BLINC beneficiaries | `GET /v3/accounts/{accountId}/blinc-beneficiaries` |
| Webhook signature | `X-BCB-SIGNATURE` (HMAC-SHA256) |
| Idempotency | `correlationId` (VA create, payments), `nonce` (VA payment) |

**Note:** BCB FIX API for trading requires account manager setup — not in public REST docs.

---

## Appendix C — Echo glossary

| Term | Meaning |
|------|---------|
| **Echo** | Orchestration platform + embeddable widget |
| **Lydiam** | Regulated programme partner — retail KYC umbrella, regulated face to BCB |
| **BCB** | Fiat/virtual account, payments, trading, BLINC technical infrastructure |
| **KYC/KYB pack** | Normalised compliance data Echo exports to Lydiam for user onboarding |
| **BCB permissions** | Scoped API access BCB grants Echo under the Lydiam programme |
| **Integrator** | Third-party app embedding the Echo widget |
| **End user** | Integrator's customer doing the ramp |
| **Virtual account** | Per-user BCB fiat identifier; named IBAN-style for first-to-first UX |
