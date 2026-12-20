-- Project save-state and versioning triggers are intentionally omitted:
-- those invariants use transaction-scoped application logic.
--
-- The only triggers are the append-only guards for the hash-chained audit log.
-- They mirror database/migrations/V003__hardening_audit_mfa_storage.sql and are
-- provided here for reference/fresh-install parity.

DELIMITER $$

DROP TRIGGER IF EXISTS trg_audit_logs_no_update$$
CREATE TRIGGER trg_audit_logs_no_update
BEFORE UPDATE ON audit_logs
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'audit_logs is append-only: UPDATE is not allowed';
END$$

DROP TRIGGER IF EXISTS trg_audit_logs_no_delete$$
CREATE TRIGGER trg_audit_logs_no_delete
BEFORE DELETE ON audit_logs
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'audit_logs is append-only: DELETE is not allowed';
END$$

DROP TRIGGER IF EXISTS trg_audit_logs_require_chain$$
CREATE TRIGGER trg_audit_logs_require_chain
BEFORE INSERT ON audit_logs
FOR EACH ROW
BEGIN
  DECLARE head_hash CHAR(64) DEFAULT NULL;
  IF NEW.prev_hash IS NULL OR NEW.entry_hash IS NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'audit_logs insert rejected: prev_hash and entry_hash are required';
  END IF;
  IF NEW.prev_hash NOT REGEXP '^[0-9a-f]{64}$'
     OR NEW.entry_hash NOT REGEXP '^[0-9a-f]{64}$' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'audit_logs insert rejected: hash fields must be 64 lowercase hex characters';
  END IF;
  SELECT last_entry_hash INTO head_hash
    FROM audit_chain WHERE chain_id = 1 FOR UPDATE;
  IF head_hash IS NULL OR head_hash <> NEW.prev_hash THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'audit_logs insert rejected: prev_hash does not match audit_chain head';
  END IF;
END$$

DROP TRIGGER IF EXISTS trg_audit_chain_no_delete$$
DROP TRIGGER IF EXISTS trg_audit_chain_guard_update$$
CREATE TRIGGER trg_audit_chain_no_delete
BEFORE DELETE ON audit_chain
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'audit_chain is append-only: DELETE is not allowed';
END$$

DROP TRIGGER IF EXISTS trg_audit_chain_guard_update$$
CREATE TRIGGER trg_audit_chain_guard_update
BEFORE UPDATE ON audit_chain
FOR EACH ROW
BEGIN
  IF NEW.chain_id <> 1
     OR NEW.last_entry_hash NOT REGEXP '^[0-9a-f]{64}$' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'audit_chain update rejected: invalid chain head';
  END IF;
END$$

DELIMITER ;
