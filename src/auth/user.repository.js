const database = require('../config/database');

const publicColumns = 'id_usuario, nombre, email, rol';

function createUserRepository({ db = database } = {}) {
  const findForLogin = async (email) => (await db.query(
    `SELECT id_usuario, nombre, email, rol, activo, password_hash,
            (bloqueado_hasta IS NOT NULL AND bloqueado_hasta > NOW()) AS bloqueado
     FROM usuario WHERE email = ?`, [email]))[0][0] || null;

  const findActiveById = async (id) => (await db.query(`SELECT ${publicColumns} FROM usuario WHERE id_usuario = ? AND activo = 1`, [id]))[0][0] || null;

  // En MySQL las asignaciones de SET se evalúan en orden: el IF ya ve el contador incrementado.
  const registerFailure = async (id, { maxIntentos, minutosBloqueo }) => {
    await db.query(
      `UPDATE usuario SET intentos_fallidos = intentos_fallidos + 1,
         bloqueado_hasta = IF(intentos_fallidos >= ?, NOW() + INTERVAL ? MINUTE, bloqueado_hasta)
       WHERE id_usuario = ?`, [maxIntentos, minutosBloqueo, id]);
  };

  const registerSuccess = async (id) => {
    await db.query('UPDATE usuario SET intentos_fallidos = 0, bloqueado_hasta = NULL, ultimo_acceso = NOW() WHERE id_usuario = ?', [id]);
  };

  const create = async ({ nombre, email, passwordHash, rol }) => {
    const [result] = await db.query('INSERT INTO usuario (nombre, email, password_hash, rol) VALUES (?, ?, ?, ?)', [nombre, email, passwordHash, rol]);
    return (await db.query(`SELECT ${publicColumns}, activo FROM usuario WHERE id_usuario = ?`, [result.insertId]))[0][0];
  };

  const list = async () => (await db.query(`SELECT ${publicColumns}, activo, ultimo_acceso, bloqueado_hasta, creado_en FROM usuario ORDER BY email`))[0];

  const updateByEmail = async (email, campos) => {
    const permitidos = Object.entries(campos).filter(([k]) => ['password_hash', 'rol', 'activo', 'nombre', 'intentos_fallidos', 'bloqueado_hasta'].includes(k));
    if (!permitidos.length) return false;
    const [result] = await db.query(`UPDATE usuario SET ${permitidos.map(([k]) => `${k} = ?`).join(', ')} WHERE email = ?`, [...permitidos.map(([, v]) => v), email]);
    return result.affectedRows > 0;
  };

  return { findForLogin, findActiveById, registerFailure, registerSuccess, create, list, updateByEmail };
}

module.exports = { createUserRepository, ...createUserRepository() };
