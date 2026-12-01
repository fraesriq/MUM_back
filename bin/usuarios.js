#!/usr/bin/env node
/**
 * Administración de usuarios del administrador (tabla usuario).
 *   npm run usuario -- crear <email> "<nombre>" [administrador|editor] [clave]
 *   npm run usuario -- listar
 *   npm run usuario -- clave <email> [clave]  (sin clave, genera una aleatoria)
 *   npm run usuario -- rol <email> <administrador|editor>
 *   npm run usuario -- desactivar <email>
 *   npm run usuario -- activar <email>        (también quita el bloqueo por intentos)
 * Las contraseñas generadas se muestran una sola vez. Una clave indicada debe tener al menos 8 caracteres.
 */
const os = require('os');
const { auditContext } = require('../src/config/audit-context');
const database = require('../src/config/database');
const repository = require('../src/auth/user.repository');
const { hashPassword, generatePassword, passwordProblem } = require('../src/auth/password');

const ROLES = ['administrador', 'editor'];
const USO = 'Uso: crear <email> "<nombre>" [administrador|editor] [clave] | listar | clave <email> [clave] | rol <email> <rol> | desactivar <email> | activar <email>';

/** Usa la clave indicada (validada) o genera una. Devuelve [clave, generada]. */
function claveElegida(indicada) {
  if (indicada === undefined) return [generatePassword(), true];
  const limpia = indicada.trim();
  const problema = passwordProblem(limpia);
  if (problema) throw new Error(problema);
  return [limpia, false];
}
const normalizar = (email) => String(email || '').trim().toLowerCase();

async function main([comando, ...args]) {
  switch (comando) {
    case 'crear': {
      const [email, nombre, rol = 'editor', indicada] = args;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizar(email)) || !nombre?.trim() || !ROLES.includes(rol)) throw new Error(USO);
      const [password, generada] = claveElegida(indicada);
      const usuario = await repository.create({ nombre: nombre.trim(), email: normalizar(email), passwordHash: await hashPassword(password), rol });
      console.log(`Usuario creado: ${usuario.email} (${usuario.rol})`);
      if (generada) console.log(`Contraseña: ${password}
Guárdala ahora: no se vuelve a mostrar.`);
      break;
    }
    case 'listar':
      console.table((await repository.list()).map((u) => ({ ...u, activo: Boolean(u.activo) })));
      break;
    case 'clave': {
      const [password, generada] = claveElegida(args[1]);
      if (!(await repository.updateByEmail(normalizar(args[0]), { password_hash: await hashPassword(password), intentos_fallidos: 0, bloqueado_hasta: null }))) throw new Error('No existe ese usuario.');
      console.log(generada ? `Contraseña nueva: ${password}` : 'Contraseña actualizada.');
      break;
    }
    case 'rol':
      if (!ROLES.includes(args[1])) throw new Error(USO);
      if (!(await repository.updateByEmail(normalizar(args[0]), { rol: args[1] }))) throw new Error('No existe ese usuario.');
      console.log('Rol actualizado.');
      break;
    case 'desactivar':
    case 'activar': {
      const campos = comando === 'activar' ? { activo: 1, intentos_fallidos: 0, bloqueado_hasta: null } : { activo: 0 };
      if (!(await repository.updateByEmail(normalizar(args[0]), campos))) throw new Error('No existe ese usuario.');
      console.log(comando === 'activar' ? 'Usuario activado.' : 'Usuario desactivado.');
      break;
    }
    default:
      throw new Error(USO);
  }
}

auditContext
  .run({ responsable: `CLI usuarios (${os.userInfo().username})` }, () => main(process.argv.slice(2)))
  .catch((error) => {
    console.error(error.code === 'ER_DUP_ENTRY' ? 'Ya existe un usuario con ese correo.' : error.message);
    process.exitCode = 1;
  })
  .finally(() => database.end());
