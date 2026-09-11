# Echo dashboard

Next.js app on port **3001**. Three spaces, one origin:

| Space | Routes | What it is |
|-------|--------|------------|
| Native Echo app | `/platform` | UBO product: Home, Activity, Cash, Crypto, Move, You, Access |
| Ramp Console | `/console` | Stub demo that mounts the widget |
| Integrator ops | `/overview`, `/sessions`, `/webhooks`, `/api-keys`, `/settings` | Mock B2B pages |

`/` redirects to `/platform`.

## Run

From `echo-ramp/`:

```bash
npm run dev              # API :3000
npm run dev:widget       # widget :5173 (needed for Add money / Console)
npm run dashboard        # this app :3001
```

Optional Palisade on the native app: set `NEXT_PUBLIC_PALISADE_CLIENT_ID` (and related `NEXT_PUBLIC_PALISADE_*` / `NEXT_PUBLIC_XRPL_*`) in the dashboard env. Without a client id, Crypto falls back to manual XRPL registration and Move confirms with a stub hash.

Person login currently mints a local `/v1/dev/sessions` token for `platform_ubo`. Cognito magic links are the selected target, but the auth page, JWKS exchange/API routes, environment configuration and person-email migration are not present in this code snapshot.

Native densify: Home/Cash show stub USD balances when a named VA is active; Activity has kind filters + detail drawer; mobile uses a bottom nav.

Product direction (11 Sep): `/platform` is the native hub. **Phase 5a** adds TanStack Query, skeletons, an activity data grid, movement/yield charts, toasts, amount validation, and an error boundary. **Privy Phase 1–2** is in this app: set `NEXT_PUBLIC_PRIVY_APP_ID` (see `.env.local.example`). Without it, Crypto shows a not-configured state and Add money falls back to the XRPL demo widget. Enable Stripe onramp and Bridge deposits in the Privy Dashboard for live Add Funds. Palisade XRPL create is off unless `NEXT_PUBLIC_ENABLE_PALISADE_XRPL=true`. Connections and the explicit rail picker are on `/platform/connections`, Cash, and Add money / Cash out. Onramper and Rain/Visa are parked.
