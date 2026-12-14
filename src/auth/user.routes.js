const express = require('express');
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const validate = require('../middlewares/validate.middleware');
const { requireUser } = require('./user.middleware');

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('El correo no es válido').max(254),
  // Se ignoran espacios al inicio y al final (copiar/pegar, autocompletado). Las claves se crean sin ellos.
  password: z.string().trim().min(1, 'La contraseña es obligatoria').max(200),
}).strict();

// Límite por IP además del bloqueo por cuenta (5 intentos fallidos = 15 minutos).
const loginLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (req, res) => res.status(429).json({ error: 'too_many_requests', message: 'Demasiados intentos. Espera un minuto.' }),
});

let servicio;
function authService() {
  if (!servicio) {
    const { createAuthConfig } = require('./config');
    const { createUserTokenService, createUserAuthService } = require('./user.service');
    const authConfig = createAuthConfig(require('../config/env').auth);
    servicio = createUserAuthService({ repository: require('./user.repository'), tokenService: createUserTokenService(authConfig) });
  }
  return servicio;
}

function createUserRouter({ getService = authService, limiter = loginLimiter, requireUserMiddleware = requireUser } = {}) {
  const router = express.Router();
  router.post('/login', limiter, validate(loginSchema), async (req, res, next) => {
    try {
      res.json(await getService().login(req.body));
    } catch (error) {
      if (error.code) return res.status(error.status).json({ error: error.code, message: error.message });
      return next(error);
    }
  });
  router.get('/me', requireUserMiddleware(), (req, res) => res.json(req.usuario));
  return router;
}

module.exports = createUserRouter();
module.exports.createUserRouter = createUserRouter;
module.exports.loginSchema = loginSchema;
