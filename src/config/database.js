const mysql = require('mysql2/promise');
const env = require('./env');
const { auditContext } = require('./audit-context');

const pool = mysql.createPool({
  host: env.db.host,
  port: env.db.port,
  user: env.db.user,
  password: env.db.password,
  database: env.db.database,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});

const responsableActual = () => auditContext.getStore()?.responsable ?? null;

/**
 * Igual que el pool de mysql2, pero si la solicitud tiene un usuario autenticado
 * fija @log_responsable en la conexión antes de usarla, para que los triggers de
 * auditoría registren quién hizo el cambio. Sin usuario, se comporta como el pool.
 */
const database = {
  async query(sql, params) {
    const responsable = responsableActual();
    if (!responsable) return pool.query(sql, params);
    const connection = await pool.getConnection();
    try {
      await connection.query('SET @log_responsable = ?', [responsable]);
      return await connection.query(sql, params);
    } finally {
      await connection.query('SET @log_responsable = NULL').catch(() => {});
      connection.release();
    }
  },
  async getConnection() {
    const connection = await pool.getConnection();
    await connection.query('SET @log_responsable = ?', [responsableActual()]);
    return connection;
  },
  end: () => pool.end(),
  pool,
};

module.exports = database;
