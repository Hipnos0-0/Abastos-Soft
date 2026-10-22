// src/infrastructure/composition.ts
import { DatabaseUtil } from '../utils/db';
import { CreateTaskUseCase } from '../use_cases/create_task';
import { TypeOrmTaskRepository } from '../adapters/tasks/typeorm_task_repository';
import { TypeOrmProjectReader, TypeOrmUserReader } from '../adapters/tasks/typeorm_lookups';
import { NotificationTaskEvents } from '../adapters/tasks/notification_task_events';
import { ActivityTaskEvents } from '../adapters/tasks/activity_task_events';
import { CompositeTaskEvents } from '../adapters/tasks/composite_task_events';
import { RabbitTaskEvents } from '../adapters/tasks/rabbit_task_events';
import { rabbitEnabled } from '../messaging/rabbitmq_connection';
import { Tasks } from '../components/tasks/tasks_entity';
import { Projects } from '../components/projects/projects_entity';
import { Users } from '../components/users/users_entity';

export const buildCreateTaskUseCase = (): CreateTaskUseCase => {
  const db = new DatabaseUtil();
  return new CreateTaskUseCase(
    new TypeOrmTaskRepository(db.getRepository(Tasks)),
    new TypeOrmProjectReader(db.getRepository(Projects)),
    new TypeOrmUserReader(db.getRepository(Users)),
    new CompositeTaskEvents([rabbitEnabled() ? new RabbitTaskEvents(new NotificationTaskEvents()) : new NotificationTaskEvents(), new ActivityTaskEvents()])
  );
};
