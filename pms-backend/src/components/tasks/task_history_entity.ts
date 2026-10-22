// src/components/tasks/task_history_entity.ts
import { Entity, Index, PrimaryGeneratedColumn, Column, CreateDateColumn, ManyToOne, JoinColumn } from 'typeorm';
import { Tasks } from './tasks_entity';

export type HistoryAction = 'status' | 'assign';

@Index(['task_id', 'created_at'])
@Entity('task_history')
export class TaskHistory {
  @PrimaryGeneratedColumn('uuid')
  history_id!: string;

  @Column('uuid')
  task_id!: string;

  @ManyToOne(() => Tasks, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'task_id' })
  task!: Tasks;

  @Column('uuid', { nullable: true })
  actor_id!: string | null;

  @Column({ type: 'varchar', length: 20 })
  action!: HistoryAction;

  @Column('jsonb')
  previous!: Record<string, unknown>;

  @Column('jsonb')
  current!: Record<string, unknown>;

  @Column({ default: false })
  undone!: boolean;

  @CreateDateColumn()
  created_at!: Date;
}
