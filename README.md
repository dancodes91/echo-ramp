# Echo Ramp v1.2

**As of:** 12 Oct 2026

Non-custodial on/off-ramp orchestration API for the Echo Ramp embeddable widget.

Echo coordinates licensed third-party providers (Lydiam programme, BCB fiat rails, Plaid, Sumsub) but never holds user funds. All outbound bank and crypto movements are user-authenticated.

**Product direction (7 Sep 2026):** evolve this Ramp slice into a provider-neutral hub. **Thin core to build:** Echo account + Privy EVM + USDC/USDT ERC-20, with Stripe/Bridge as interim funding. Then client-chosen rails: Lydiam/BCB (majors), Honeycoin first exotic (Africa on/off-ramp to Privy), later Avenia (LATAM) and OnMeta (INR). Palisade/XRPL is demo/RWA, not a production blocker. Onramper and Rain/Visa are parked. Each perimeter provider retains KYC/KYB, custody and settlement.

**Current-code boundary:** `/platform` and the widget use an explicit rail picker. Generic identity capture defaults to Sumsub; business wallet eligibility requires approved personal capture, a submitted Echo pack and current sanctions clearance. Fiat remains provider-specific. Privy business wallets also require Bridge verification and a client-owned 2-of-N organization quorum. Lydiam is optional.

Sanctions/address screening is an abstraction with a deterministic stub only; sandbox/live fail closed pending a vendor. There is no Sumsub AML adapter, transaction monitoring or Travel Rule implementation, and no live-money/compliance proof or credentials in this repository.

## Stack

- **Runtime:** Node.js 20+, TypeScript
- **Framework:** Fastify
- **Database:** PostgreSQL 16
- **Cache / queue:** Redis + BullMQ (**default-on** via `QUEUE_ENABLED=true`; set `false` for single-process / tests)

## Quick start

```bash
npm install
npm run docker:up -d postgres redis
cp .env.example .env
npm run migrate
npm run seed
# Or: npm run setup:dev

npm run dev
```

The API listens on `http://localhost:3000`.

### Dev integrator credentials

After `npm run seed`:

| Variable | Value |
|----------|-------|
| API key | `echo_dev_api_key` |
| API secret | `echo_dev_api_secret` |

With `DEV_SKIP_HMAC=true` (default in `.env.example`), only `X-Api-Key` is required for local calls.

### Example: create session

```bash
curl -X POST http://localhost:3000/v1/server/sessions \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: echo_dev_api_key" \
  -H "Idempotency-Key: $(uuidgen)" \
  -d '{
    "integrator_user_id": "cust_xyz",
    "direction": "off_ramp",
    "source_asset": "RLUSD",
    "target_asset": "USD",
    "amount": "25000.00",
    "currency": "USD",
    "corridor": "US"
  }'
```

### Route prefixes

| Prefix | Purpose |
|--------|---------|
| `/v1/server` | Integrator backend (Server API) |
| `/v1/client` | Widget BFF (Client API) |
| `/v1/webhooks` | Inbound vendor webhooks |
| `/v1/dev` | Stub-mode demo toolkit (local only) |

### Integrator dashboard

```bash
npm install --prefix dashboard   # once
npm run dev                      # API :3000
npm run dev:widget               # widget :5173
npm run dashboard                # Next.js :3001 — native app `/platform`, console `/console`
```

## Adapter layout (current v1.2 bindings)

| Adapter | Role |
|---------|------|
| `IdentityCaptureProvider` / `SumsubAdapter` | Generic personal/business capture; Sumsub default |
| `ComplianceScreeningProvider` | Sanctions/PEP and wallet-address boundary; deterministic stub only |
| `PrivyOrganizationAdapter` | Per-business client-owned 2-of-N quorum and organization |
| `LydiamComplianceAdapter` | Compliance handoff — KYC/KYB pack to Lydiam programme |
| `BcbAdapter` | Fiat rails — named virtual accounts, deposit webhooks |
| `LydiamRoutingAdapter` | Ramp/FX — quotes and orders via Lydiam |
| `PalisadeAdapter` | Legacy custody stub — superseded by widget Identity SDK |

Palisade Embedded Wallets live in the widget (`@palisadeinc/identity-sdk`). Set `VITE_PALISADE_CLIENT_ID` in `widget/.env` for the **widget** origin (`http://127.0.0.1:5173` in dev). Without a clientId the wallet step falls back to manual XRPL address entry.

Privy EVM, Honeycoin/Avenia/OnMeta adapters and multi-provider selection are in code but credential-gated and not production-proven. Linking arbitrary pre-existing external accounts remains provider-dependent.

Configure via `ROUTING_PROVIDER=lydiam` (default) and `FIAT_PROVIDER=bcb`.

Design docs live under `docs/`.

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start with hot reload |
| `npm run build` | Compile TypeScript |
| `npm start` | Run compiled output |
| `npm run migrate` | Apply SQL migrations |
| `npm run seed` | Seed dev integrator |
| `npm run docker:up` | Start Postgres + Redis |
| `npm run worker` | Start BullMQ worker (required when `QUEUE_ENABLED=true`, the default) |
| `npm run setup:dev` | Docker + migrate + seed |
| `npm test` | Run integration tests |
| `npm run dashboard` | Integrator dashboard (:3001) |
| `npm run dashboard:build` | Production build of the dashboard |
| `npm run dev:widget` | Widget Vite app (:5173) |

With the default `QUEUE_ENABLED=true`, run **two processes** locally: `npm run dev` (API) and `npm run worker` (queues). Set `QUEUE_ENABLED=false` only for single-process inline jobs (tests do this automatically).

## Tests

```bash
npm run docker:up
DATABASE_URL=postgresql://echo:echo@localhost:5432/echo_ramp_test npm run migrate
npm test
```

### Adapter runbook (stub vs live)

| Adapter | Env vars | Stub behaviour (`ADAPTER_MODE=stub`) |
|---------|----------|--------------------------------------|
| `LydiamComplianceAdapter` | `LYDIAM_API_BASE_URL`, `LYDIAM_API_KEY` | In-memory test store |
| `LydiamRoutingAdapter` | `LYDIAM_API_BASE_URL`, `LYDIAM_API_KEY` | Deterministic in-memory quotes/orders |
| `BcbAdapter` | `BCB_CLIENT_ID`, `BCB_ACCOUNT_ID` | Auto-provisions test IBANs |
| `PlaidAdapter` | `PLAID_CLIENT_ID`, `PLAID_SECRET` | Stub bank / link tokens |
| `SumsubAdapter` | `SUMSUB_APP_TOKEN`, `SUMSUB_SECRET_KEY`, `SUMSUB_WEBHOOK_SECRET` | Mock SDK tokens |
| `ComplianceScreeningProvider` | `SCREENING_TIMEOUT_MS`, `SCREENING_CURRENT_TTL_MS` | Deterministic clear fixtures; no live adapter |
| `XrplMonitorAdapter` | `XRPL_RPC_URL`, `XRPL_NETWORK`, `RLUSD_*` | Stub or live verify |

Set `ADAPTER_MODE=sandbox` (or `live`) and partner credentials to call real sandbox APIs.

Integration details: [identity capture](docs/integrations/identity-capture.md), [sanctions screening](docs/integrations/compliance-screening.md), [KYB orchestration](docs/integrations/kyb-orchestration.md), and [sandbox runbook](docs/integrations/sandbox-runbook.md).
