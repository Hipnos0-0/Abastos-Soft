// src/reports/report_generator.ts
import { In } from 'typeorm';
import { DatabaseUtil } from '../utils/db';
import { fetchInBatches } from '../utils/async_iterators';
import { isUuid } from '../utils/validator';
import { Priority, Status, Tasks } from '../components/tasks/tasks_entity';
import { Projects } from '../components/projects/projects_entity';
import { Users } from '../components/users/users_entity';

export const REPORT_PAGE_SIZE = 200;

export class ReportError extends Error {
  constructor(public readonly statusCode: number, message: string) {
    super(message);
    this.name = 'ReportError';
  }
}

export interface ReportTask {
  id: string;
  name: string;
  status: Status;
  priority: Priority;
  assignee: string | null;
  estimatedStart: string | null;
  estimatedEnd: string | null;
  actualStart: string | null;
  actualEnd: string | null;
  overdue: boolean;
}

export interface ReportSummary {
  totalTasks: number;
  completed: number;
  completionPercent: number;
  overdue: number;
  unassigned: number;
  byStatus: Record<Status, number>;
  byPriority: Record<Priority, number>;
}

export interface ProjectReport {
  generatedAt: string;
  project: {
    id: string;
    name: string;
    description: string | null;
    startTime: string | null;
    endTime: string | null;
    members: number;
  };
  summary: ReportSummary;
  tasks: ReportTask[];
}

export interface GeneratedReport {
  body: Buffer;
  contentType: string;
  filename: string;
  attachment: boolean;
}

export interface ReportLogger {
  log(message: string): void;
}

const silentLogger: ReportLogger = { log: () => undefined };

const countBy = <K extends string>(keys: K[], values: K[]): Record<K, number> =>
  Object.fromEntries(keys.map((key) => [key, values.filter((value) => value === key).length])) as Record<K, number>;

export const computeSummary = (tasks: ReportTask[]): ReportSummary => {
  const completed = tasks.filter((task) => task.status === Status.Completed).length;
  return {
    totalTasks: tasks.length,
    completed,
    completionPercent: tasks.length === 0 ? 0 : Math.round((completed / tasks.length) * 100),
    overdue: tasks.filter((task) => task.overdue).length,
    unassigned: tasks.filter((task) => task.assignee === null).length,
    byStatus: countBy(Object.values(Status), tasks.map((task) => task.status)),
    byPriority: countBy(Object.values(Priority), tasks.map((task) => task.priority))
  };
};

const iso = (date: Date | null): string | null => (date ? new Date(date).toISOString() : null);

export const slugify = (text: string): string => {
  const slug = text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return slug || 'proyecto';
};

export abstract class ReportGenerator<TFormatted> {
  protected abstract readonly contentType: string;
  protected abstract readonly extension: string;
  protected readonly asAttachment: boolean = true;

  constructor(
    protected readonly db: DatabaseUtil = new DatabaseUtil(),
    protected readonly now: () => Date = () => new Date(),
    protected readonly logger: ReportLogger = process.env.NODE_ENV === 'test' ? silentLogger : console
  ) {}

  public async generate(projectId: string): Promise<GeneratedReport> {
    const report = await this.fetchData(projectId);
    const formatted = this.formatData(report);
    const body = await this.exportFile(formatted);
    this.audit(projectId, body.length);

    const date = report.generatedAt.slice(0, 10).replace(/-/g, '');
    return {
      body,
      contentType: this.contentType,
      filename: `reporte-${slugify(report.project.name)}-${date}.${this.extension}`,
      attachment: this.asAttachment
    };
  }

  protected async fetchData(projectId: string): Promise<ProjectReport> {
    const project = await this.db.getRepository(Projects).findOneBy({ project_id: projectId });
    if (!project) throw new ReportError(404, 'Proyecto no encontrado');

    const now = this.now();
    const rows: Tasks[] = [];
    for await (const batch of fetchInBatches<Tasks>((page) => this.fetchPage(projectId, page))) {
      rows.push(...batch);
    }

    const usernames = await this.usernames(rows);
    const tasks: ReportTask[] = rows.map((task) => ({
      id: task.task_id,
      name: task.name,
      status: task.status,
      priority: task.priority,
      assignee: task.user_id ? usernames.get(task.user_id) ?? null : null,
      estimatedStart: iso(task.estimated_start_time),
      estimatedEnd: iso(task.estimated_end_time),
      actualStart: iso(task.actual_start_time),
      actualEnd: iso(task.actual_end_time),
      overdue: task.status !== Status.Completed && task.estimated_end_time !== null && new Date(task.estimated_end_time) < now
    }));

    return {
      generatedAt: now.toISOString(),
      project: {
        id: project.project_id,
        name: project.name,
        description: project.description ?? null,
        startTime: iso(project.start_time),
        endTime: iso(project.end_time),
        members: (project.user_ids ?? []).length
      },
      summary: computeSummary(tasks),
      tasks
    };
  }

  protected abstract formatData(report: ProjectReport): TFormatted;

  protected abstract exportFile(formatted: TFormatted): Promise<Buffer>;

  protected audit(projectId: string, bytes: number): void {
    this.logger.log(`[REPORTE] Proyecto ${projectId}: ${bytes} bytes (${this.extension})`);
  }

  private async fetchPage(projectId: string, page: number) {
    const [items, total] = await this.db.getRepository(Tasks).findAndCount({
      where: { project_id: projectId },
      order: { created_at: 'ASC' },
      skip: (page - 1) * REPORT_PAGE_SIZE,
      take: REPORT_PAGE_SIZE
    });
    return { items, nextPage: page * REPORT_PAGE_SIZE < total ? page + 1 : null };
  }

  private async usernames(tasks: Tasks[]): Promise<Map<string, string>> {
    const ids = [...new Set(tasks.map((task) => task.user_id).filter((id): id is string => !!id && isUuid(id)))];
    if (ids.length === 0) return new Map();

    const users = await this.db.getRepository(Users).find({ where: { user_id: In(ids) }, select: { user_id: true, username: true } });
    return new Map(users.map((user) => [user.user_id, user.username]));
  }
}
