-- MariaDB fixture — backticks, AUTO_INCREMENT, JSON, ENUM, composite keys, MariaDB markers
/* MariaDB database fixture */
CREATE TABLE `tenants` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `code` VARCHAR(32) NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `settings` JSON DEFAULT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_tenants_code` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE `users` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `tenant_id` INT NOT NULL,
  `email` VARCHAR(255) NOT NULL,
  `status` ENUM('pending', 'active', 'closed') NOT NULL DEFAULT 'pending',
  `manager_id` BIGINT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_users_tenant_email` (`tenant_id`, `email`),
  UNIQUE KEY `uq_users_tenant_id` (`tenant_id`, `id`),
  KEY `idx_users_manager` (`manager_id`),
  CONSTRAINT `fk_users_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_users_manager` FOREIGN KEY (`manager_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE `roles` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `code` VARCHAR(32) NOT NULL,
  `description` VARCHAR(255) DEFAULT 'n/a',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_roles_code` (`code`)
) ENGINE=InnoDB;

CREATE TABLE `user_roles` (
  `tenant_id` INT NOT NULL,
  `user_id` BIGINT NOT NULL,
  `role_id` INT NOT NULL,
  `granted_at` DATETIME(6) NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`tenant_id`, `user_id`, `role_id`),
  CONSTRAINT `fk_user_roles_user` FOREIGN KEY (`tenant_id`, `user_id`) REFERENCES `users` (`tenant_id`, `id`) ON DELETE CASCADE,
  CONSTRAINT `fk_user_roles_role` FOREIGN KEY (`role_id`) REFERENCES `roles` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE UNIQUE INDEX `uq_users_email` ON `users` (`email`);
CREATE INDEX `idx_users_tenant` ON `users` (`tenant_id`);

ALTER TABLE `users` ADD COLUMN `phone` VARCHAR(30) NULL;
ALTER TABLE `users` ADD CONSTRAINT `uq_users_phone` UNIQUE (`phone`);
CREATE SEQUENCE `invoice_seq` START WITH 1000 INCREMENT BY 1;
