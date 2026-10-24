// src/components/projects/projects_controller.ts
import { Request, Response } from 'express';
import { ProjectsService } from './projects_service';
import { parsePagination, pick } from '../../utils/common';
import { collectProjectFiles, purgeAttachments } from '../tasks/attachments';

const PROJECT_FIELDS = ['name', 'description', 'start_time', 'end_time', 'user_ids'];

export class ProjectController {
  // Funciones flecha para que 'this' no se pierda al pasarlas a las rutas.
  // El servicio se crea dentro de cada petición, porque la BD no está lista al arrancar.

  public addHandler = async (req: Request, res: Response): Promise<void> => {
    const creatorId = req.user?.user_id as string;
    const data = pick(req.body, PROJECT_FIELDS);
    // El creador siempre queda como miembro del proyecto
    data.user_ids = [...new Set([creatorId, ...(data.user_ids ?? [])])];

    const result = await new ProjectsService().create(data);
    res.status(result.statusCode).json(result);
  };

  // Crea el proyecto y su tarea inicial en una transacción atómica
  public addWithDefaultTaskHandler = async (req: Request, res: Response): Promise<void> => {
    const creatorId = req.user?.user_id as string;
    const result = await new ProjectsService().createWithDefaultTask(pick(req.body, PROJECT_FIELDS), creatorId);
    res.status(result.statusCode).json(result);
  };

  public getAllHandler = async (req: Request, res: Response): Promise<void> => {
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const { page, limit } = parsePagination(req.query);
    const result = await new ProjectsService().findByName(search, page, limit);
    res.status(result.statusCode).json(result);
  };

  public getDetailsHandler = async (req: Request, res: Response): Promise<void> => {
    const result = await new ProjectsService().findOne(String(req.params.id));
    res.status(result.statusCode).json(result);
  };

  public updateHandler = async (req: Request, res: Response): Promise<void> => {
    const result = await new ProjectsService().update(String(req.params.id), pick(req.body, PROJECT_FIELDS));
    res.status(result.statusCode).json(result);
  };

  public deleteHandler = async (req: Request, res: Response): Promise<void> => {
    const projectId = String(req.params.id);
    const files = await collectProjectFiles(projectId);
    const result = await new ProjectsService().delete(projectId);
    if (result.statusCode === 200) await purgeAttachments(files);
    res.status(result.statusCode).json(result);
  };
}
