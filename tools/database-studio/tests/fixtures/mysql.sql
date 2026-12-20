-- MySQL fixture — backticks, AUTO_INCREMENT, ENGINE, ENUM, composite keys, indexes
CREATE TABLE `tenants` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `code` VARCHAR(32) NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_tenants_code` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE `users` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `tenant_id` INT UNSIGNED NOT NULL,
  `email` VARCHAR(255) NOT NULL,
  `status` ENUM('pending', 'active', 'closed') NOT NULL DEFAULT 'pending',
  `manager_id` BIGINT NULL,
  `balance` DECIMAL(12,2) NOT NULL DEFAULT 0,
  `note` VARCHAR(255) DEFAULT 'n/a',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_users_tenant_email` (`tenant_id`, `email`),
  UNIQUE KEY `uq_users_tenant_id` (`tenant_id`, `id`),
  KEY `idx_users_tenant` (`tenant_id`),
  KEY `idx_users_manager` (`manager_id`),
  CONSTRAINT `fk_users_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT `fk_users_manager` FOREIGN KEY (`manager_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE `roles` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `code` VARCHAR(32) NOT NULL,
  `description` TEXT,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_roles_code` (`code`)
) ENGINE=InnoDB;

CREATE TABLE `user_roles` (
  `tenant_id` INT UNSIGNED NOT NULL,
  `user_id` BIGINT NOT NULL,
  `role_id` INT NOT NULL,
  `granted_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`tenant_id`, `user_id`, `role_id`),
  CONSTRAINT `fk_user_roles_user` FOREIGN KEY (`tenant_id`, `user_id`) REFERENCES `users` (`tenant_id`, `id`) ON DELETE CASCADE,
  CONSTRAINT `fk_user_roles_role` FOREIGN KEY (`role_id`) REFERENCES `roles` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE UNIQUE INDEX `uq_users_email` ON `users` (`email`);
CREATE INDEX `idx_roles_code` ON `roles` (`code`);

ALTER TABLE `users` ADD COLUMN `phone` VARCHAR(30) NULL;
ALTER TABLE `users` MODIFY COLUMN `note` VARCHAR(500) NOT NULL DEFAULT 'none';
ALTER TABLE `users` ADD CONSTRAINT `uq_users_phone` UNIQUE (`phone`);
ALTER TABLE `roles` CHANGE COLUMN `description` `role_description` VARCHAR(255) NULL;
ALTER TABLE `roles` RENAME TO `app_roles`;
ALTER TABLE `app_roles` RENAME TO `roles`;
ALTER TABLE `users` ADD INDEX `idx_users_status` (`status`);
ALTER TABLE `user_roles` DROP INDEX `idx_users_tenant`;
DROP TABLE IF EXISTS `legacy_import`;
