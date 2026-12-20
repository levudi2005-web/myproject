# USaD Security Requirements

## OTP and challenges

Numeric OTP and email/login OTP values are low entropy and must use keyed
HMAC-SHA-256 with a secret held in the deployment secret manager or protected
application environment, never SQL or Git. The digest stored in
`auth_challenges.challenge_hash` must not be a plain SHA-256 OTP digest.

- Default OTP lifetime: 5 minutes.
- Maximum verification attempts: 5.
- Resend cooldown: 60 seconds.
- Rate-limit independently by account and source.
- Consume or invalidate a challenge after successful use.
- Separate high-entropy password-reset tokens from numeric OTP handling.
- Track key/version identifiers outside the database if overlapping key
  rotation is required.
- Invalidate old challenges when a key is retired or when security policy
  requires challenge invalidation.

Database constraints cap `attempt_count` at 5. TTL, HMAC generation/validation,
resend cooldown, atomic attempt locking, key rotation, and rate limiting are
backend requirements.

## Ordinary account registration

See `ACCOUNT_REGISTRATION_SPEC.md` for the registration transaction and API
behavior. The static frontend demo only validates and simulates signup; it
does not create database users or deliver email OTP.

## Session and account state

Disable, delete, and restore transitions must revoke and restore sessions
atomically according to the account-state policy. Account status and
`deleted_at` are checked by the backend on every authenticated request.
Remembered-device, refresh-token, and session rows must be revoked together
with account disable/delete. Restored accounts require a fresh login.

## External identity

OAuth providers and subjects are linked only to an already authenticated user
or through a separately reviewed account-link flow. Provider subject is
immutable and uniquely identifies one account per provider. Email must not be
used as the merge key. Do not store provider access or refresh tokens unless
their explicit need and encryption process are approved.

## Share links

Only viewer share roles are enabled by default; editor requires explicit owner
selection. Owner is always non-shareable. New links require expiry, default to
7 days, and cannot exceed 30 days. Each request validates the digest, project,
expiry, and revocation state.

## Remembered-device lookup

Remembered-device lookup is always scoped to the known authenticated or
candidate `user_id`. The schema retains the composite uniqueness
`(user_id, device_token_hash)` and must not be changed to an application-wide
token lookup. The authentication service must verify the digest, expiry,
revocation state, account status, and `deleted_at` together. Any flow that
needs global token-to-account lookup requires a separate schema/design decision
and must switch to globally unique token digests.

## Secrets and Java mappings

- Store password hashes, challenge HMAC digests, session/refresh digests,
  remembered-device digests, share-link digests, and file checksums only.
- Never log raw bearer or password-reset tokens.
- Map database `BIGINT UNSIGNED` IDs to Java `BigInteger`, or intentionally
  restrict application-generated IDs to `Long.MAX_VALUE` and document that
  invariant. Keep the SQL and JDBC mapping consistent.
