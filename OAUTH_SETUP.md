# USaD — Third-party sign-in setup (Google, Facebook, GitHub, Discord)

This document covers the four supported social sign-in providers. It separates
**code work that is already done in this repository** from **owner portal work
that needs real credentials** — nothing in this repository can create provider
apps or secrets for you.

## 1. What the code already does

- Providers: exactly `google`, `facebook`, `github`, `discord`
  (`ALLOWED_PROVIDERS` in `server/oauth-service.js`). `X` has been removed.
- Flow: Authorization Code flow. `state` is a random value plus an
  HMAC-SHA-256 signed cookie `usad_oauth_state` (HttpOnly, SameSite=Lax,
  Path=`/api/auth/oauth`, TTL `USAD_OAUTH_STATE_TTL_SECONDS`, default 600 s).
- PKCE `S256` for **Google** and **Discord** (both support it).
  Facebook and GitHub do not accept PKCE in their standard web flow.
- Google: OIDC `nonce` is sent and verified; the ID token is verified locally
  against Google JWKS (`https://www.googleapis.com/oauth2/v3/certs`, cached 1 h)
  with issuer/audience/expiry/nonce checks.
- Facebook: the user access token is verified with `debug_token` and must belong
  to our app id and to the same user id we read from `/me`.
- GitHub: profile from `/user`, primary **verified** email from `/user/emails`
  (requested scope `user:email`).
- Discord: profile from `/users/@me`; avatar URL built from the CDN; email must
  be `verified: true`.
- No provider access/refresh tokens are stored. Only `provider_code`,
  `provider_subject` (immutable), and refreshed profile metadata
  (`provider_email`, `provider_username`, `avatar_url`) live in
  `usad.user_external_identities` (migration V005).
- Accounts are matched by `(provider_code, provider_subject)` first. Existing
  USaD accounts are **never merged or linked automatically** just because the
  provider returns the same email: the login fails with `oauth_account_exists`
  and the user must sign in with an existing method and link the provider from
  the workspace (authenticated session = ownership verification).
- No synthetic emails: if the provider returns no verified email the login
  fails with `oauth_email_missing` instead of creating `@oauth.usad.local`.
- Linked-account management: `GET /api/auth/linked-accounts`,
  `POST /api/auth/oauth/{provider}/link`, `DELETE /api/auth/oauth/{provider}/link`
  (link state binds the signed-in user id and the SHA-256 of the session token;
  unlink is refused with `oauth_last_method` when no other sign-in method is
  left). UI lives in the "Tài khoản liên kết" card in `workspace.html`.
- Admin accounts remain blocked from both social login and linking.

## 2. What still requires owner portal work

1. Create the four provider apps and obtain client id/secret.
2. Register the callback URL for each provider (see §4).
3. Put the credentials into `/etc/usad/backend.env` (see §3) and restart
   `usad-backend`.
4. Complete any provider review (Meta "Live" mode, Google verification for
   sensitive scopes is not needed for `email profile`, Discord email scope is
   standard, GitHub OAuth App needs no review).

Until step 3 is done, `/api/auth/oauth/providers` reports all providers with
`enabled: false` and the UI buttons stay in the "chưa được cấu hình" state.

## 3. Environment variables

`/etc/usad/backend.env` (or `.env`) — provider-native names are preferred:

```dotenv
USAD_PUBLIC_URL=https://usad.duckdns.org

GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...

FACEBOOK_APP_ID=...
FACEBOOK_APP_SECRET=...

GITHUB_CLIENT_ID=...
GITHUB_CLIENT_SECRET=...

DISCORD_CLIENT_ID=...
DISCORD_CLIENT_SECRET=...
```

Legacy `USAD_OAUTH_<PROVIDER>_CLIENT_ID` / `_CLIENT_SECRET` names still work and
are used as a fallback. Optional overrides (all default correctly):

| Variable | Default |
| --- | --- |
| `USAD_OAUTH_<PROVIDER>_REDIRECT_URI` | `${USAD_PUBLIC_URL}/api/auth/oauth/<provider>/callback` |
| `USAD_OAUTH_GOOGLE_SCOPES` | `openid email profile` |
| `USAD_OAUTH_FACEBOOK_SCOPES` | `email,public_profile` |
| `USAD_OAUTH_FACEBOOK_GRAPH_VERSION` | `v23.0` |
| `USAD_OAUTH_GITHUB_SCOPES` | `read:user user:email` |
| `USAD_OAUTH_DISCORD_SCOPES` | `identify email` |

A provider is enabled only when client id, client secret and redirect URI are
all non-empty. After editing the file:

```bash
sudo systemctl restart usad-backend
curl -s https://usad.duckdns.org/api/auth/oauth/providers | jq
```

## 4. Per-provider portal steps

### Google (OpenID Connect)

1. Google Cloud Console → **Google Auth Platform → Clients → Create client**.
2. Application type: **Web application**; suggested name: `USaD Web`.
3. Authorised JavaScript origins: `https://usad.duckdns.org`.
4. Authorised redirect URI: `https://usad.duckdns.org/api/auth/oauth/google/callback`.
5. Scopes used at runtime: `openid email profile`.
6. Copy the client ID/secret into `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`.

### Facebook (Meta for Developers)

1. Meta for Developers → **My Apps → Create App** (type: Consumer / Business).
   Suggested display name: `USaD`.
2. Add the **Facebook Login** product, then in Settings add the valid OAuth
   redirect URI: `https://usad.duckdns.org/api/auth/oauth/facebook/callback`.
3. In **App settings → Basic** set:
   - App domains: `usad.duckdns.org`
   - Privacy Policy URL: `https://usad.duckdns.org/privacy.html`
   - Terms of Service URL: `https://usad.duckdns.org/terms.html`
   - User Data Deletion URL: `https://usad.duckdns.org/data-deletion.html`
   (data-deletion.html implements provider unlinking plus an authenticated
   account/data erasure request workflow, and lists the contact fallback).
4. Make sure the app has `email` and `public_profile` access (default).
5. Add `usad.duckdns.org` under **App settings → Basic → App domains**.
6. Switch the app to **Live** mode (Development mode only allows test users).
7. Copy the App ID / App Secret into `FACEBOOK_APP_ID` / `FACEBOOK_APP_SECRET`.

Note: Facebook requires HTTPS for the redirect URI and the token is verified
with `debug_token`, so a mismatched App ID is rejected.

### GitHub (OAuth App)

1. GitHub → **Settings → Developer settings → OAuth Apps → New OAuth App**.
2. Homepage URL: `https://usad.duckdns.org`.
3. Authorization callback URL:
   `https://usad.duckdns.org/api/auth/oauth/github/callback`.
4. Scopes requested at runtime: `read:user user:email`.
5. Register the app, generate a client secret, and put both into
   `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`.

GitHub only returns a public email if the user chose to expose it; the primary
**verified** address is taken from `/user/emails` instead.

### Discord (OAuth2)

1. Discord Developer Portal → **Applications → New Application**.
2. **OAuth2** tab: add redirect
   `https://usad.duckdns.org/api/auth/oauth/discord/callback`.
3. Scopes requested at runtime: `identify email` (PKCE `S256` is used).
4. Copy the Client ID and (Reset Secret) Client Secret into
   `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET`.

Discord returns `verified: false` for unverified accounts; those logins fail
with `oauth_email_missing` by design.

## 5. Callback URLs (summary)

| Provider | Redirect URI |
| --- | --- |
| Google | `https://usad.duckdns.org/api/auth/oauth/google/callback` |
| Facebook | `https://usad.duckdns.org/api/auth/oauth/facebook/callback` |
| GitHub | `https://usad.duckdns.org/api/auth/oauth/github/callback` |
| Discord | `https://usad.duckdns.org/api/auth/oauth/discord/callback` |

If you change `USAD_PUBLIC_URL`, update the four portal entries to match.

## 6. Verification checklist after adding credentials

1. `curl -s https://usad.duckdns.org/api/auth/oauth/providers` — all four show
   `"enabled": true` (never contains client secrets).
2. Open `/auth.html`, each button shows the ready dot; clicking it redirects to
   the correct provider authorize URL with `state` (and `code_challenge` for
   Google/Discord).
3. Complete a login with a normal (non-admin) account. Expected result: a
   user-portal session cookie is set and you are redirected to `next`
   (default `/workspace.html`).
4. Cancel a login at the provider — you should return to
   `/auth.html?oauth_error=oauth_denied` with a Vietnamese error message.
5. In `/workspace.html`, the **Tài khoản liên kết** card lists Google,
   Facebook, GitHub and Discord; link/unlink works and the last remaining
   sign-in method is refused (`oauth_last_method`).
6. An admin account trying social login is rejected with
   `admin_portal_required`.

## 7. Troubleshooting

| Error code | Typical cause |
| --- | --- |
| `oauth_not_configured` | client id/secret/redirect URI missing for that provider |
| `oauth_provider_error` | portal rejected the token or scope request (wrong secret, app in dev mode, redirect mismatch) |
| `oauth_state_invalid` / `oauth_state_mismatch` | stale state cookie, callback opened in another browser, or provider mismatch |
| `oauth_email_missing` | provider gave no verified email (Facebook permission removed, Discord unverified, GitHub hidden email without `user:email`) |
| `oauth_identity_in_use` | that provider account is already linked to another USaD user |
| `oauth_account_exists` | the verified email already belongs to a USaD account; sign in with the existing method and link instead |
| `oauth_last_method` | cannot unlink the only sign-in method |

## 8. Security notes

- State cookie is HMAC-signed; link states also bind the user id and the
  SHA-256 of the current session token, so a link callback cannot be replayed
  against a different session or browser.
- Tokens are kept in memory for the duration of the callback only; nothing is
  persisted to the database.
- The provider subject cannot be changed for an existing identity; unlinking
  sets `unlinked_at` and re-linking revives the same row.
- Every login, link, refresh and unlink writes an `audit_logs` entry with
  `provider` metadata only (never tokens or secrets).
- Rate limiting applies to start, callback, link and unlink endpoints.
