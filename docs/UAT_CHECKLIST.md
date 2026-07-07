# Echo Ramp — UAT Checklist (Phase 8)

Run against partner **sandbox** credentials with `ADAPTER_MODE=sandbox`. Automated coverage lives in `test/integration/uat-*.test.ts`.

## Environment prep

- [ ] Postgres + Redis running (`npm run docker:up`)
- [ ] Migrations applied (`npm run migrate`)
- [ ] `ADAPTER_MODE=sandbox` with sandbox credentials in `.env`
- [ ] `QUEUE_ENABLED=true` and worker running (`npm run worker`)
- [ ] Dev skip flags **off** for webhook signature tests in staging

## Happy path

- [ ] **Off-ramp:** session → KYC → compliance → wallet → quote → order → confirm-send → BCB deposit → bank payout → `completed`
- [ ] **On-ramp:** session → KYC → bank link → wallet → quote accept → BCB deposit → Lydiam crypto_sent → `completed`
- [ ] **Wallet-to-wallet:** two wallets → transfer → confirm tx → `completed`
- [ ] Integrator receives canonical webhooks (`order.completed`, `transfer.completed`, etc.)

## Compliance rejection

- [ ] Lydiam `compliance_submission_updated` with `status: rejected`
- [ ] Active session transitions to `failed` with reason `compliance_rejected`
- [ ] Integrator receives `order.failed` webhook

## Idempotency

- [ ] `POST /v1/server/sessions` with same `Idempotency-Key` returns identical response
- [ ] Mutating client routes reject missing `Idempotency-Key` on server routes (where applicable)

## Webhook delivery DLQ

- [ ] Register integrator webhook endpoint
- [ ] Force HTTP 500 on first delivery attempt
- [ ] Verify retry succeeds on second attempt
- [ ] After max attempts, delivery row has `dlq_at` set
- [ ] Inspect via `GET /v1/server/webhooks/endpoints/{id}/deliveries`

## Reconciliation

- [ ] Ledger `fiat_deposit` matches BCB webhook amount/IBAN
- [ ] Ledger `off_ramp` / `on_ramp` events align with order `filled` / `completed` state
- [ ] `internal_transfer` ledger row references confirmed XRPL `tx_hash`

## Sign-off

| Area | Owner | Date | Pass |
|------|-------|------|------|
| Off-ramp sandbox | | | |
| On-ramp sandbox | | | |
| W2W | | | |
| Webhooks + DLQ | | | |
| Ledger reconciliation | | | |
