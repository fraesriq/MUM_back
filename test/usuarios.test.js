const assert = require('node:assert/strict');
const http = require('node:http');
const test = require('node:test');
const express = require('express');
const { hashPassword, verifyPassword, passwordProblem, generatePassword } = require('../src/auth/password');
const { createUserTokenService, createUserAuthService } = require('../src/auth/user.service');
const { createUserAuthenticator, requireUser } = require('../src/auth/user.middleware');
const { createUserRouter, loginSchema } = require('../src/auth/user.routes');
const { createAuthConfig } = require('../src/auth/config');
const { createJwtService } = require('../src/auth/jwt.service');
const { createUserRepository } = require('../src/auth/user.repository');
const { auditContext } = require('../src/config/audit-context');

const authConfig = createAuthConfig({ issuer: 'urn:mum:test', audience: 'urn:mum:api', activeKid: 'k1', keyRing: `k1:${Buffer.alloc(32, 7).toString('base64url')}` });
const editora = { id_usuario: 3, nombre: 'Editora', email: 'editora@mum.cl', rol: 'editor' };

function listen(app) { return new Promise((resolve) => { const server = http.createServer(app).listen(0, '127.0.0.1', () => resolve(server)); }); }
function request(server, method, path, { body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body && JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port: server.address().port, method, path, headers: { ...headers, ...(payload ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } : {}) } }, (res) => {
      let data = ''; res.on('data', (c) => { data += c; }); res.on('end', () => resolve({ status: res.statusCode, body: data ? JSON.parse(data) : null }));
    });
    req.once('error', reject); if (payload) req.write(payload); req.end();
  });
}

test('las contraseñas se guardan con scrypt y sal, y se verifican en tiempo constante', async () => {
  const hash = await hashPassword('una-clave-larga');
  assert.match(hash, /^scrypt\$16384\$8\$1\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/);
  assert.notEqual(hash, await hashPassword('una-clave-larga'), 'la sal cambia el hash');
  assert.equal(await verifyPassword('una-clave-larga', hash), true);
  assert.equal(await verifyPassword('otra-clave-larga', hash), false);
  assert.equal(await verifyPassword('una-clave-larga', 'texto-plano'), false);
  assert.equal(passwordProblem('corta'), 'La contraseña debe tener al menos 10 caracteres.');
  assert.equal(passwordProblem('suficientemente-larga'), null);
  assert.equal(generatePassword().length, 20);
});

test('el token de usuario no sirve como token de aplicación ni al revés', async () => {
  const users = createUserTokenService(authConfig);
  const apps = createJwtService(authConfig);
  const tokenUsuario = await users.issue(editora);
  assert.equal((await users.verify(tokenUsuario)).sub, '3');
  await assert.rejects(apps.verifyToken(tokenUsuario));
  const tokenApp = await apps.issueToken({ clientId: 'client-x', scopes: ['catalog:read'] });
  await assert.rejects(users.verify(tokenApp));
});

function fakeRepo(usuario) {
  const calls = { failures: 0, successes: 0 };
  return {
    calls,
    findForLogin: async (email) => (usuario && email === usuario.email ? usuario : null),
    registerFailure: async () => { calls.failures += 1; },
    registerSuccess: async () => { calls.successes += 1; },
  };
}

test('el login entrega token y datos públicos, sin el hash', async () => {
  const repository = fakeRepo({ ...editora, activo: 1, bloqueado: 0, password_hash: await hashPassword('clave-correcta-1') });
  const service = createUserAuthService({ repository, tokenService: createUserTokenService(authConfig) });
  const result = await service.login({ email: 'editora@mum.cl', password: 'clave-correcta-1' });
  assert.deepEqual(result.usuario, editora);
  assert.equal(result.expires_in, 8 * 60 * 60);
  assert.equal('password_hash' in result.usuario, false);
  assert.equal(repository.calls.successes, 1);
});

test('el login responde igual si el correo no existe o la clave es incorrecta, y cuenta los fallos', async () => {
  const repository = fakeRepo({ ...editora, activo: 1, bloqueado: 0, password_hash: await hashPassword('clave-correcta-1') });
  const service = createUserAuthService({ repository, tokenService: createUserTokenService(authConfig) });
  const noExiste = await service.login({ email: 'nadie@mum.cl', password: 'x' }).catch((e) => e);
  const malaClave = await service.login({ email: 'editora@mum.cl', password: 'clave-mala-123' }).catch((e) => e);
  assert.equal(noExiste.status, 401);
  assert.equal(malaClave.status, 401);
  assert.equal(noExiste.message, malaClave.message);
  assert.equal(repository.calls.failures, 1);
});

test('una cuenta bloqueada o inactiva no puede entrar aunque la clave sea correcta', async () => {
  const password_hash = await hashPassword('clave-correcta-1');
  const tokenService = createUserTokenService(authConfig);
  const bloqueada = await createUserAuthService({ repository: fakeRepo({ ...editora, activo: 1, bloqueado: 1, password_hash }), tokenService }).login({ email: editora.email, password: 'clave-correcta-1' }).catch((e) => e);
  const inactiva = await createUserAuthService({ repository: fakeRepo({ ...editora, activo: 0, bloqueado: 0, password_hash }), tokenService }).login({ email: editora.email, password: 'clave-correcta-1' }).catch((e) => e);
  assert.equal(bloqueada.status, 429);
  assert.equal(bloqueada.code, 'account_locked');
  assert.equal(inactiva.status, 401);
});

test('el repositorio bloquea por SQL al llegar al máximo de intentos', async () => {
  const queries = [];
  const repository = createUserRepository({ db: { query: async (sql, params) => { queries.push({ sql, params }); return [[]]; } } });
  await repository.registerFailure(3, { maxIntentos: 5, minutosBloqueo: 15 });
  assert.match(queries[0].sql, /intentos_fallidos = intentos_fallidos \+ 1,\s+bloqueado_hasta = IF\(intentos_fallidos >= \?, NOW\(\) \+ INTERVAL \? MINUTE, bloqueado_hasta\)/);
  assert.deepEqual(queries[0].params, [5, 15, 3]);
});

test('authenticateUser acepta solo tokens válidos de usuarios activos; sin cabecera sigue sin usuario', async () => {
  const tokenService = createUserTokenService(authConfig);
  const activos = new Map([[3, editora]]);
  const app = express();
  app.use(createUserAuthenticator({ tokenService, repository: { findActiveById: async (id) => activos.get(id) || null } }));
  app.get('/quien', (req, res) => res.json({ usuario: req.usuario?.email ?? null }));
  const server = await listen(app);
  try {
    const token = await tokenService.issue(editora);
    assert.deepEqual((await request(server, 'GET', '/quien')).body, { usuario: null });
    assert.deepEqual((await request(server, 'GET', '/quien', { headers: { authorization: `Bearer ${token}` } })).body, { usuario: 'editora@mum.cl' });
    assert.equal((await request(server, 'GET', '/quien', { headers: { authorization: 'Bearer basura' } })).status, 401);
    assert.equal((await request(server, 'GET', '/quien', { headers: { authorization: 'Basic abc' } })).status, 401);
    activos.delete(3);
    assert.equal((await request(server, 'GET', '/quien', { headers: { authorization: `Bearer ${token}` } })).status, 401, 'desactivar corta la sesión');
  } finally { server.close(); }
});

test('requireUser exige sesión, valida rol y fija el responsable de auditoría', async () => {
  const app = express();
  app.use((req, res, next) => { if (req.get('x-rol')) req.usuario = { ...editora, rol: req.get('x-rol') }; next(); });
  app.get('/editar', requireUser(), (req, res) => res.json({ responsable: auditContext.getStore()?.responsable }));
  app.get('/usuarios', requireUser('administrador'), (req, res) => res.json({ ok: true }));
  const server = await listen(app);
  try {
    assert.equal((await request(server, 'GET', '/editar')).status, 401);
    assert.deepEqual((await request(server, 'GET', '/editar', { headers: { 'x-rol': 'editor' } })).body, { responsable: 'editora@mum.cl' });
    assert.equal((await request(server, 'GET', '/usuarios', { headers: { 'x-rol': 'editor' } })).status, 403);
    assert.equal((await request(server, 'GET', '/usuarios', { headers: { 'x-rol': 'administrador' } })).status, 200);
  } finally { server.close(); }
});

test('la ruta de login valida el cuerpo y traduce credenciales inválidas sin filtrar detalles', async () => {
  assert.deepEqual(loginSchema.parse({ email: '  Editora@MUM.cl ', password: 'x' }), { email: 'editora@mum.cl', password: 'x' });
  assert.equal(loginSchema.safeParse({ email: 'no-es-correo', password: 'x' }).success, false);
  assert.equal(loginSchema.safeParse({ email: 'a@b.cl', password: 'x', rol: 'administrador' }).success, false);
  const service = { login: async ({ password }) => { if (password !== 'ok') throw Object.assign(new Error('Correo o contraseña incorrectos.'), { status: 401, code: 'invalid_credentials' }); return { token: 't', usuario: editora }; } };
  const app = express(); app.use(express.json());
  app.use(createUserRouter({ getService: () => service, limiter: (req, res, next) => next(), requireUserMiddleware: () => (req, res) => res.json(req.usuario ?? null) }));
  app.use((error, req, res, next) => res.status(error.status || 500).json({ message: error.message }));
  const server = await listen(app);
  try {
    assert.equal((await request(server, 'POST', '/login', { body: { email: 'a@b.cl' } })).status, 400);
    const mala = await request(server, 'POST', '/login', { body: { email: 'a@b.cl', password: 'mala' } });
    assert.deepEqual(mala, { status: 401, body: { error: 'invalid_credentials', message: 'Correo o contraseña incorrectos.' } });
    assert.equal((await request(server, 'POST', '/login', { body: { email: 'a@b.cl', password: 'ok' } })).body.token, 't');
  } finally { server.close(); }
});
