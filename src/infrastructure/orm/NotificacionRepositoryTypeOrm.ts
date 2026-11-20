import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import type {
  ConsultaNotificaciones,
  INotificacionRepository,
  NuevaNotificacion,
} from '../../application/ports/INotificacionRepository';
import type { Notificacion } from '../../domain/entities/Notificacion';
import { NotificacionSchema } from './esquemas';
import { TypeOrmClient } from './TypeOrmClient';

export class NotificacionRepositoryTypeOrm implements INotificacionRepository {
  private async repo() {
    return (await TypeOrmClient.obtener()).getRepository(NotificacionSchema);
  }

  async crearParaUsuarios(usuarioIds: number[], datos: NuevaNotificacion): Promise<number> {
    const repo = await this.repo();
    // Un solo INSERT: o se crean todas o ninguna, así un reintento nunca deja duplicados a medias.
    const filas = usuarioIds.map((usuarioId) => ({
      usuarioId,
      ...datos,
      leida: false,
    })) as QueryDeepPartialEntity<Notificacion>[];
    const resultado = await repo.insert(filas);
    return resultado.identifiers.length;
  }

  async listar(
    usuarioId: number,
    consulta: ConsultaNotificaciones,
  ): Promise<{ data: Notificacion[]; total: number }> {
    const repo = await this.repo();
    const [data, total] = await repo.findAndCount({
      where: {
        usuarioId,
        ...(consulta.leida === undefined ? {} : { leida: consulta.leida }),
      },
      order: { creadoEn: 'DESC', id: 'DESC' },
      skip: (consulta.page - 1) * consulta.limit,
      take: consulta.limit,
    });
    return { data, total };
  }

  async contarNoLeidas(usuarioId: number): Promise<number> {
    return (await this.repo()).count({ where: { usuarioId, leida: false } });
  }

  async marcarLeida(id: number, usuarioId: number): Promise<Notificacion | null> {
    const repo = await this.repo();
    // El filtro por usuarioId impide marcar notificaciones ajenas.
    const resultado = await repo.update({ id, usuarioId }, { leida: true });
    if (!resultado.affected) return null;
    return repo.findOneBy({ id, usuarioId });
  }

  async marcarTodasLeidas(usuarioId: number): Promise<number> {
    const resultado = await (
      await this.repo()
    ).update({ usuarioId, leida: false }, { leida: true });
    return resultado.affected ?? 0;
  }
}
