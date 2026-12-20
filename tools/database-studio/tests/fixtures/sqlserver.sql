-- Microsoft SQL Server fixture — brackets, IDENTITY, NVARCHAR, GO batches, composite keys
CREATE TABLE [dbo].[tenants] (
  [id] INT IDENTITY(1,1) NOT NULL,
  [code] NVARCHAR(32) NOT NULL,
  [name] NVARCHAR(120) NOT NULL,
  [is_active] BIT NOT NULL DEFAULT ((1)),
  [created_at] DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  CONSTRAINT [PK_tenants] PRIMARY KEY CLUSTERED ([id]),
  CONSTRAINT [UQ_tenants_code] UNIQUE NONCLUSTERED ([code])
);
GO

CREATE TABLE [dbo].[users] (
  [id] BIGINT IDENTITY(1,1) NOT NULL,
  [tenant_id] INT NOT NULL,
  [email] NVARCHAR(255) NOT NULL,
  [score] DECIMAL(10,2) NOT NULL DEFAULT ((0)),
  [manager_id] BIGINT NULL,
  CONSTRAINT [PK_users] PRIMARY KEY CLUSTERED ([id]),
  CONSTRAINT [UQ_users_tenant_email] UNIQUE NONCLUSTERED ([tenant_id], [email]),
  CONSTRAINT [UQ_users_tenant_id] UNIQUE NONCLUSTERED ([tenant_id], [id]),
  CONSTRAINT [FK_users_tenant] FOREIGN KEY ([tenant_id]) REFERENCES [dbo].[tenants] ([id]) ON DELETE CASCADE,
  CONSTRAINT [FK_users_manager] FOREIGN KEY ([manager_id]) REFERENCES [dbo].[users] ([id])
);
GO

CREATE TABLE [dbo].[roles] (
  [id] INT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_roles] PRIMARY KEY,
  [code] NVARCHAR(32) NOT NULL CONSTRAINT [UQ_roles_code] UNIQUE,
  [description] NVARCHAR(MAX) NULL
);
GO

CREATE TABLE [dbo].[user_roles] (
  [tenant_id] INT NOT NULL,
  [user_id] BIGINT NOT NULL,
  [role_id] INT NOT NULL,
  [granted_at] DATETIME2 NULL DEFAULT SYSUTCDATETIME(),
  CONSTRAINT [PK_user_roles] PRIMARY KEY CLUSTERED ([tenant_id], [user_id], [role_id])
);
GO

ALTER TABLE [dbo].[user_roles] WITH CHECK ADD CONSTRAINT [FK_user_roles_user] FOREIGN KEY ([tenant_id], [user_id]) REFERENCES [dbo].[users] ([tenant_id], [id]) ON DELETE CASCADE;
GO
ALTER TABLE [dbo].[user_roles] WITH CHECK ADD CONSTRAINT [FK_user_roles_role] FOREIGN KEY ([role_id]) REFERENCES [dbo].[roles] ([id]);
GO
CREATE UNIQUE NONCLUSTERED INDEX [UQ_users_email] ON [dbo].[users] ([email]);
CREATE INDEX [IDX_users_tenant] ON [dbo].[users] ([tenant_id]);
ALTER TABLE [dbo].[users] ADD [phone] NVARCHAR(30) NULL;
ALTER TABLE [dbo].[users] ALTER COLUMN [email] NVARCHAR(320) NOT NULL;
GO
DROP TABLE IF EXISTS [dbo].[temp_import];
