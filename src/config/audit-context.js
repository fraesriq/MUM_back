const { AsyncLocalStorage } = require('node:async_hooks');

/**
 * Contexto de auditoría por solicitud. Cuando un usuario autenticado hace un cambio,
 * la conexión MySQL recibe SET @log_responsable = <correo> y los triggers lo registran
 * en log_cambios. Ver src/config/database.js.
 */
const auditContext = new AsyncLocalStorage();

module.exports = { auditContext };
