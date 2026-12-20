"use strict";

const mariadb = require("mariadb");
const { config } = require("./config");

let pool = null;

function buildPoolConfig() {
  const base = {
    database: config.db.database,
    user: config.db.user,
    password: config.db.password,
    connectionLimit: config.db.connectionLimit,
    acquireTimeout: 10000
  };
  if (config.db.socketPath) {
    return { ...base, socketPath: config.db.socketPath };
  }
  return { ...base, host: config.db.host, port: config.db.port };
}

function getPool() {
  if (!pool) pool = mariadb.createPool(buildPoolConfig());
  return pool;
}

async function query(sql, params = []) {
  return getPool().query(sql, params);
}

async function withTransaction(work) {
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (error) {
    try {
      await connection.rollback();
    } catch {
      // The original error is more useful than a rollback failure.
    }
    throw error;
  } finally {
    connection.release();
  }
}

async function closePool() {
  if (!pool) return;
  const current = pool;
  pool = null;
  await current.end();
}

module.exports = { getPool, query, withTransaction, closePool };
