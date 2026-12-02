# One-time setup

Everything RUSHES needs outside this repo, in order. Names in `code` are exact. Secrets go in the place named and
nowhere else: never in git, never in the app (only `EXPO_PUBLIC_` values are built into it, and those are public).

## 1. Supabase project

1. supabase.com > New project, name `rushes`. Free plan for the test week, Pro before any public invite. The project
   ref is the id in the dashboard URL.
2. From the repo root:
   ```sh
   npx supabase login
   npx supabase link --project-ref <ref>
   npx supabase db push                      # supabase/migrations: tables, rules, the eight styles, the limits
   ```
3. Project Settings > API Keys: note the project URL, the anon (publishable) key and the service role (secret) key.

## 2. Media bucket (Cloudflare R2)

1. Cloudflare dashboard > R2 > Create bucket, e.g. `rushes-media`. (R2 asks for a payment method on the account even
   on the free tier.)
2. The bucket > Settings > Object lifecycle rules > Add rule: prefix `raw/`, delete objects after **3 days**. It
   clears raw clips of jobs that timed out, which the worker never sees again.
3. R2 > Manage API tokens > Create API token: permission **Object Read & Write**, applied to this bucket only. Keep
   the Access Key ID and Secret Access Key. The endpoint is `https://<account id>.r2.cloudflarestorage.com`; the
   region is `auto`.
4. Give the functions the bucket:
   ```sh
   npx supabase secrets set S3_ENDPOINT=https://<account id>.r2.cloudflarestorage.com S3_REGION=auto \
     S3_BUCKET=rushes-media S3_ACCESS_KEY_ID=... S3_SECRET_ACCESS_KEY=...
   ```
5. Deploy the functions (they check the caller's token themselves; `supabase/config.toml` turns the gateway check off):
   ```sh
   npx supabase functions deploy media
   npx supabase functions deploy account
   ```

## 3. Google sign-in

console.cloud.google.com > APIs & Services > Credentials (OAuth consent screen first, External, app name RUSHES):

1. Create OAuth client ID, type **iOS**, bundle id `com.konradfischer.rushes`. Its client id goes to:
   - `mobile/.env` as `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` (it also makes the app's Google URL scheme)
   - Supabase > Authentication > Sign In / Providers > Google > Client IDs
2. Create OAuth client ID, type **Web application** (no redirect URIs needed). Its client id goes to:
   - `mobile/.env` as `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`
   - the same Supabase Client IDs field, first: `<web id>,<ios id>`; its secret in Client Secret
3. In the Supabase Google provider turn on **Skip nonce checks** (the iOS Google SDK adds a nonce the app cannot see),
   then Enable.

## 4. Sign in with Apple

1. developer.apple.com > Certificates, Identifiers & Profiles > Identifiers > `com.konradfischer.rushes` (create it if
   missing) > tick **Sign in with Apple** > Save. The app's entitlement comes from `usesAppleSignIn` in
   `mobile/app.config.js`.
2. Supabase > Authentication > Sign In / Providers > Apple: Client IDs `com.konradfischer.rushes`, Enable. Native
   sign-in needs no secret key there.
3. Optional, so Delete account also revokes the Apple sign-in (Apple asks for it): Keys > + > Sign in with Apple
   (primary App ID `com.konradfischer.rushes`) > download `AuthKey_<key id>.p8` once, then:
   ```sh
   npx supabase secrets set APPLE_TEAM_ID=... APPLE_KEY_ID=... APPLE_CLIENT_ID=com.konradfischer.rushes \
     APPLE_P8="$(cat AuthKey_<key id>.p8)"
   ```
4. Leave **Email** on under Providers: the dev-only test sign-in uses it.

Sign in with Apple only works in a build signed with your team (a device, or a simulator build signed in Xcode). The
unsigned simulator build uses the dev sign-in instead.

## 5. `mobile/.env`

```sh
cp mobile/.env.example mobile/.env
```

| Name | Value |
|---|---|
| `EXPO_PUBLIC_SUPABASE_URL` | `https://<ref>.supabase.co` |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | the anon (publishable) key |
| `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` | the iOS client id (empty: no Google button, no Google plugin) |
| `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` | the web client id |

Then prebuild again (`mobile/README.md`): the Google URL scheme is baked into the native project.

## 6. `engine/.env` (the worker; on the Mac and, through deploy-dell, the Dell)

Add, next to the engine's own keys:

| Name | Value |
|---|---|
| `SUPABASE_URL` | `https://<ref>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | the service role key |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | the same five values as step 2 |
| `WORKER_NAME` | optional, e.g. `dell` |

The worker names any that are missing when it starts.

## 7. Test accounts

```sh
SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=... TEST_PASSWORD=<pick one> \
  node supabase/seed-test-users.mjs
```

`rushes-test-a@example.com` and `rushes-test-b@example.com` are friends, `rushes-test-c@example.com` is a stranger,
all with `TEST_PASSWORD` and AI consent given. Sign in with them through the dev sign-in on the app's sign-in page.

## 8. Start the worker

On the Mac: `cd engine/worker && npm ci && cd .. && node worker/worker.mjs`.

On the Dell, after `./deploy/deploy-dell.sh`, once: `cd C:\Users\konra\rushes-engine\worker; npm.cmd ci --no-audit
--no-fund`, then `cd C:\Users\konra\rushes-engine; powershell -ExecutionPolicy Bypass -File worker\start-worker.ps1`.

On start it adds every engine style (Quandale and Family Guy included) to the `genres` table.

## 9. First check

Simulator, test account a: make a reel from the simulator's photos, see it on Home, post it. Test account b sees it;
test account c does not.
