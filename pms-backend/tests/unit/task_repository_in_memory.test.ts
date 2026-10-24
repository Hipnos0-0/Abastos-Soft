// tests/unit/task_repository_in_memory.test.ts
import { InMemoryTaskRepository } from '../helpers/in_memory_task_repository';
import { taskRepositoryContract } from '../contract/task_repository_contract';

taskRepositoryContract('en memoria', async () => ({
  repository: new InMemoryTaskRepository(),
  projectId: '11111111-1111-4111-8111-111111111111',
  otherProjectId: '22222222-2222-4222-8222-222222222222',
  userId: '33333333-3333-4333-8333-333333333333'
}));
