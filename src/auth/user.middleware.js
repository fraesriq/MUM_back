const { auditContext } = require('../config/audit-context');

const mensajes = {
  invalid_user_token: 'Debes iniciar sesión para continuar.',
  forbidden_role: 'Tu usuario no tiene permiso para esta acción.',
};
const noAutenticado = (res) => res.status(401).json({ error: 'invalid_user_token', message: mensajes.invalid_user_token });

/**
 * Lee "Authorization: Bearer <token de usuario>" si viene. Sin cabecera, sigue sin usuario
 * (las rutas públicas no lo necesitan). Con cabecera inválida, vencida o de un usuario
 * inactivo, responde 401. Se consulta la BD en cada solicitud: desactivar a un usuario
 * corta su acceso de inmediato.
 */
function createUserAuthenticator({ tokenService, repository }) {
  return async (req, res, next) => {
    const header = req.get('authorization');
    if (header === undefined) return next();
    const token = typeof header === 'string' && /^Bearer [A-Za-z0-9._-]+$/.test(header) ? header.slice(7) : null;
    if (!token) return noAutenticado(res);
    try {
      const payload = await tokenService.verify(token);
      const usuario = await repository.findActiveById(Number(payload.sub));
      if (!usuario) return noAutenticado(res);
      req.usuario = usuario;
      return next();
    } catch (error) {
      return noAutenticado(res);
    }
  };
}

/**
 * Exige una persona autenticada (req.usuario) y, si se indican, uno de los roles.
 * Lo que siga corre con su correo como responsable de auditoría (log_cambios).
 */
function requireUser(...roles) {
  return (req, res, next) => {
    const usuario = req.usuario;
    if (!usuario || typeof usuario.email !== 'string') return noAutenticado(res);
    if (roles.length && !roles.includes(usuario.rol)) return res.status(403).json({ error: 'forbidden_role', message: mensajes.forbidden_role });
    return auditContext.run({ responsable: usuario.email }, () => next());
  };
}

// Instancia por defecto, creada en la primera solicitud (cargar la app no exige variables de entorno).
let porDefecto;
function authenticateUser(req, res, next) {
  if (!porDefecto) {
    const { createAuthConfig } = require('./config');
    const { createUserTokenService } = require('./user.service');
    const authConfig = createAuthConfig(require('../config/env').auth);
    porDefecto = createUserAuthenticator({ tokenService: createUserTokenService(authConfig), repository: require('./user.repository') });
  }
  return porDefecto(req, res, next);
}

module.exports = { createUserAuthenticator, authenticateUser, requireUser };
