import type { EntityManager } from 'typeorm';
import type { EntradaConsignacion, EstadoEntrada } from '../../domain/entities/Negocio';
import type { LiquidacionProductor, TarimaLote, VentaMayoreo } from '../../domain/entities/Negocio';
import type {
  ITransaccionEstados,
  ITransaccionNegocio,
  IUnidadDeTrabajo,
  IUnidadDeTrabajoEstados,
  NuevaEntrada,
  NuevaLiquidacion,
  NuevaVenta,
  NuevoLote,
} from '../../domain/repositories/IUnidadDeTrabajo';
import type { Traza } from '../../domain/entities/Trazabilidad';
import { traducirErrorPostgres } from './errores';
import {
  EntradaConsignacionSchema,
  LiquidacionProductorSchema,
  TarimaLoteSchema,
  VentaMayoreoSchema,
} from './esquemas';
import { TypeOrmClient } from './TypeOrmClient';

class TransaccionTypeOrm implements ITransaccionNegocio, ITransaccionEstados {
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

  async actualizarEstadoEntrada(id: number, estado: EstadoEntrada): Promise<void> {
    await this.manager.getRepository(EntradaConsignacionSchema).update(id, { estado });
  }

  async existeLiquidacion(entradaId: number): Promise<boolean> {
    return this.manager.getRepository(LiquidacionProductorSchema).exists({ where: { entradaId } });
  }

  async registrarTraza(t: Traza): Promise<void> {
    const json = (valor: unknown): string | null => (valor === null ? null : JSON.stringify(valor));
    await this.manager.query(
      `INSERT INTO audit_logs (usuario_id, ip, entidad, entidad_id, accion, estado_previo, estado_posterior)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb)`,
      [t.actorId, t.ip, t.entidad, t.entidadId, t.accion, json(t.previo), json(t.posterior)],
    );
    await this.manager.query(
      `INSERT INTO eventos_dominio (tipo, agregado, agregado_id, datos, usuario_id)
       VALUES ($1, $2, $3, $4::jsonb, $5)`,
      [t.evento.tipo, t.entidad, t.entidadId, JSON.stringify(t.evento.datos), t.actorId],
    );
  }

  async marcarEntradaLiquidada(id: number): Promise<void> {
    await this.manager
      .getRepository(EntradaConsignacionSchema)
      .update(id, { estado: 'Liquidada_Productor' });
  }
}

export class UnidadDeTrabajoTypeOrm implements IUnidadDeTrabajo, IUnidadDeTrabajoEstados {
  async ejecutar<T>(
    trabajo: (tx: ITransaccionNegocio & ITransaccionEstados) => Promise<T>,
  ): Promise<T> {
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
