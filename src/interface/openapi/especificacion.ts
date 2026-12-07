import { z } from 'zod';
import { ESTADOS_ENTRADA, TIPOS_PAGO } from '../../domain/entities/Negocio';
import { ROLES } from '../../domain/Rol';
import { RUTA_A_ESTADO } from '../../domain/maquinaEstados';
import { loginDto, refreshDto, registroDto } from '../http/dto';
import {
  entradaOperacionDto,
  liquidacionOperacionDto,
  ventaOperacionDto,
} from '../http/dto-operaciones';
import { describirRecursos, type RecursoDocumentado } from '../routes/recursos.routes';

/** Tipo mínimo de un esquema JSON / objeto OpenAPI (la especificación es un documento JSON). */
export type Objeto = Record<string, unknown>;

const ROL_LEGIBLE: Record<string, string> = {
  administrador_bodega: 'administrador',
  cajero_bascula: 'cajero de báscula',
  encargado_anden: 'encargado de andén',
  productor: 'productor',
};

/** Quita del esquema lo que Swagger UI no necesita (patrones enormes) y completa los vacíos. */
function limpiar(valor: unknown): unknown {
  if (Array.isArray(valor)) return valor.map(limpiar);
  if (valor === null || typeof valor !== 'object') return valor;
  const origen = valor as Objeto;
  if (Object.keys(origen).length === 0) return { type: 'string', format: 'date-time' };
  const salida: Objeto = {};
  for (const [clave, contenido] of Object.entries(origen)) {
    if (clave === '$schema') continue;
    if (clave === 'pattern' && origen.format === 'date') continue;
    salida[clave] = limpiar(contenido);
  }
  return salida;
}

/** Convierte un esquema Zod (el mismo que valida la API) en un esquema OpenAPI 3.0. */
export function esquemaDe(dto: z.ZodType): Objeto {
  return limpiar(
    z.toJSONSchema(dto, { target: 'openapi-3.0', io: 'input', unrepresentable: 'any' }),
  ) as Objeto;
}

const ref = (nombre: string): Objeto => ({ $ref: `#/components/schemas/${nombre}` });
const respuestaRef = (nombre: string): Objeto => ({ $ref: `#/components/responses/${nombre}` });
const cuerpoJson = (esquema: Objeto, requerido = true): Objeto => ({
  required: requerido,
  content: { 'application/json': { schema: esquema } },
});
const ok = (descripcion: string, esquema: Objeto): Objeto => ({
  description: descripcion,
  content: { 'application/json': { schema: esquema } },
});
const parametroRuta = (nombre: string, descripcion: string): Objeto => ({
  name: nombre,
  in: 'path',
  required: true,
  description: descripcion,
  schema: { type: 'integer', minimum: 1, maximum: 2147483647 },
});
const parametroConsulta = (nombre: string, esquema: Objeto, descripcion: string): Objeto => ({
  name: nombre,
  in: 'query',
  required: false,
  description: descripcion,
  schema: esquema,
});
const roles = (lista: readonly string[]): string =>
  `Roles permitidos: ${lista.map((r) => ROL_LEGIBLE[r] ?? r).join(', ')}.`;

const PAGINACION: Objeto[] = [
  parametroConsulta('page', { type: 'integer', minimum: 1, default: 1 }, 'Número de página.'),
  parametroConsulta(
    'limit',
    { type: 'integer', minimum: 1, maximum: 100, default: 10 },
    'Registros por página (máximo 100).',
  ),
];

const FECHAS: Objeto[] = [
  parametroConsulta('desde', { type: 'string', format: 'date' }, 'Fecha inicial (AAAA-MM-DD).'),
  parametroConsulta('hasta', { type: 'string', format: 'date' }, 'Fecha final (AAAA-MM-DD).'),
];

const FILTROS_REPORTE: Objeto[] = [
  ...FECHAS,
  parametroConsulta('productor', { type: 'integer', minimum: 1 }, 'Filtra por productor.'),
  parametroConsulta('producto', { type: 'integer', minimum: 1 }, 'Filtra por producto.'),
];

const ESTANDAR_PROTEGIDO = {
  security: [{ BearerAuth: [] }],
  responses: {
    '401': respuestaRef('NoAutenticado'),
    '403': respuestaRef('SinPermiso'),
  },
};

function respuestas(...extra: Array<[string, Objeto]>): Objeto {
  return { ...ESTANDAR_PROTEGIDO.responses, ...Object.fromEntries(extra) };
}

const proteger = (operacion: Objeto): Objeto => ({
  ...operacion,
  security: ESTANDAR_PROTEGIDO.security,
});

const FECHA_HORA = { type: 'string', format: 'date-time' };
const BASE = {
  id: { type: 'integer', example: 1 },
  creadoEn: FECHA_HORA,
  eliminadoEn: { ...FECHA_HORA, nullable: true },
};

function entidad(propiedades: Objeto): Objeto {
  return { type: 'object', properties: { ...BASE, ...propiedades } };
}

/** Esquemas de las respuestas (lo que devuelve la API). */
function esquemasDeRespuesta(): Record<string, Objeto> {
  const pagina = (nombre: string, descripcion: string): Objeto => ({
    type: 'object',
    description: descripcion,
    properties: {
      data: { type: 'array', items: ref(nombre) },
      page: { type: 'integer', example: 1 },
      limit: { type: 'integer', example: 10 },
      total: { type: 'integer', example: 42 },
      totalPages: { type: 'integer', example: 5 },
      pagination: {
        type: 'object',
        properties: {
          page: { type: 'integer' },
          limit: { type: 'integer' },
          total: { type: 'integer' },
          totalPages: { type: 'integer' },
        },
      },
    },
  });

  return {
    Error: {
      type: 'object',
      required: ['error'],
      properties: {
        error: { type: 'string', example: 'Datos inválidos' },
        detalles: {
          description: 'Detalle del error (por ejemplo, los campos que no pasaron la validación).',
          example: [{ campo: 'email', mensaje: 'Invalid email address' }],
        },
      },
    },
    Usuario: {
      type: 'object',
      properties: {
        id: { type: 'integer' },
        nombre: { type: 'string' },
        email: { type: 'string', format: 'email' },
        rol: { type: 'string', enum: [...ROLES] },
        activo: { type: 'boolean' },
        creadoEn: FECHA_HORA,
      },
    },
    Sesion: {
      type: 'object',
      properties: {
        tokenType: { type: 'string', example: 'Bearer' },
        expiresIn: { type: 'string', example: '15m' },
        accessToken: { type: 'string', description: 'JWT de acceso.' },
        refreshToken: { type: 'string', description: 'JWT para renovar la sesión.' },
        usuario: ref('Usuario'),
      },
    },
    Productor: entidad({
      nombre: { type: 'string' },
      rfc: { type: 'string', example: 'XAXX010101000' },
      telefono: { type: 'string', nullable: true },
    }),
    ProductoAgricola: entidad({
      nombre: { type: 'string', example: 'Tomate rojo' },
      categoria: { type: 'string', enum: ['fruta', 'verdura', 'cebolla', 'otro'] },
      unidad: { type: 'string', enum: ['caja', 'arpia', 'kg'] },
    }),
    EntradaConsignacion: entidad({
      productorId: { type: 'integer' },
      fecha: { type: 'string', format: 'date' },
      estado: { type: 'string', enum: [...ESTADOS_ENTRADA] },
      observaciones: { type: 'string', nullable: true },
    }),
    TarimaLote: entidad({
      entradaId: { type: 'integer' },
      productoId: { type: 'integer' },
      productorId: { type: 'integer' },
      cantidadCajas: { type: 'integer' },
      pesoKg: { type: 'number', nullable: true },
      precioUnitario: { type: 'number', nullable: true },
      frescura: { type: 'integer', minimum: 1, maximum: 5 },
    }),
    VentaMayoreo: entidad({
      tarimaLoteId: { type: 'integer' },
      cantidadCajas: { type: 'integer' },
      precioUnitario: { type: 'number' },
      total: { type: 'number', description: 'Cajas x precio unitario (lo calcula el servidor).' },
      tipoPago: { type: 'string', enum: [...TIPOS_PAGO] },
      fecha: FECHA_HORA,
      clienteNombre: { type: 'string', nullable: true },
    }),
    LiquidacionProductor: entidad({
      productorId: { type: 'integer' },
      entradaId: { type: 'integer' },
      fecha: { type: 'string', format: 'date' },
      totalBruto: { type: 'number' },
      comisionPorcentaje: { type: 'number' },
      comision: { type: 'number' },
      mermas: { type: 'number' },
      anticipos: { type: 'number' },
      descuentos: { type: 'number' },
      totalNeto: { type: 'number' },
    }),
    EntradaConLotes: {
      type: 'object',
      description:
        'Entrada de consignación junto con los lotes registrados en la misma transacción.',
      properties: {
        entrada: ref('EntradaConsignacion'),
        lotes: { type: 'array', items: ref('TarimaLote') },
      },
    },
    PaginaProductores: pagina('Productor', 'Página de productores.'),
    PaginaProductos: pagina('ProductoAgricola', 'Página de productos agrícolas.'),
    PaginaEntradas: pagina('EntradaConsignacion', 'Página de entradas de consignación.'),
    PaginaLotes: pagina('TarimaLote', 'Página de lotes.'),
    PaginaVentas: pagina('VentaMayoreo', 'Página de ventas de mayoreo.'),
    PaginaLiquidaciones: pagina('LiquidacionProductor', 'Página de liquidaciones.'),
    Paginado: {
      type: 'object',
      description: 'Respuesta paginada genérica.',
      properties: {
        data: { type: 'array', items: { type: 'object' } },
        page: { type: 'integer' },
        limit: { type: 'integer' },
        total: { type: 'integer' },
        totalPages: { type: 'integer' },
      },
    },
    Notificacion: {
      type: 'object',
      properties: {
        id: { type: 'integer' },
        usuarioId: { type: 'integer' },
        tipo: { type: 'string' },
        mensaje: { type: 'string' },
        leida: { type: 'boolean' },
        creadoEn: FECHA_HORA,
      },
    },
    EstadoSalud: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['ok', 'degraded'] },
        db: { type: 'string', enum: ['up', 'down'] },
        redis: { type: 'string', enum: ['up', 'down'] },
        uptime: { type: 'integer', description: 'Segundos desde que arrancó el proceso.' },
      },
    },
  };
}

const ESQUEMA_RECURSO: Record<string, { entidad: string; pagina: string; singular: string }> = {
  productores: { entidad: 'Productor', pagina: 'PaginaProductores', singular: 'productor' },
  productoagricolas: {
    entidad: 'ProductoAgricola',
    pagina: 'PaginaProductos',
    singular: 'producto agrícola',
  },
  entradaconsignaciones: {
    entidad: 'EntradaConsignacion',
    pagina: 'PaginaEntradas',
    singular: 'entrada de consignación',
  },
  tarimalotes: { entidad: 'TarimaLote', pagina: 'PaginaLotes', singular: 'lote de tarima' },
  ventamayoreos: {
    entidad: 'VentaMayoreo',
    pagina: 'PaginaVentas',
    singular: 'venta de mayoreo',
  },
  liquidacionproductores: {
    entidad: 'LiquidacionProductor',
    pagina: 'PaginaLiquidaciones',
    singular: 'liquidación de productor',
  },
};

function parametrosDeListado(recurso: RecursoDocumentado): Objeto[] {
  const filtros = recurso.consulta.filtros.map((f) => {
    const esquema: Objeto =
      f.tipo === 'entero'
        ? { type: 'integer', minimum: 0 }
        : f.tipo === 'fecha-desde' || f.tipo === 'fecha-hasta'
          ? { type: 'string', format: 'date' }
          : { type: 'string' };
    const descripcion =
      f.tipo === 'texto-parcial'
        ? `Busca por coincidencia parcial en «${f.propiedad}».`
        : f.tipo === 'fecha-desde'
          ? `Registros con «${f.propiedad}» desde esta fecha (AAAA-MM-DD).`
          : f.tipo === 'fecha-hasta'
            ? `Registros con «${f.propiedad}» hasta esta fecha (AAAA-MM-DD).`
            : `Filtra por «${f.propiedad}».`;
    return parametroConsulta(f.param, esquema, descripcion);
  });
  return [
    ...PAGINACION,
    parametroConsulta(
      'sortBy',
      { type: 'string', enum: recurso.consulta.ordenables, default: 'id' },
      'Campo de ordenamiento.',
    ),
    parametroConsulta('order', { type: 'string', enum: ['ASC', 'DESC'], default: 'ASC' }, 'Orden.'),
    ...filtros,
  ];
}

function rutasDeRecursos(): Record<string, Objeto> {
  const paths: Record<string, Objeto> = {};
  for (const recurso of describirRecursos()) {
    const meta = ESQUEMA_RECURSO[recurso.ruta];
    if (!meta) continue;
    const etiqueta = recurso.ruta;
    const alias = recurso.alias.length
      ? ` También disponible como /api/v1/${recurso.alias.join(', /api/v1/')}.`
      : '';
    const base = `/api/v1/${recurso.ruta}`;
    const idParam = parametroRuta('id', `Identificador del ${meta.singular}.`);

    paths[base] = {
      get: proteger({
        tags: [etiqueta],
        summary: `Listar ${meta.singular} (paginado)`,
        description: `Lista con paginación, filtros y ordenamiento. ${roles(recurso.lectura)}${alias}`,
        parameters: parametrosDeListado(recurso),
        responses: respuestas(
          ['200', ok('Página de resultados.', ref(meta.pagina))],
          ['400', respuestaRef('Validacion')],
        ),
      }),
      post: proteger({
        tags: [etiqueta],
        summary: `Crear ${meta.singular}`,
        description: `${roles(recurso.escritura)}${alias}`,
        requestBody: cuerpoJson(esquemaDe(recurso.crearDto)),
        responses: respuestas(
          ['201', ok('Registro creado.', ref(meta.entidad))],
          ['400', respuestaRef('Validacion')],
          ['404', respuestaRef('NoEncontrado')],
          ['409', respuestaRef('Conflicto')],
          ['422', respuestaRef('ReglaDeNegocio')],
        ),
      }),
    };

    paths[`${base}/{id}`] = {
      get: proteger({
        tags: [etiqueta],
        summary: `Obtener ${meta.singular}`,
        description: roles(recurso.lectura),
        parameters: [idParam],
        responses: respuestas(
          ['200', ok('Registro encontrado.', ref(meta.entidad))],
          ['404', respuestaRef('NoEncontrado')],
        ),
      }),
      patch: proteger({
        tags: [etiqueta],
        summary: `Actualizar ${meta.singular}`,
        description: roles(recurso.escritura),
        parameters: [idParam],
        requestBody: cuerpoJson(esquemaDe(recurso.actualizarDto)),
        responses: respuestas(
          ['200', ok('Registro actualizado.', ref(meta.entidad))],
          ['400', respuestaRef('Validacion')],
          ['404', respuestaRef('NoEncontrado')],
        ),
      }),
      delete: proteger({
        tags: [etiqueta],
        summary: `Eliminar ${meta.singular}`,
        description: 'Eliminación lógica. Roles permitidos: administrador.',
        parameters: [idParam],
        responses: respuestas(
          ['204', { description: 'Eliminado, sin contenido.' }],
          ['404', respuestaRef('NoEncontrado')],
        ),
      }),
    };
  }
  return paths;
}

function rutasDeEstados(): Record<string, Objeto> {
  const idParam = parametroRuta('id', 'Identificador de la entrada de consignación.');
  const base = '/api/v1/entradaconsignaciones/{id}';
  const paths: Record<string, Objeto> = {
    [`${base}/estado`]: {
      patch: proteger({
        tags: ['estados'],
        summary: 'Cambiar el estado de una entrada',
        description:
          'Aplica una transición de la máquina de estados: En_Anden → Pesada_Aprobada → ' +
          'En_Venta_Bodega → Vendida_Total → Liquidada_Productor. Cada destino exige un rol distinto; ' +
          'las transiciones inválidas responden 422.',
        parameters: [idParam],
        requestBody: cuerpoJson({
          type: 'object',
          required: ['estado'],
          additionalProperties: false,
          properties: { estado: { type: 'string', enum: [...ESTADOS_ENTRADA] } },
        }),
        responses: respuestas(
          ['200', ok('Entrada con el nuevo estado.', ref('EntradaConsignacion'))],
          ['400', respuestaRef('Validacion')],
          ['404', respuestaRef('NoEncontrado')],
          ['422', respuestaRef('ReglaDeNegocio')],
        ),
      }),
    },
  };
  for (const [segmento, destino] of Object.entries(RUTA_A_ESTADO)) {
    paths[`${base}/${segmento}`] = {
      patch: proteger({
        tags: ['estados'],
        summary: `Pasar la entrada a ${destino}`,
        description: 'Atajo de la transición. No necesita cuerpo.',
        parameters: [idParam],
        responses: respuestas(
          ['200', ok('Entrada con el nuevo estado.', ref('EntradaConsignacion'))],
          ['404', respuestaRef('NoEncontrado')],
          ['422', respuestaRef('ReglaDeNegocio')],
        ),
      }),
    };
  }
  return paths;
}

function rutasDeOperaciones(): Record<string, Objeto> {
  return {
    '/api/v1/entradas': {
      post: proteger({
        tags: ['operaciones'],
        summary: 'Registrar una entrada con sus lotes (transacción)',
        description: `La entrada y todos sus lotes se guardan juntos o no se guarda nada. ${roles(['administrador_bodega', 'encargado_anden'])}`,
        requestBody: cuerpoJson(esquemaDe(entradaOperacionDto)),
        responses: respuestas(
          ['201', ok('Entrada y lotes creados.', ref('EntradaConLotes'))],
          ['400', respuestaRef('Validacion')],
          ['404', respuestaRef('NoEncontrado')],
        ),
      }),
    },
    '/api/v1/ventas-mayoreo': {
      post: proteger({
        tags: ['operaciones'],
        summary: 'Registrar una venta de mayoreo (transacción)',
        description: `Descuenta inventario del lote con bloqueo, así que no se puede vender más de lo que hay. ${roles(['administrador_bodega', 'cajero_bascula'])}`,
        requestBody: cuerpoJson(esquemaDe(ventaOperacionDto)),
        responses: respuestas(
          ['201', ok('Venta registrada.', ref('VentaMayoreo'))],
          ['400', respuestaRef('Validacion')],
          ['404', respuestaRef('NoEncontrado')],
          ['409', respuestaRef('Conflicto')],
          ['422', respuestaRef('ReglaDeNegocio')],
        ),
      }),
    },
    '/api/v1/liquidaciones': {
      post: proteger({
        tags: ['operaciones'],
        summary: 'Liquidar una entrada al productor (transacción)',
        description: `Calcula comisión, mermas y neto de la entrada. ${roles(['administrador_bodega'])}`,
        requestBody: cuerpoJson(esquemaDe(liquidacionOperacionDto)),
        responses: respuestas(
          ['201', ok('Liquidación creada.', ref('LiquidacionProductor'))],
          ['400', respuestaRef('Validacion')],
          ['404', respuestaRef('NoEncontrado')],
          ['409', respuestaRef('Conflicto')],
          ['422', respuestaRef('ReglaDeNegocio')],
        ),
      }),
    },
  };
}

function rutasDeAutenticacion(): Record<string, Objeto> {
  return {
    '/api/v1/health': {
      get: {
        tags: ['sistema'],
        summary: 'Estado del servicio',
        description: 'Comprueba la base de datos y Redis. Es público.',
        responses: { '200': ok('Estado del servicio.', ref('EstadoSalud')) },
      },
    },
    '/api/v1/metricas': {
      get: proteger({
        tags: ['sistema'],
        summary: 'Métricas del pool de PostgreSQL y de la caché',
        description: `Conexiones activas frente al máximo de PostgreSQL, estado del pool del proceso y aciertos de la caché Redis (Cache Hit Ratio). Lo usa la prueba de pico de k6. ${roles(['administrador_bodega'])}`,
        responses: respuestas([
          '200',
          ok('Métricas.', {
            type: 'object',
            properties: {
              proceso: { type: 'integer', description: 'PID del worker que respondió.' },
              uptime: { type: 'integer' },
              postgres: {
                type: 'object',
                properties: {
                  conexionesActivas: { type: 'integer' },
                  conexionesMaximas: { type: 'integer' },
                  usoPorcentaje: { type: 'number' },
                  pool: {
                    type: 'object',
                    properties: {
                      total: { type: 'integer' },
                      ociosas: { type: 'integer' },
                      esperando: { type: 'integer' },
                      maximo: { type: 'integer' },
                    },
                  },
                },
              },
              cache: {
                type: 'object',
                properties: {
                  hits: { type: 'integer' },
                  misses: { type: 'integer' },
                  total: { type: 'integer' },
                  hitRatio: {
                    type: 'number',
                    nullable: true,
                    description: 'Aciertos / consultas (0 a 1).',
                  },
                },
              },
            },
          }),
        ]),
      }),
    },
    '/api/v1/auth/register': {
      post: {
        tags: ['autenticación'],
        summary: 'Registrar un usuario',
        description: 'Crea la cuenta con el rol de productor. La contraseña se guarda con hash.',
        requestBody: cuerpoJson(esquemaDe(registroDto)),
        responses: {
          '201': ok('Usuario creado.', {
            type: 'object',
            properties: { usuario: ref('Usuario') },
          }),
          '400': respuestaRef('Validacion'),
          '409': respuestaRef('Conflicto'),
        },
      },
    },
    '/api/v1/auth/login': {
      post: {
        tags: ['autenticación'],
        summary: 'Iniciar sesión',
        description:
          'Devuelve el token de acceso y el de renovación. Tras varios intentos fallidos ' +
          'responde 429 con la cabecera Retry-After.',
        requestBody: cuerpoJson(esquemaDe(loginDto)),
        responses: {
          '200': ok('Sesión iniciada.', ref('Sesion')),
          '400': respuestaRef('Validacion'),
          '401': respuestaRef('NoAutenticado'),
          '429': respuestaRef('DemasiadasPeticiones'),
        },
      },
    },
    '/api/v1/auth/refresh-token': {
      post: {
        tags: ['autenticación'],
        summary: 'Renovar la sesión',
        requestBody: cuerpoJson(esquemaDe(refreshDto)),
        responses: {
          '200': ok('Sesión renovada.', ref('Sesion')),
          '400': respuestaRef('Validacion'),
          '401': respuestaRef('NoAutenticado'),
        },
      },
    },
    '/api/v1/auth/logout': {
      post: proteger({
        tags: ['autenticación'],
        summary: 'Cerrar sesión (revoca el token)',
        description:
          'Revoca el token de acceso en una lista negra de Redis hasta que caduque; ' +
          'si se envía el refreshToken, también queda revocado. Después, cualquier petición con ' +
          'ese token responde 401.',
        requestBody: cuerpoJson(
          {
            type: 'object',
            additionalProperties: false,
            properties: { refreshToken: { type: 'string' } },
          },
          false,
        ),
        responses: respuestas(
          [
            '200',
            ok('Sesión cerrada.', {
              type: 'object',
              properties: { mensaje: { type: 'string', example: 'Sesión cerrada' } },
            }),
          ],
          ['400', respuestaRef('Validacion')],
        ),
      }),
    },
    '/api/v1/auth/me': {
      get: proteger({
        tags: ['autenticación'],
        summary: 'Perfil del usuario autenticado',
        responses: {
          '200': ok('Perfil.', { type: 'object', properties: { usuario: ref('Usuario') } }),
          '401': respuestaRef('NoAutenticado'),
        },
      }),
    },
    '/api/v1/usuarios': {
      get: proteger({
        tags: ['autenticación'],
        summary: 'Listar usuarios',
        description: roles(['administrador_bodega']),
        responses: respuestas([
          '200',
          ok('Usuarios.', {
            type: 'object',
            properties: { usuarios: { type: 'array', items: ref('Usuario') } },
          }),
        ]),
      }),
    },
    '/api/v1/productos': {
      get: {
        tags: ['productoagricolas'],
        summary: 'Catálogo público de productos',
        description:
          'Solo lectura y sin autenticación. Acepta page, limit, sortBy, order, nombre, categoria y unidad.',
        parameters: [
          ...PAGINACION,
          parametroConsulta('nombre', { type: 'string' }, 'Búsqueda parcial por nombre.'),
          parametroConsulta('categoria', { type: 'string' }, 'Categoría exacta.'),
          parametroConsulta('unidad', { type: 'string' }, 'Unidad exacta.'),
        ],
        responses: {
          '200': ok('Página de productos.', ref('PaginaProductos')),
          '400': respuestaRef('Validacion'),
        },
      },
    },
  };
}

function rutasDeNotificaciones(): Record<string, Objeto> {
  return {
    '/api/v1/notificaciones': {
      get: proteger({
        tags: ['notificaciones'],
        summary: 'Listar mis notificaciones',
        parameters: [
          ...PAGINACION,
          parametroConsulta(
            'leida',
            { type: 'string', enum: ['true', 'false'] },
            'Filtra por leídas.',
          ),
        ],
        responses: respuestas(
          ['200', ok('Página de notificaciones.', ref('Paginado'))],
          ['400', respuestaRef('Validacion')],
        ),
      }),
    },
    '/api/v1/notificaciones/unread-count': {
      get: proteger({
        tags: ['notificaciones'],
        summary: 'Cantidad de notificaciones sin leer',
        responses: respuestas([
          '200',
          ok('Conteo.', { type: 'object', properties: { count: { type: 'integer' } } }),
        ]),
      }),
    },
    '/api/v1/notificaciones/leer-todas': {
      patch: proteger({
        tags: ['notificaciones'],
        summary: 'Marcar todas como leídas',
        responses: respuestas([
          '200',
          ok('Cantidad actualizada.', {
            type: 'object',
            properties: { actualizadas: { type: 'integer' } },
          }),
        ]),
      }),
    },
    '/api/v1/notificaciones/{id}/leida': {
      patch: proteger({
        tags: ['notificaciones'],
        summary: 'Marcar una notificación como leída',
        parameters: [parametroRuta('id', 'Identificador de la notificación.')],
        responses: respuestas(
          ['200', ok('Notificación actualizada.', ref('Notificacion'))],
          ['404', respuestaRef('NoEncontrado')],
        ),
      }),
    },
    '/api/v1/notificaciones/cola': {
      get: proteger({
        tags: ['notificaciones'],
        summary: 'Estado de la cola de notificaciones y de la DLQ',
        description: roles(['administrador_bodega']),
        responses: respuestas(['200', ok('Estado de la cola.', { type: 'object' })]),
      }),
    },
  };
}

function rutasDeTrazabilidad(): Record<string, Objeto> {
  const soloLectura = (resumen: string, descripcion: string, parametros: Objeto[]): Objeto =>
    proteger({
      tags: ['trazabilidad'],
      summary: resumen,
      description: `${descripcion} Solo lectura: cualquier otro método responde 405.`,
      parameters: parametros,
      responses: respuestas(
        ['200', ok('Página de resultados.', ref('Paginado'))],
        ['400', respuestaRef('Validacion')],
        ['405', respuestaRef('MetodoNoPermitido')],
      ),
    });
  return {
    '/api/v1/audit-logs': {
      get: soloLectura(
        'Bitácora de auditoría',
        `Registro inmutable de quién hizo cada cambio. ${roles(['administrador_bodega'])}`,
        [
          ...PAGINACION,
          parametroConsulta('usuarioId', { type: 'integer' }, 'Filtra por usuario.'),
          parametroConsulta('accion', { type: 'string' }, 'Filtra por acción.'),
          ...FECHAS,
        ],
      ),
    },
    '/api/v1/eventos': {
      get: soloLectura(
        'Eventos de dominio',
        `Eventos emitidos por el negocio. ${roles(['administrador_bodega'])}`,
        [
          ...PAGINACION,
          parametroConsulta('tipo', { type: 'string' }, 'Tipo de evento.'),
          parametroConsulta('agregado', { type: 'string' }, 'Tipo de agregado.'),
          parametroConsulta('agregadoId', { type: 'integer' }, 'Identificador del agregado.'),
          ...FECHAS,
        ],
      ),
    },
    '/api/v1/proyecciones/entradas': {
      get: soloLectura(
        'Proyección de entradas (modelo de lectura CQRS)',
        roles(['administrador_bodega', 'cajero_bascula', 'encargado_anden']),
        [
          ...PAGINACION,
          parametroConsulta('estado', { type: 'string' }, 'Estado de la entrada.'),
          parametroConsulta('productor', { type: 'integer' }, 'Filtra por productor.'),
        ],
      ),
    },
  };
}

function rutasDeReportes(): Record<string, Objeto> {
  const reporte = (resumen: string, descripcion: string, extra: Objeto[] = []): Objeto =>
    proteger({
      tags: ['reportes'],
      summary: resumen,
      description: `${descripcion} Solo lectura: cualquier otro método responde 405.`,
      parameters: [...FILTROS_REPORTE, ...extra],
      responses: respuestas(
        ['200', ok('Reporte.', { type: 'object' })],
        ['400', respuestaRef('Validacion')],
        ['405', respuestaRef('MetodoNoPermitido')],
        ['422', respuestaRef('ReglaDeNegocio')],
      ),
    });
  const agruparPor = parametroConsulta(
    'agruparPor',
    { type: 'string', enum: ['dia', 'semana', 'mes'] },
    'Agrupación de la serie de tiempo.',
  );
  const proyeccion = parametroConsulta(
    'proyeccion',
    { type: 'integer', minimum: 0 },
    'Periodos a proyectar con la tendencia.',
  );
  const exportar = (formato: string, mime: string): Objeto =>
    proteger({
      tags: ['reportes'],
      summary: `Exportar reporte a ${formato}`,
      description: `El archivo se genera en un Worker Thread para no bloquear el servidor. ${roles(['administrador_bodega'])}`,
      parameters: [
        ...FILTROS_REPORTE,
        agruparPor,
        proyeccion,
        parametroConsulta(
          'reporte',
          {
            type: 'string',
            enum: ['completo', 'balance', 'balance-bodega', 'analitica'],
            default: 'completo',
          },
          'Qué reporte exportar.',
        ),
      ],
      responses: respuestas(
        [
          '200',
          {
            description: `Archivo ${formato}.`,
            content: { [mime]: { schema: { type: 'string', format: 'binary' } } },
          },
        ],
        ['400', respuestaRef('Validacion')],
        ['405', respuestaRef('MetodoNoPermitido')],
      ),
    });

  return {
    '/api/v1/reportes/analitica': {
      get: reporte(
        'Analítica de ventas (Worker Threads)',
        `Resumen estadístico, serie con media móvil, Pareto ABC, ventas atípicas, tendencia y proyección. ${roles(['administrador_bodega', 'cajero_bascula'])}`,
        [agruparPor, proyeccion],
      ),
    },
    '/api/v1/reportes/balance': {
      get: reporte(
        'Balance de ventas, inventario y liquidaciones',
        roles(['administrador_bodega', 'cajero_bascula']),
      ),
    },
    '/api/v1/reportes/balance-bodega': {
      get: reporte(
        'Balance de la bodega',
        `Toneladas recibidas vs vendidas, comisión neta y merma por producto. ${roles(['administrador_bodega'])}`,
      ),
    },
    '/api/v1/reportes/exportar/excel': {
      get: exportar('Excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
    },
    '/api/v1/reportes/exportar/pdf': { get: exportar('PDF', 'application/pdf') },
  };
}

function respuestasReutilizables(): Record<string, Objeto> {
  const error = (descripcion: string): Objeto => ({
    description: descripcion,
    content: { 'application/json': { schema: ref('Error') } },
  });
  return {
    Validacion: error('Datos inválidos: el cuerpo o los parámetros no pasan la validación.'),
    NoAutenticado: error('Falta el token o es inválido o expiró.'),
    SinPermiso: error('El rol del usuario no tiene permiso para esta operación.'),
    NoEncontrado: error('El recurso no existe.'),
    MetodoNoPermitido: error('Método no permitido (incluye la cabecera Allow).'),
    Conflicto: error('Conflicto con el estado actual (por ejemplo, un dato repetido).'),
    ReglaDeNegocio: error('La petición es válida pero incumple una regla de negocio.'),
    DemasiadasPeticiones: {
      ...error('Demasiados intentos. Reintenta tras el tiempo de la cabecera Retry-After.'),
      headers: {
        'Retry-After': { description: 'Segundos de espera.', schema: { type: 'integer' } },
      },
    },
  };
}

const TAGS: Array<{ name: string; description: string }> = [
  { name: 'sistema', description: 'Salud del servicio.' },
  { name: 'autenticación', description: 'Registro, inicio de sesión (JWT) y usuarios.' },
  { name: 'productores', description: 'Productores que envían mercancía a consignación.' },
  { name: 'productoagricolas', description: 'Catálogo de productos agrícolas.' },
  { name: 'entradaconsignaciones', description: 'Entradas de mercancía a consignación.' },
  { name: 'tarimalotes', description: 'Lotes de cajas dentro de cada entrada.' },
  { name: 'ventamayoreos', description: 'Ventas de mayoreo por lote.' },
  { name: 'liquidacionproductores', description: 'Liquidaciones a productores.' },
  { name: 'operaciones', description: 'Operaciones transaccionales (todo o nada).' },
  { name: 'estados', description: 'Máquina de estados de la entrada de consignación.' },
  { name: 'notificaciones', description: 'Notificaciones por usuario y cola con DLQ.' },
  { name: 'trazabilidad', description: 'Auditoría inmutable, eventos y proyección CQRS.' },
  { name: 'reportes', description: 'Reportes analíticos y exportación a Excel y PDF.' },
];

/** Construye el documento OpenAPI 3.0 de la API a partir de los esquemas Zod reales. */
export function construirEspecificacion(): Objeto {
  return {
    openapi: '3.0.3',
    info: {
      title: 'Abastos Soft API',
      version: '1.0.0',
      description:
        'API REST de una bodega de la Central de Abastos de Iztapalapa: consignaciones, ' +
        'ventas de mayoreo, liquidaciones a productores y reportes analíticos.\n\n' +
        'Para probar los endpoints protegidos: inicia sesión en `POST /api/v1/auth/login`, copia el ' +
        '`accessToken`, pulsa **Authorize** y pégalo.',
    },
    servers: [{ url: '/', description: 'Servidor actual' }],
    tags: TAGS,
    paths: {
      ...rutasDeAutenticacion(),
      ...rutasDeRecursos(),
      ...rutasDeEstados(),
      ...rutasDeOperaciones(),
      ...rutasDeNotificaciones(),
      ...rutasDeTrazabilidad(),
      ...rutasDeReportes(),
    },
    components: {
      securitySchemes: {
        BearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'Token de acceso obtenido en /api/v1/auth/login.',
        },
      },
      schemas: esquemasDeRespuesta(),
      responses: respuestasReutilizables(),
    },
  };
}
