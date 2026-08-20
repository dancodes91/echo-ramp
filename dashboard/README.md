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

Person login is still the open ADR in `docs/ACCOUNTS.md`. Native pages mint a local `/v1/dev/sessions` token for `platform_ubo`.

Native densify: Home/Cash show stub USD balances when a named VA is active; Activity has kind filters + detail drawer; Apps shelf (top bar) is Coming soon until Palisade EVM; mobile uses a bottom nav.
