import { UsuarioRepositoryPostgres } from './infrastructure/repositories/UsuarioRepositoryPostgres';
import { BcryptHasher } from './infrastructure/security/BcryptHasher';
import { JwtTokenService } from './infrastructure/security/JwtTokenService';
import { AuthService } from './application/services/AuthService';
import { VentaRepositoryMemoria } from './infrastructure/repositories/VentaRepositoryMemoria';
import { ClienteRepositoryMemoria } from './infrastructure/repositories/ClienteRepositoryMemoria';
import { CrearVenta } from './application/use-cases/CrearVenta';
import { ListarVentas } from './application/use-cases/ListarVentas';
import { ActualizarVenta } from './application/use-cases/ActualizarVenta';
import { EliminarVenta } from './application/use-cases/EliminarVenta';
import { RegistrarCliente } from './application/use-cases/RegistrarCliente';

const ventaRepository = new VentaRepositoryMemoria();
const clienteRepository = new ClienteRepositoryMemoria();

export const usuarioRepository = new UsuarioRepositoryPostgres();
export const passwordHasher = new BcryptHasher(10);
export const tokenService = new JwtTokenService();
export const authService = new AuthService(usuarioRepository, passwordHasher, tokenService);
export const crearVentaUseCase = new CrearVenta(ventaRepository, clienteRepository);
export const listarVentasUseCase = new ListarVentas(ventaRepository);
export const actualizarVentaUseCase = new ActualizarVenta(ventaRepository);
export const eliminarVentaUseCase = new EliminarVenta(ventaRepository);
export const registrarClienteUseCase = new RegistrarCliente(clienteRepository);

export { ventaRepository, clienteRepository };
