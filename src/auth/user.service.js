const crypto = require('crypto');
const passwords = require('./password');

const MAX_INTENTOS = 5;
const MINUTOS_BLOQUEO = 15;
const DURACION_SESION = '8h';
const DURACION_SESION_SEGUNDOS = 8 * 60 * 60;

const loadJose = () => import('jose');
const operationalError = (message, status, code) => Object.assign(new Error(message), { status, code });

/**
 * Tokens de USUARIO (personas del administrador). Son distintos de los tokens de
 * aplicación: otra audiencia y typ "usuario", así que uno no sirve en lugar del otro.
 */
function createUserTokenService(authConfig, joseLoader = loadJose) {
  const audience = `${authConfig.audience}:usuarios`;
  return {
    async issue(usuario) {
      const jose = await joseLoader();
      return new jose.SignJWT({ typ: 'usuario', rol: usuario.rol })
        .setProtectedHeader({ alg: 'HS256', kid: authConfig.activeKid })
        .setIssuer(authConfig.issuer)
        .setSubject(String(usuario.id_usuario))
        .setAudience(audience)
        .setIssuedAt()
        .setExpirationTime(DURACION_SESION)
        .setJti(crypto.randomUUID())
        .sign(authConfig.keys.get(authConfig.activeKid));
    },
    async verify(token) {
      const jose = await joseLoader();
      const header = jose.decodeProtectedHeader(token);
      if (header.alg !== 'HS256' || typeof header.kid !== 'string' || !authConfig.keys.has(header.kid)) throw new Error('Token de usuario no válido');
      const { payload } = await jose.jwtVerify(token, authConfig.keys.get(header.kid), {
        algorithms: ['HS256'], issuer: authConfig.issuer, audience, requiredClaims: ['exp', 'sub'],
      });
      if (payload.typ !== 'usuario' || !/^[1-9]\d*$/.test(payload.sub)) throw new Error('Token de usuario no válido');
      return payload;
    },
  };
}

function createUserAuthService({ repository, tokenService, passwordService = passwords }) {
  return {
    async login({ email, password }) {
      const usuario = await repository.findForLogin(email);
      if (!usuario || !usuario.activo) {
        await passwordService.verifyDummy(password);
        throw operationalError('Correo o contraseña incorrectos.', 401, 'invalid_credentials');
      }
      if (Number(usuario.bloqueado)) {
        throw operationalError(`La cuenta está bloqueada por intentos fallidos. Intenta de nuevo en ${MINUTOS_BLOQUEO} minutos.`, 429, 'account_locked');
      }
      if (!(await passwordService.verifyPassword(password, usuario.password_hash))) {
        await repository.registerFailure(usuario.id_usuario, { maxIntentos: MAX_INTENTOS, minutosBloqueo: MINUTOS_BLOQUEO });
        throw operationalError('Correo o contraseña incorrectos.', 401, 'invalid_credentials');
      }
      await repository.registerSuccess(usuario.id_usuario);
      const { id_usuario, nombre, rol } = usuario;
      return {
        token: await tokenService.issue(usuario),
        expires_in: DURACION_SESION_SEGUNDOS,
        usuario: { id_usuario, nombre, email: usuario.email, rol },
      };
    },
  };
}

module.exports = { createUserTokenService, createUserAuthService, MAX_INTENTOS, MINUTOS_BLOQUEO };
