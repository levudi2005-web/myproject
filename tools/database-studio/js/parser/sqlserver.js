// Microsoft SQL Server dialect adapter.
import { parseStatementWithFallback } from "./adapter-common.js";

export const id = "sqlserver";
export const label = "Microsoft SQL Server";
export const capabilities = {
  library: "node-sql-parser/build/transactsql.js",
  nspDatabase: "TransactSQL",
  dbmlFormat: "mssql",
  quote: "[ ]",
  identity: "IDENTITY(seed, increment)",
  testedSyntax: [
    "CREATE TABLE [schema].[table] with bracketed identifiers",
    "IDENTITY(1,1), NVARCHAR, DECIMAL(p,s), DEFAULT ((0))",
    "Composite PRIMARY KEY CLUSTERED, UNIQUE, FOREIGN KEY with ON DELETE/ON UPDATE",
    "ALTER TABLE ... WITH CHECK ADD CONSTRAINT, ALTER COLUMN type NULL/NOT NULL, ADD COLUMN",
    "CREATE [UNIQUE] [CLUSTERED] INDEX, DROP TABLE/INDEX, GO batch separator"
  ],
  knownLimits: [
    "ALTER TABLE ... ADD CONSTRAINT FOREIGN KEY with ON DELETE falls back to the built-in parser (node-sql-parser rejects it)",
    "EXEC sp_addextendedproperty / sp_rename are skipped with a warning",
    "Computed columns, filtered indexes and temporal tables are not represented",
    "Views, triggers, procedures and functions are skipped with a warning"
  ]
};

export async function parseStatement(statementText, context = {}) {
  return parseStatementWithFallback(statementText, {
    dialect: id,
    nspDatabase: "TransactSQL",
    dbmlFormat: "mssql",
    useLibraries: context.useLibraries !== false,
    nspParse: context.nspParse,
    dbmlParse: context.dbmlParse
  });
}
