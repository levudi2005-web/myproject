# USaD Backend Authorization Specification

This specification applies to the future Java backend and is required before
project APIs are deployed. SQL stores relationships but does not enforce
row-level project isolation.

## Authentication state

For every request, resolve the account and require `account_statuses.can_authenticate=1`
and `users.deleted_at IS NULL`. Also verify session and refresh-token validity,
revocation, and expiry. Disable/delete operations revoke sessions, remembered
devices, and refresh tokens in the same database transaction. Restore requires
a new login and must not revive old sessions.

## Central authorization policy

Implement one authorization service used by every endpoint and repository
operation. It accepts the authenticated principal and a project/resource action,
loads the project and active authorization rows, and returns one policy decision.

Roles:

- Owner: project owner only, plus an active `owner` project membership.
- Editor member: active project membership with editor role.
- Viewer member: active project membership with viewer role.
- Share viewer/editor: valid, non-revoked, unexpired bearer link only.
- Administrator: only an active global admin role with the corresponding global
  permission; an admin must not bypass project/resource-specific audit or privacy
  rules implicitly.
- Unrelated/unauthenticated: no project access.

## Required resource coverage

Authorize every project operation: read, update, soft delete, hard purge,
membership, sharing, settings, objects, versions, recovery, saves, assets,
files, imports, exports, tags, and activity.

Never infer authorization from `project_id` alone. Repository queries should
include project/actor predicates where practical as defense in depth.

## Result behavior

- Return `401` when authentication is absent or invalid.
- Return `403` for an authenticated principal that is known not to have
  permission when the API intentionally reveals a resource.
- Return `404` for unknown or unrelated project resources when existence
  disclosure must be avoided. Use this consistently for project/object/version
  routes.
- Never place raw share tokens or authorization details in logs or error bodies.

## Share-link rules

- Generate a cryptographically random 256-bit-or-more token.
- Store only its 64-character digest.
- Default expiry is 7 days; maximum is 30 days.
- The service requires an explicit expiry, rejects owner role, and requires
  `project_roles.is_shareable=1`.
- Editor selection is only allowed when explicitly selected by the project
  owner.
- On every request, verify token digest, project status/deletion state,
  `revoked_at`, and expiry.
- Record creation, revocation, and appropriate use events. Never audit the
  raw token.

## Cross-row invariants

Use transactions for:

- Owner plus owner membership creation.
- Membership role and status changes.
- Project-tag assignment: tag owner must own the project.
- Project/object permission scope consistency.
- Account disable/delete and session revocation.
- Share-link creation/revoke.
- Project-object parent changes; reject `parent_object_id = object_id` and
  indirect cycles.

The database's foreign keys verify identity and referential existence, but they
do not implement these cross-row rules.

## Test matrix

Test owner, editor, viewer, share viewer/editor, administrator, unrelated user,
unauthenticated user, expired/revoked link, deleted/disabled account, deleted
project, and IDOR attempts across every resource route. Add negative tests for
owner-share role and nullable project/actor references.
