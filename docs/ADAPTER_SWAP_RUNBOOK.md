# Echo Ramp — Adapter Swap Runbook (Phase 8)

Minimal cutover at the **adapter boundary**. Core orchestration (API routes, state machine, queues, ledger) does not change.

## Modes

| `ADAPTER_MODE` | Behaviour |
|----------------|-----------|
| `stub` (default) | In-process fakes — used by `npm test` and local dev without partner creds |
| `sandbox` | Call partner sandbox APIs when credentials are set |
| `live` | Same as sandbox; use production endpoints and secrets |

Set `ADAPTER_MODE=sandbox` (or `live`) and fill credentials below. Missing credentials for a given adapter fall back to stub behaviour or return `503` where unsafe.

## Per-adapter cutover

### Sumsub (KYC)

Docs: https://docs.sumsub.com/reference/about-sumsub-api

```env
ADAPTER_MODE=sandbox
SUMSUB_APP_TOKEN=
SUMSUB_SECRET_KEY=
SUMSUB_BASE_URL=https://api.sumsub.com
DEV_SKIP_SUMSUB_WEBHOOK_SIG=false
```

Live HTTP is used when `SUMSUB_APP_TOKEN` + `SUMSUB_SECRET_KEY` are set.

### Lydiam (compliance + routing)

Programme API contract (Echo v1): see `src/adapters/lydiam/lydiam-api.types.ts`

```env
ADAPTER_MODE=sandbox
LYDIAM_API_BASE_URL=https://sandbox-api.lydiam.example
LYDIAM_API_KEY=
LYDIAM_WEBHOOK_SECRET=
DEV_SKIP_LYDIAM_WEBHOOK_SIG=false
```

Endpoints:
- `POST /v1/compliance/packs`
- `GET /v1/compliance/submissions/{id}`
- `POST /v1/ramp/quotes`, `POST /v1/ramp/orders`, `GET /v1/ramp/orders/{id}`
- `POST /v1/ramp/orders/{id}/crypto-deposits`

Register Echo webhook: `POST /v1/webhooks/lydiam` with `X-Lydiam-Signature: HMAC-SHA256(secret, raw body)`.

### BCB (fiat rails)

Docs: https://docs.bcb.group/docs/introduction

```env
ADAPTER_MODE=sandbox
BCB_BASE_URL=https://api.uat.bcb.group
BCB_CLIENT_ID=
BCB_CLIENT_SECRET=
BCB_ACCOUNT_ID=
BCB_WEBHOOK_SECRET=
DEV_SKIP_BCB_WEBHOOK_SIG=false
```

Async VA provisioning (202) is polled via `BCB_VA_POLL_*` settings until IBAN appears.

### Plaid (US bank link + payout auth)

Docs: https://plaid.com/docs/api/

```env
ADAPTER_MODE=sandbox
PLAID_CLIENT_ID=
PLAID_SECRET=
PLAID_ENV=sandbox
DEV_SKIP_PLAID_WEBHOOK_SIG=false
```

`createPaymentAuthorization` uses `/transfer/authorization/create` + Link with `transfer` product.

### XRPL (wallet-to-wallet confirm)

```env
ADAPTER_MODE=sandbox
XRPL_RPC_URL=https://s.altnet.rippletest.net:51234/
```

When unset, tx hash format validation stub is used.

## Production flags

```env
NODE_ENV=production
ADAPTER_MODE=live
DEV_SKIP_HMAC=false
RELAX_STATE_GUARDS=false
QUEUE_ENABLED=true
```

Run `npm run worker` alongside the API.

## Rollback

Set `ADAPTER_MODE=stub` and restart API/worker. No database migration rollback required.
