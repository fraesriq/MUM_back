const assert = require('node:assert/strict');
const test = require('node:test');
const { createArchivosService } = require('../src/modules/archivos/archivos.service');
const { createArchivosRepository } = require('../src/modules/archivos/archivos.repository');
const { listQuerySchema, updateArchivoSchema, createArchivoSchema } = require('../src/modules/archivos/archivos.validation');
const { createR2Config } = require('../src/config/r2');

const env = {
  R2_ACCOUNT_ID: 'account-test', R2_ACCESS_KEY_ID: 'access-test', R2_SECRET_ACCESS_KEY: 'secret-test', R2_BUCKET_NAME: 'bucket-test',
  R2_SIGNED_UPLOAD_TTL_SECONDS: '300', R2_SIGNED_DOWNLOAD_TTL_SECONDS: '3600', R2_MAX_FILE_SIZE_BYTES: '10485760',
};
const fila = { id_archivo: 5, id_fuente: null, id_categoria: 2, tipo: 'foto', titulo: 'Garza', ruta: 'fauna/aves/garza.jpg', texto_alt: 'Garza', credito: 'MUM', permiso: 'pendiente', en_galeria_general: 0, orden_galeria: null };
const fakeR2 = (overrides = {}) => ({ createPresignedDownload: async (key) => `https://get.test/${key}`, ...overrides });

test('la lista de gestión agrega una URL firmada de vista previa a cada archivo', async () => {
  const service = createArchivosService({
    repository: { findAll: async () => ({ items: [fila], total: 1, page: 1, limit: 20 }) },
    r2Service: fakeR2(),
    getR2Config: () => createR2Config(env)(),
  });
  const result = await service.getAll({ page: 1, limit: 20 });
  assert.equal(result.total, 1);
  assert.equal(result.items[0].url, 'https://get.test/fauna/aves/garza.jpg');
  assert.equal(result.items[0].url_expires_in, 3600);
  assert.equal(result.items[0].id_categoria, 2);
});

test('si R2 no puede firmar, la gestión entrega el archivo sin URL en vez de fallar', async () => {
  const service = createArchivosService({
    repository: { findById: async () => fila },
    r2Service: fakeR2({ createPresignedDownload: async () => { throw new Error('r2 caído'); } }),
    getR2Config: () => createR2Config(env)(),
  });
  const item = await service.getById(5);
  assert.equal(item.url, null);
  assert.equal(item.titulo, 'Garza');
});

test('las asociaciones de un archivo inexistente responden 404', async () => {
  const service = createArchivosService({ repository: { findById: async () => undefined, findAssociations: async () => assert.fail('no debe consultar') }, r2Service: fakeR2(), getR2Config: () => createR2Config(env)() });
  await assert.rejects(service.getAssociations(99), (error) => error.status === 404);
});

test('el repositorio arma filtros de permiso, categoría y búsqueda con parámetros', async () => {
  const queries = [];
  const repository = createArchivosRepository({ db: { query: async (sql, params) => { queries.push({ sql, params }); return sql.startsWith('SELECT COUNT') ? [[{ total: 0 }]] : [[]]; } } });
  await repository.findAll({ tipo: 'foto', permiso: 'pendiente', categoria: 3, q: '50%_x', page: 2, limit: 10 });
  assert.match(queries[0].sql, /tipo = \? AND permiso = \? AND id_categoria = \? AND titulo LIKE \?/);
  assert.deepEqual(queries[0].params, ['foto', 'pendiente', 3, '%50\\%\\_x%', 10, 10]);
  queries.length = 0;
  await repository.findAll({ categoria: 'ninguna', page: 1, limit: 20 });
  assert.match(queries[0].sql, /WHERE id_categoria IS NULL/);
  assert.deepEqual(queries[0].params, [20, 0]);
});

test('el repositorio devuelve asociaciones con booleanos', async () => {
  const repository = createArchivosRepository({ db: { query: async (sql) => (sql.includes('especie_archivo')
    ? [[{ id_especie: 1, slug: 'garza', nombre_comun: 'Garza', id_categoria: 1, es_portada_ficha: 1, orden_carrusel: 0 }]]
    : [[{ id_lugar: 2, slug: 'poza', nombre: 'Poza', es_portada_lugar: 0, orden_carrusel: 1 }]]) } });
  const result = await repository.findAssociations(5);
  assert.equal(result.especies[0].es_portada_ficha, true);
  assert.equal(result.lugares[0].es_portada_lugar, false);
});

test('la validación acepta los nuevos filtros e id_categoria, y rechaza valores inválidos', () => {
  assert.deepEqual(listQuerySchema.parse({ permiso: 'autorizado', categoria: '2', q: '  garza ' }), { permiso: 'autorizado', categoria: 2, q: 'garza', page: 1, limit: 20 });
  assert.equal(listQuerySchema.parse({ categoria: 'ninguna' }).categoria, 'ninguna');
  assert.equal(listQuerySchema.parse({ q: '   ' }).q, undefined);
  assert.equal(listQuerySchema.safeParse({ categoria: '0' }).success, false);
  assert.equal(listQuerySchema.safeParse({ permiso: 'otro' }).success, false);
  assert.deepEqual(updateArchivoSchema.parse({ id_categoria: null }), { id_categoria: null });
  assert.equal(updateArchivoSchema.safeParse({ id_categoria: -1 }).success, false);
  assert.equal(createArchivoSchema.safeParse({ tipo: 'foto', titulo: 'x', texto_alt: 'x', credito: 'x', id_categoria: 3 }).success, true);
});
