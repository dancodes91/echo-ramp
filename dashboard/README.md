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

### Person login (Cognito magic links)

Set on the API (`echo-ramp/.env`):

- `COGNITO_USER_POOL_ID`
- `COGNITO_CLIENT_ID`
- `COGNITO_REGION` (default `eu-west-1`)
- Optional `ECHO_PLATFORM_INTEGRATOR_ID` (defaults to Dev Integrator in stub)

Pool requirements: email alias, passwordless app client, callback URL `https://<dashboard>/platform/auth` (and local `http://localhost:3001/platform/auth`). Magic-link email is sent by the existing Cognito passwordless stack (SES + Lambda); Echo Ramp only verifies ID tokens and mints Client JWTs.

Flow: `/platform/auth` → Amplify signup (hidden random password) + `requestSignInLink` → Cognito ID token → `POST /v1/client/auth/session` → `client_token` in `sessionStorage`.

Without Cognito env, `/platform/auth` shows a local-stub note and PlatformProvider still boots via `/v1/dev/sessions` so demos do not hard-break. Ramp Console continues to use `/v1/dev/sessions`.

Optional Palisade on the native app: set `NEXT_PUBLIC_PALISADE_CLIENT_ID` (and related `NEXT_PUBLIC_PALISADE_*` / `NEXT_PUBLIC_XRPL_*`) in the dashboard env. Without a client id, Crypto falls back to manual XRPL registration and Move confirms with a stub hash.

Native densify: Home/Cash show stub USD balances when a named VA is active; Activity has kind filters + detail drawer; Apps shelf (top bar) is Coming soon until Palisade EVM; mobile uses a bottom nav.
