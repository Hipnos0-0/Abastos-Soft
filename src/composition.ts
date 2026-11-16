import { VentaRepositoryMemoria } from './infrastructure/repositories/VentaRepositoryMemoria';
import { ClienteRepositoryMemoria } from './infrastructure/repositories/ClienteRepositoryMemoria';
import { CrearVenta } from './application/use-cases/CrearVenta';
import { ListarVentas } from './application/use-cases/ListarVentas';
import { ActualizarVenta } from './application/use-cases/ActualizarVenta';
import { EliminarVenta } from './application/use-cases/EliminarVenta';
import { RegistrarCliente } from './application/use-cases/RegistrarCliente';
import { UsuarioRepositoryPostgres } from './infrastructure/repositories/UsuarioRepositoryPostgres';
import { BcryptHasher } from './infrastructure/security/BcryptHasher';
import { JwtTokenService } from './infrastructure/security/JwtTokenService';
import { AuthService } from './application/services/AuthService';
import { CrudConCache } from './infrastructure/cache/CrudConCache';
import { CrudService } from './application/services/CrudService';
import { OperacionesService } from './application/services/OperacionesService';
import { InvalidadorCache } from './infrastructure/cache/InvalidadorCache';
import { UnidadDeTrabajoTypeOrm } from './infrastructure/orm/UnidadDeTrabajoTypeOrm';
import { env } from './config/env';
import { TypeOrmCrudRepository } from './infrastructure/orm/TypeOrmCrudRepository';
import {
  EntradaConsignacionSchema,
  LiquidacionProductorSchema,
  ProductoAgricolaSchema,
  ProductorSchema,
  TarimaLoteSchema,
  VentaMayoreoSchema,
} from './infrastructure/orm/esquemas';
import type {
  EntradaConsignacion,
  LiquidacionProductor,
  ProductoAgricola,
  Productor,
  TarimaLote,
  VentaMayoreo,
} from './domain/entities/Negocio';

const ventaRepository = new VentaRepositoryMemoria();
const clienteRepository = new ClienteRepositoryMemoria();

export const crearVentaUseCase = new CrearVenta(ventaRepository, clienteRepository);
export const listarVentasUseCase = new ListarVentas(ventaRepository);
export const actualizarVentaUseCase = new ActualizarVenta(ventaRepository);
export const eliminarVentaUseCase = new EliminarVenta(ventaRepository);
export const registrarClienteUseCase = new RegistrarCliente(clienteRepository);

// --- e1.1: autenticación ---
export const usuarioRepository = new UsuarioRepositoryPostgres();
export const passwordHasher = new BcryptHasher(10);
export const tokenService = new JwtTokenService();
export const authService = new AuthService(usuarioRepository, passwordHasher, tokenService);

// --- e1.2 / e2.1: entidades de negocio con caché Redis ---
export const productorService = new CrudService<Productor>(
  new CrudConCache(new TypeOrmCrudRepository(ProductorSchema), 'productores'),
  'Productor',
);
export const productoService = new CrudService<ProductoAgricola>(
  new CrudConCache(new TypeOrmCrudRepository(ProductoAgricolaSchema), 'productoagricolas'),
  'Producto agrícola',
);
export const entradaService = new CrudService<EntradaConsignacion>(
  new CrudConCache(new TypeOrmCrudRepository(EntradaConsignacionSchema), 'entradaconsignaciones'),
  'Entrada de consignación',
);
export const tarimaLoteService = new CrudService<TarimaLote>(
  new CrudConCache(new TypeOrmCrudRepository(TarimaLoteSchema), 'tarimalotes'),
  'Tarima/lote',
);
export const ventaService = new CrudService<VentaMayoreo>(
  new CrudConCache(new TypeOrmCrudRepository(VentaMayoreoSchema), 'ventamayoreos'),
  'Venta',
);
export const liquidacionService = new CrudService<LiquidacionProductor>(
  new CrudConCache(new TypeOrmCrudRepository(LiquidacionProductorSchema), 'liquidacionproductores'),
  'Liquidación',
);

// --- e2.2: operaciones transaccionales (QueryRunner, bloqueos y comisión configurable) ---
export const operacionesService = new OperacionesService(
  new UnidadDeTrabajoTypeOrm(),
  new InvalidadorCache(),
  { comisionPorDefecto: env.comisionBodegaPorcentaje },
);

export { ventaRepository, clienteRepository };
