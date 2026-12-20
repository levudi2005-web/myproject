# USaD Retention and Deletion Policy

No retention periods are silently assumed. Before production deployment,
approve the owner, purpose, period, archival mechanism, and deletion/anonymization
method for each table below.

## Policy decisions required

| Domain | Required policy |
|---|---|
| Login and authentication events | Retention period, IP/identifier pseudonymization, archive/export and purge schedule. |
| Security events | Severity-based retention, incident hold, access restriction and purge schedule. |
| Audit logs | Legal/accountability period, immutable export or archive, subject anonymization and purge. |
| Project activity | User-controlled project history and project purge behavior. |
| Project versions | Keep count/period, recovery-point exceptions, orphan cleanup and archive storage. |
| User policy acceptances | Minimum evidence period, pseudonymized identity, source-IP handling and final purge. |
| Notifications | Expiry cleanup and optional archive; notifications are operational data, not compliance evidence. |

## Soft and hard deletion

Ordinary project deletion is soft deletion. A hard-purge process must:

1. Lock the project and require current authorization.
2. Clear `latest_version_id`, `based_on_version_id`, and
   `restored_from_version_id` references in a consistent transaction.
3. Delete save state and version metadata according to approved retention.
4. Delete project-owned associations.
5. Delete project metadata.
6. Queue external-file cleanup after commit.

External cleanup is idempotent and reconciled by a separate job. Database
rollback must not imply that external files were removed.

## Policy acceptance evidence

Policy acceptance is retained only for the approved legal/accountability
period. Account deletion must not silently retain directly identifying
acceptance evidence. Use pseudonymization or a compliant privacy-safe audit
record, and document the exact period and deletion procedure.

## Authentication and session cleanup

Expired sessions, refresh tokens, remembered devices, OTP challenges, and
share links should be cleaned through bounded jobs, while revoked security
events and audit evidence retain their required history. Never purge a row
that is still needed for a security investigation or legal hold.
