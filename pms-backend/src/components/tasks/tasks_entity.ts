// src/components/tasks/tasks_entity.ts
import { Entity, Index, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, ManyToOne, JoinColumn } from 'typeorm';
import { Users } from '../users/users_entity';
import { Projects } from '../projects/projects_entity';
import { Priority, Status } from '../../domain/task_types';

export { Status, Priority };

@Index(['project_id', 'created_at'])
@Index(['user_id'])
@Entity('tasks')
export class Tasks {
  @PrimaryGeneratedColumn('uuid')
  task_id!: string;

  @Column({ length: 30, nullable: false, unique: true })
  name!: string;

  @Column({ length: 500, nullable: true })
  description!: string;

  // La columna y la relación comparten nombre: así se puede guardar el id y también cargar el objeto
  @Column('uuid')
  project_id!: string;

  @ManyToOne(() => Projects, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'project_id' })
  project!: Projects;

  @Column('uuid', { nullable: true })
  user_id!: string | null;

  @ManyToOne(() => Users, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'user_id' })
  user!: Users | null;

  @Column({ type: 'timestamp', nullable: true })
  estimated_start_time!: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  estimated_end_time!: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  actual_start_time!: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  actual_end_time!: Date | null;

  @Column({ type: 'enum', enum: Priority, default: Priority.Medium })
  priority!: Priority;

  @Column({ type: 'enum', enum: Status, default: Status.NotStarted })
  status!: Status;

  @Column({ type: 'text', nullable: true })
  supported_files!: string;

  @CreateDateColumn()
  created_at!: Date;

  @UpdateDateColumn()
  updated_at!: Date;
}
