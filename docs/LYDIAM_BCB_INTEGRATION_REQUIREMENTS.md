# Echo Ramp — Lydiam & BCB Integration Requirements

**Document purpose:** Describe what Echo's backend requires from Lydiam and BCB to implement the Ramp v1 adapter layer. Intended to be shared with Lydiam and BCB ahead of or during the API infrastructure call.


---

## 1. What Echo is

Echo Ramp is an **embeddable widget** that partner platforms add to their product. End users convert large amounts between fiat (USD/GBP/EUR) and stablecoins (RLUSD primary; USDC/USDT where supported).

Echo is an **orchestration platform only**:

- Echo does not hold user fiat or crypto.
- Echo does not initiate bank transfers or crypto sends on its own authority.
- Echo coordinates identity verification (Sumsub), sessions, quotes, orders, named fiat accounts, and an immutable ledger.
- **Inbound and outbound value must route via Lydiam/BCB** so they can run KYT and Travel Rule. Echo does not build screening and must not design flows that bypass Lydiam.
- All regulated execution — fiat rails, ramp/FX, settlement — is handled by licensed partners.

---

## 2. Programme structure and integration chain

BCB does not deal with retail end users directly. **Lydiam is the regulated programme layer** that faces BCB for retail onboarding. End users come under the Lydiam/BCB programme umbrella via Echo's KYC/KYB handoff to Lydiam.

**Sam (June 2026):** Lydiam/BCB have indicated Echo will probably need to **route via Lydiam on inbound and outbound** so Lydiam can run KYT and Travel Rule. This is a routing requirement — crypto and fiat legs must pass through the Lydiam/BCB programme, not bypass it via a direct Echo-to-counterparty path.

Non-custodial means all parties in the chain are Lydiam/BCB clients by definition. The key question is **what BCB API permissions** Echo holds under the Lydiam programme — not whether Echo is the API client.

```mermaid
flowchart LR
  subgraph integrators [Integrator platforms]
    IntApp[Integrator app]
    Widget[Echo Ramp widget]
  end

  subgraph echo [Echo - orchestration only]
    API[Fastify API]
    KYCPack[ComplianceHandoffAdapter]
    FiatAdapter[FiatRailsAdapter]
    RoutingAdapter[RoutingAdapter]
    Ledger[Ledger]
  end

  subgraph lydiam [Lydiam - programme and compliance routing]
    LydKYC[Retail KYC programme - regulated face to BCB]
    LydRoute[Inbound and outbound KYT and Travel Rule gate]
    LydAPI[Lydiam API - TBC]
  end

  subgraph bcb [BCB Group - infrastructure]
    BCBPerms[BCB permissions scoped under Lydiam programme]
    BCBAccts[Virtual accounts and payment accounts]
    BCBAPI[BCB REST API]
    BCBFIX[BCB FIX API - trading]
    BLINC[BLINC instant settlement]
  end

  subgraph userOwned [User-owned - always]
    ExtBank[User external bank]
    UserWallet[User stablecoin wallet]
  end

  IntApp --> Widget
  Widget --> API
  API --> KYCPack
  KYCPack --> LydKYC
  LydKYC --> BCBPerms
  API --> RoutingAdapter
  RoutingAdapter --> LydRoute
  LydRoute --> BCBFIX
  API --> FiatAdapter
  FiatAdapter --> BCBAPI
  BCBAPI --> BCBAccts
  BCBAccts -.-> ExtBank
  BCBFIX -.-> UserWallet
  LydRoute -.-> UserWallet
  BCBAccts --> BLINC
```

**Echo** implements three adapters:

| Adapter | Purpose | Technical target |
|---------|---------|-----------------|
| `ComplianceHandoffAdapter` | Submit KYC/KYB pack to Lydiam for user onboarding | Lydiam API / partner channel (TBC) |
| `FiatRailsAdapter` | Named virtual accounts, fiat receipt webhooks | BCB REST API (under Lydiam programme permissions) |
| `RoutingAdapter` | Quote, order, ramp/FX execution **via Lydiam** (mandatory compliance routing) | Lydiam API / BCB FIX behind Lydiam (TBC) |

---

## 3. What Echo requires from Lydiam

### 3.1 Programme and access

| Requirement | Detail |
|-------------|--------|
| Programme structure | Lydiam is the regulated programme sponsor under which Echo and end users operate. Confirm which Lydiam entity contracts with Echo (UK: Lydiam Group Ltd; US: Flumen Pay LLC; etc.) |
| BCB account access | Lydiam provisions a **segregated BCB account** (`accountId`) for the Echo programme — the parent account under which all end-user virtual accounts are created |
| BCB permissions | Lydiam confirms what BCB API permissions Echo holds: VA create, webhooks, quote path — and explicitly **no standing payment initiation authority** |
| Non-custodial confirmation | Lydiam confirms per-end-user virtual accounts (not Echo omnibus pooling); Echo holds no fiat or crypto on its balance sheet |

### 3.2 KYC/KYB handoff — critical for Echo build

BCB does not perform retail KYC. For every end user, Echo collects identity via Sumsub and submits a **KYC/KYB pack** to Lydiam. Lydiam approves the user under the BCB programme. Only after approval does Echo call BCB to provision a virtual account.

This handoff is designed to be **partner-agnostic** — Lydiam is the first compliance partner, but the same pack format will be used for future fiat/ramp partners. Echo cannot build this without knowing Lydiam's required schema.

**What Echo needs from Lydiam:**

| Item | Question |
|------|---------|
| Required fields | Name, DOB, address, nationality, document type — confirm full required field list for individual onboarding |
| Company KYB fields | If integrators (Echo's business clients) also need KYB, confirm required fields |
| Sumsub data | Does Lydiam accept Echo passing a **Sumsub applicant ID + status**, or does Lydiam require raw extracted fields? |
| Delivery method | How does Echo submit the pack to Lydiam — Lydiam API endpoint, SFTP, secure portal, or webhook? |
| Approval timeline | After pack submitted, how long before Lydiam approves and Echo can call BCB VA create? |
| Re-KYC | Does Lydiam re-verify the user independently, or accept Echo/Sumsub as sufficient? |
| Pack format | JSON schema, field names, required vs optional — provide an example pack or template |

**Echo will store:** `sumsub_kyc_profiles` table → normalised `compliance_pack` → `compliance_submissions` (partner, status, timestamp, response)

### 3.3 Ramp/FX access — mandatory routing via Lydiam

Sam has been told by Lydiam/BCB that Echo will probably need to **route via Lydiam** on inbound and outbound so Lydiam can run KYT and Travel Rule. Echo's `RoutingAdapter` must not call a counterparty directly if that bypasses Lydiam's compliance gate.

| Requirement | Detail |
|-------------|--------|
| Mandatory routing | All crypto inbound (off-ramp deposit) and outbound (on-ramp settlement) pass through Lydiam/BCB programme |
| Trading path | Lydiam confirms whether ramp/FX routes through BCB FIX, a Lydiam-managed desk, or another counterparty **behind** Lydiam |
| Deposit address | Off-ramp: Lydiam/BCB provides the on-chain deposit address (not Echo, not a direct OTC address) |
| Outbound send | On-ramp: Lydiam/BCB initiates stablecoin send to user wallet after outbound KYT/TR clearance |
| Compliance statuses | Lydiam exposes statuses Echo can poll/webhook: pending screening, cleared, rejected |
| Credentials | Lydiam provides API surface for quote/order, or confirms Echo calls BCB only after Lydiam routing is wired |

---

## 4. What Echo requires from BCB — technical detail

### 4.1 Authentication

BCB uses **OAuth 2.0 Client Credentials**. Echo's adapter will:

1. `POST https://api.uat.bcb.group/v1/auth/oauth/token` with `{ "client_id", "client_secret" }`
2. Cache the returned Bearer JWT and refresh before `expires_in`
3. Pass `Authorization: Bearer <token>` on all subsequent calls

**Requirement:** BCB issues Echo a `client_id` and `client_secret` for sandbox. Separate credentials for production after certification. Credentials are **scoped** — Echo has no payment initiation authority unless explicitly agreed.

### 4.2 Virtual accounts — named IBAN per end user

After Lydiam approves a user's KYC pack, Echo creates one virtual account per end user.

**BCB API:** `POST /v2/accounts/{accountId}/virtual`

| Field Echo will send | Source | Notes |
|---------------------|--------|-------|
| `correlationId` | Echo internal `user_id` | Idempotency; max 255 chars |
| `name` | Sumsub / KYC pack | Min 2 words, English alphabet |
| `isIndividual` | User type | `true` for retail end users |
| `dateOfBirth` | KYC pack | Required for individuals |
| `addressLine1`, `city`, `postcode`, `country` | KYC pack | |
| `nationality` | KYC pack | 2-letter ISO |
| Owner bank details | Collected post-KYC | Required before outbound payments |

**Questions for BCB:**
- BCB returns **202 Accepted** (async). How does Echo receive the assigned **IBAN** — webhook, poll, or `GET` virtual accounts list?
- Which schema for **USD** — `International` type? Is a USD vIBAN available under this programme?
- Can the VA **receive inbound deposits** before owner bank details are set?

**Echo stores:** `user_named_fiat_accounts` (`user_id`, `account_identifier` = IBAN, `currency`, `provider` = `'bcb'`)

### 4.3 Deposit notifications

**BCB API:** Transaction webhooks when a credit hits a virtual account.

```json
{
  "subject": "TRANSACTION:GBP:...",
  "timestamp": "2026-06-25T14:00:00.000Z",
  "account_id": 1234,
  "transactions": [{
    "id": "txn-id",
    "amount_actual": 25000.00,
    "currency": "GBP",
    "credit": true,
    "reference": "user-supplied reference",
    "iban": "GB..."
  }]
}
```

**Echo's webhook handler:** verify `X-BCB-SIGNATURE` → match `iban`/`correlationId` to user → persist to webhook inbox → process async → advance order state → append `ledger_events`.

**Requirements from BCB:**
- Register Echo webhook URL (via Customer Success)
- Provide webhook signing secret for `X-BCB-SIGNATURE`
- Confirm which field uniquely identifies end user per deposit (`iban`, `correlationId`, or `reference`)
- Provide sample webhook payloads for sandbox testing

### 4.4 Outbound payments — off-ramp payout to user external bank

After ramp executes and fiat is on the user's VA, the user moves fiat to their external bank.

**Echo's model:** Echo presents the instruction in the widget. The end user authenticates via their bank (Plaid open banking in the US). **Echo does not call `POST .../virtual/{iban}/payment` on its own authority.**

**BCB API:** `POST /v1/accounts/{accountId}/virtual/{iban}/payment`
Required fields: `currency`, `amount`, `reference`, `nonce`, `reason`

**Questions for BCB / Lydiam:**
- Can this programme operate with Echo **never** calling the VA payment endpoint?
- If BCB must execute outbound for certain corridors: what authorisation model satisfies user-initiated compliance?
- Must user external bank be pre-registered as a **BCB beneficiary** before payout?

### 4.5 Ramp / FX execution — quote and convert

BCB's public REST docs do **not** expose quote/order endpoints. BCB FIX API covers trading but requires account manager setup. Lydiam may front this as a desk or expose a REST layer.

**Requirements from BCB / Lydiam:**

| Need | Requirement |
|------|------------|
| Quote | API or desk path to request fiat ↔ stablecoin rate with expiry (RFQ) |
| Order submit | Accept quote, receive order ID + on-chain deposit address |
| Order status | Webhook or poll for fill confirmation |
| Assets | RLUSD, USDC, USDT — which live at v1? |
| Min/max ticket | Echo targets $10k+; confirm floor |
| On-chain deposit address | Who provides it for off-ramp — BCB, Lydiam, or desk? |
| Settlement timing | T+0 or T+1? |

### 4.6 BLINC

**Echo's assumption:** BLINC is Lydiam ↔ BCB ↔ liquidity institutional settlement; end-user bank payouts use FPS/SEPA/wire.

**BCB API:** `GET /v3/accounts/{accountId}/blinc-beneficiaries`

**Confirm on call:** Is Lydiam a BLINC member? Does Echo need BLINC integration in v1?

### 4.7 Reconciliation

| Method | Echo use |
|--------|----------|
| Webhook (`credit: true`) | Primary — real-time deposit confirmation |
| `GET /v3/accounts/{accountId}/transactions` | Secondary — daily reconciliation |
| `GET` balance for historic date | Ops / audit |

**Idempotency mapping:**

| Echo | BCB |
|------|-----|
| `Idempotency-Key` header | `correlationId` (payments + VA create) |
| Session `idempotency_key` | `correlationId` on VA create |
| Order dedup | `nonce` on VA payment |

---

## 5. Non-custodial invariants (non-negotiable)

| Invariant | Implication for BCB programme |
|-----------|------------------------------|
| **Per-user virtual accounts** | Each end user has a dedicated BCB VA; no Echo omnibus balance sheet |
| **No standing payment authority** | Echo API permissions do not include initiating outbound bank payments; payout is user-authenticated |
| **No crypto custody** | Stablecoin moves between user-owned wallet and counterparty address only |
| **Mandatory Lydiam routing** | Inbound and outbound legs route via Lydiam so KYT and Travel Rule can run. Echo does not bypass Lydiam to reach OTC/desk directly |
| **Orchestration-only compliance** | Echo runs Sumsub KYC only. KYT and Travel Rule are Lydiam/BCB's responsibility — enforced by routing, not by Echo building screening |

---

## 6. Sandbox requirements — what Echo needs to start building

| Item | Who provides | Notes |
|------|-------------|-------|
| BCB `client_id` + `client_secret` (sandbox) | BCB (via Lydiam programme) | For `api.uat.bcb.group` |
| Segregated `accountId` | BCB | Parent account for VA creation |
| Webhook URL registration | BCB Customer Success | Echo provides HTTPS endpoint |
| Webhook signing secret | BCB | HMAC key for `X-BCB-SIGNATURE` |
| Sample webhook payloads | BCB | Deposit (`credit: true`) + payment status |
| Trading/quote API surface | BCB / Lydiam | REST, FIX session params, or desk contact |
| VA creation response flow | BCB | Confirm: webhook / poll / callback for IBAN after 202 |
| Supported corridors + stablecoins | Lydiam / BCB | USD, GBP, EUR; RLUSD, USDC, USDT |
| **KYC/KYB pack schema** | Lydiam | Required fields, format, delivery method |
| **KYC submission API or channel** | Lydiam | How Echo submits per-user compliance packs |

---

## 7. Open questions (decisions that block Echo's adapter build)

| # | Question | Blocks |
|---|---------|--------|
| 1 | BCB permissions under Lydiam programme: what can Echo call? | All adapters |
| 2 | Who provisions BCB sandbox `client_id`/`client_secret` — BCB or Lydiam? | Auth |
| 3 | KYC/KYB pack: required fields, format, delivery method to Lydiam | `ComplianceHandoffAdapter` |
| 4 | Does Lydiam re-KYC or accept Echo/Sumsub data? | KYC flow |
| 5 | VA IBAN delivery after 202: webhook, poll, or callback? | `user_named_fiat_accounts` |
| 6 | USD virtual account schema — International type? Available in programme? | US corridor |
| 7 | Quote/order path: must route via Lydiam — Lydiam API, BCB FIX behind Lydiam, or desk? | `RoutingAdapter` |
| 8 | Off-ramp deposit address: Lydiam/BCB programme wallet? | Off-ramp UX |
| 9 | On-ramp outbound send: who initiates after TR/KYT clearance? | On-ramp settlement |
| 10 | Compliance checkpoint statuses: webhook/poll schema? | Order state machine |
| 11 | Stablecoins live at v1: RLUSD, USDC, USDT — which? | Quote/order logic |
| 12 | Off-ramp payout: Echo never calls VA payment endpoint (Plaid only)? | `user_payment_authorisations` |
| 13 | Deposit webhook field mapping: `iban`, `correlationId`, or `reference`? | Webhook → order matching |
| 14 | Is BLINC needed in v1 Echo integration? | `RoutingAdapter` scope |

---

## Appendix — BCB API endpoint reference

Source: [docs.bcb.group](https://docs.bcb.group/docs/introduction) · [docs.bcb.group/llms.txt](https://docs.bcb.group/llms.txt)

| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/v1/auth/oauth/token` | POST | Get Bearer token |
| `/v3/accounts` | GET | List all accounts (bank, custody, wallet) |
| `/v2/accounts/{accountId}/virtual` | POST | Create virtual accounts (async, 202) |
| `/v2/accounts/{accountId}/virtual` | GET | List virtual accounts |
| `/v1/accounts/{accountId}/virtual/{iban}/payment` | POST | Pay from virtual account |
| `/v5/payments/authorise` | POST | Authorise outbound payment |
| `/v3/accounts/{accountId}/blinc-beneficiaries` | GET | List connected BLINC members |
| `/v3/accounts/{accountId}/transactions` | GET | List transactions |
| `/v3/accounts/{accountId}/transaction/{id}` | GET | Transaction detail |

| Environment | Base URL |
|-------------|----------|
| Sandbox | `https://api.uat.bcb.group` |
| Production | `https://api.bcb.group` |

| Auth item | Value |
|-----------|-------|
| Token endpoint | `POST /v1/auth/oauth/token` |
| Body | `client_id`, `client_secret` |
| Response | `access_token` (Bearer JWT), `expires_in` (unix) |
| Header | `Authorization: Bearer <token>` |

| Webhook item | Value |
|-------------|-------|
| Signature header | `X-BCB-SIGNATURE` |
| Algorithm | HMAC-SHA256 of raw request body |
| Setup | Via BCB Customer Success (not self-serve) |

| Idempotency | Used on |
|-------------|---------|
| `correlationId` | VA create, payment authorise |
| `nonce` | VA payment |
