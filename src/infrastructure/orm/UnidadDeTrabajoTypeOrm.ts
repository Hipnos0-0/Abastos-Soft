import type { EntityManager } from 'typeorm';
import type { EntradaConsignacion, EstadoEntrada } from '../../domain/entities/Negocio';
import type { LiquidacionProductor, TarimaLote, VentaMayoreo } from '../../domain/entities/Negocio';
import type {
  ITransaccionNegocio,
  IUnidadDeTrabajo,
  NuevaEntrada,
  NuevaLiquidacion,
  NuevaVenta,
  NuevoLote,
} from '../../domain/repositories/IUnidadDeTrabajo';
import { traducirErrorPostgres } from './errores';
import {
  EntradaConsignacionSchema,
  LiquidacionProductorSchema,
  TarimaLoteSchema,
  VentaMayoreoSchema,
} from './esquemas';
import { TypeOrmClient } from './TypeOrmClient';

/** Operaciones sobre una transacción abierta (todas usan el mismo EntityManager del QueryRunner). */
class TransaccionTypeOrm implements ITransaccionNegocio {
  constructor(private readonly manager: EntityManager) {}

  async crearEntrada(datos: NuevaEntrada): Promise<EntradaConsignacion> {
    const repo = this.manager.getRepository(EntradaConsignacionSchema);
    return repo.save(
      repo.create({
        productorId: datos.productorId,
        observaciones: datos.observaciones,
        ...(datos.fecha ? { fecha: datos.fecha } : {}),
      }),
    );
  }

  async crearLote(entradaId: number, productorId: number, datos: NuevoLote): Promise<TarimaLote> {
    const repo = this.manager.getRepository(TarimaLoteSchema);
    return repo.save(repo.create({ entradaId, productorId, ...datos }));
  }

  bloquearEntrada(id: number): Promise<EntradaConsignacion | null> {
    return this.manager
      .getRepository(EntradaConsignacionSchema)
      .createQueryBuilder('e')
      .setLock('pessimistic_write')
      .where('e.id = :id', { id })
      .getOne();
  }

  bloquearLote(id: number): Promise<TarimaLote | null> {
    return this.manager
      .getRepository(TarimaLoteSchema)
      .createQueryBuilder('l')
      .setLock('pessimistic_write')
      .where('l.id = :id', { id })
      .getOne();
  }

  bloquearLotesDeEntrada(entradaId: number): Promise<TarimaLote[]> {
    // Orden fijo por id: evita bloqueos mutuos (deadlocks) entre transacciones.
    return this.manager
      .getRepository(TarimaLoteSchema)
      .createQueryBuilder('l')
      .setLock('pessimistic_write')
      .where('l.entradaId = :entradaId', { entradaId })
      .orderBy('l.id', 'ASC')
      .getMany();
  }

  async estadoEntrada(id: number): Promise<EstadoEntrada | null> {
    const entrada = await this.manager
      .getRepository(EntradaConsignacionSchema)
      .createQueryBuilder('e')
      .where('e.id = :id', { id })
      .getOne();
    return entrada?.estado ?? null;
  }

  async cajasVendidas(loteId: number): Promise<number> {
    const fila = await this.manager
      .getRepository(VentaMayoreoSchema)
      .createQueryBuilder('v')
      .select('COALESCE(SUM(v.cantidadCajas), 0)', 'suma')
      .where('v.tarimaLoteId = :loteId', { loteId })
      .getRawOne<{ suma: string }>();
    return Number(fila?.suma ?? 0);
  }

  async totalVendidoDeEntrada(entradaId: number): Promise<number> {
    const fila = await this.manager
      .getRepository(VentaMayoreoSchema)
      .createQueryBuilder('v')
      .innerJoin('v.tarimaLote', 'l')
      .select('COALESCE(SUM(v.total), 0)', 'suma')
      .where('l.entradaId = :entradaId', { entradaId })
      .getRawOne<{ suma: string }>();
    return Number(fila?.suma ?? 0);
  }

  async crearVenta(datos: NuevaVenta): Promise<VentaMayoreo> {
    const repo = this.manager.getRepository(VentaMayoreoSchema);
    const { fecha, ...resto } = datos;
    return repo.save(repo.create({ ...resto, ...(fecha ? { fecha } : {}) }));
  }

  async crearLiquidacion(datos: NuevaLiquidacion): Promise<LiquidacionProductor> {
    const repo = this.manager.getRepository(LiquidacionProductorSchema);
    return repo.save(repo.create(datos));
  }

  async marcarEntradaLiquidada(id: number): Promise<void> {
    await this.manager
      .getRepository(EntradaConsignacionSchema)
      .update(id, { estado: 'Liquidada_Productor' });
  }
}

/**
 * Unidad de trabajo con QueryRunner: abre la transacción, confirma si todo sale bien
 * y revierte (rollback) ante cualquier error. Nivel de aislamiento READ COMMITTED
 * más bloqueos de fila (FOR UPDATE) donde hay concurrencia sobre el mismo registro.
 */
export class UnidadDeTrabajoTypeOrm implements IUnidadDeTrabajo {
  async ejecutar<T>(trabajo: (tx: ITransaccionNegocio) => Promise<T>): Promise<T> {
    const dataSource = await TypeOrmClient.obtener();
    const queryRunner = dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction('READ COMMITTED');
    try {
      const resultado = await trabajo(new TransaccionTypeOrm(queryRunner.manager));
      await queryRunner.commitTransaction();
      return resultado;
    } catch (err) {
      await queryRunner.rollbackTransaction().catch(() => undefined);
      return traducirErrorPostgres(err);
    } finally {
      await queryRunner.release();
    }
  }
}
