const crypto = require('crypto');
const { promisify } = require('util');

const scrypt = promisify(crypto.scrypt);
const N = 16384;
const R = 8;
const P = 1;
const KEYLEN = 64;
const MAXMEM = 64 * 1024 * 1024;
const MIN_LARGO = 10;
const MAX_LARGO = 200;

/** Hash scrypt con sal aleatoria: "scrypt$N$r$p$sal$hash" (base64url). */
async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt, KEYLEN, { N, r: R, p: P, maxmem: MAXMEM });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

/** Compara en tiempo constante. Un hash con formato inválido nunca coincide. */
async function verifyPassword(password, stored) {
  const partes = typeof stored === 'string' ? stored.split('$') : [];
  if (partes.length !== 6 || partes[0] !== 'scrypt') return false;
  const [n, r, p] = partes.slice(1, 4).map(Number);
  if (![n, r, p].every(Number.isInteger) || n > 1 << 20) return false;
  const salt = Buffer.from(partes[4], 'base64url');
  const esperado = Buffer.from(partes[5], 'base64url');
  if (!salt.length || !esperado.length) return false;
  const actual = await scrypt(String(password), salt, esperado.length, { N: n, r, p, maxmem: MAXMEM });
  return crypto.timingSafeEqual(actual, esperado);
}

// Hash de relleno: cuando el correo no existe se verifica igual, para no revelar
// por el tiempo de respuesta qué correos están registrados.
let relleno;
async function verifyDummy(password) {
  relleno ??= await hashPassword(crypto.randomBytes(16).toString('hex'));
  await verifyPassword(password, relleno);
  return false;
}

function passwordProblem(password) {
  if (typeof password !== 'string' || password.length < MIN_LARGO) return `La contraseña debe tener al menos ${MIN_LARGO} caracteres.`;
  if (password.length > MAX_LARGO) return `La contraseña no puede superar ${MAX_LARGO} caracteres.`;
  return null;
}

/** Contraseña aleatoria de 20 caracteres, para altas y restablecimientos. */
const generatePassword = () => crypto.randomBytes(15).toString('base64url');

module.exports = { hashPassword, verifyPassword, verifyDummy, passwordProblem, generatePassword };
