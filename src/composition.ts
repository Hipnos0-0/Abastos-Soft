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
import { CrudService } from './application/services/CrudService';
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

// --- e1.2: entidades de negocio ---
export const productorService = new CrudService<Productor>(
  new TypeOrmCrudRepository(ProductorSchema),
  'Productor',
);
export const productoService = new CrudService<ProductoAgricola>(
  new TypeOrmCrudRepository(ProductoAgricolaSchema),
  'Producto agrícola',
);
export const entradaService = new CrudService<EntradaConsignacion>(
  new TypeOrmCrudRepository(EntradaConsignacionSchema),
  'Entrada de consignación',
);
export const tarimaLoteService = new CrudService<TarimaLote>(
  new TypeOrmCrudRepository(TarimaLoteSchema),
  'Tarima/lote',
);
export const ventaService = new CrudService<VentaMayoreo>(
  new TypeOrmCrudRepository(VentaMayoreoSchema),
  'Venta',
);
export const liquidacionService = new CrudService<LiquidacionProductor>(
  new TypeOrmCrudRepository(LiquidacionProductorSchema),
  'Liquidación',
);

export { ventaRepository, clienteRepository };
