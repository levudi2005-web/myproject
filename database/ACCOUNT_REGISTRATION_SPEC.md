# USaD Account Registration Specification

## Scope

This specification covers ordinary account registration for the future Java
backend. It does not make the current static frontend a real authentication
system.

## Registration fields

- `username`: 3–32 characters; ASCII letters, digits, underscore, dot or hyphen.
- `email`: maximum 254 characters; normalize for lookup while preserving the
  original display value only if product policy requires it.
- `password`: minimum 12 characters; require uppercase, lowercase, digit and
  special character.
- Policy acceptance: create `user_policy_acceptances` for the exact published
  terms/privacy/cookie versions accepted.

Do not store the registration password or reset OTP in plaintext.

## Database invariants

- `users.username` and `users.email` are unique.
- A new account starts as `pending_verification`.
- Password credentials are stored only as a modern Argon2id/bcrypt hash.
- Email verification uses `auth_challenges.purpose_code='email_otp'`.
- Challenge digests use keyed HMAC-SHA-256 with an external secret.
- Challenge lifetime is 5 minutes.
- Maximum attempts is 5.
- Resend cooldown is 60 seconds.
- Rate limit by account identifier and source/IP.
- Successful verification consumes the challenge and sets
  `users.email_verified_at`.
- A successful verification does not create sessions automatically unless a
  separately approved login flow does so.

## Backend transaction

Registration should atomically:

1. Normalize and validate username/email.
2. Enforce duplicate username/email checks and lock appropriately.
3. Create the `users` row.
4. Create `user_credentials` with the password hash.
5. Assign the standard `user` role.
6. Create the email-OTP challenge.
7. Record policy acceptance.
8. Audit the registration event.

Email delivery and external challenge storage are outside the database
transaction. If delivery fails, keep a bounded retryable challenge rather than
exposing account existence.

## Duplicate and enumeration behavior

- Return a generic response for username/email conflicts only when product
  policy allows account enumeration.
- Registration, login and forgot-password endpoints must not expose a
  distinguishable account-existence signal unless explicitly reviewed.
- Return validation errors for malformed local fields.

## OTP verification

- Generate at least 6 cryptographically random numeric digits.
- Store only keyed-HMAC digest and metadata.
- Use constant-time digest verification.
- Increment attempts atomically and invalidate at attempt five.
- Consume challenges after success and resend.
- Separate challenge purposes and high-entropy password-reset tokens.

## Static frontend behavior

The current `auth.html` signup flow is a demo:

- It validates username, email, password strength and consent.
- It checks demo duplicates in `localStorage`.
- It does not store passwords.
- It simulates a 6-digit email OTP and no real email delivery.
- It must not be presented as account creation or backend authentication.
