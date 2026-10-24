// src/components/comments/comments_entity.ts
import { Entity, Index, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, ManyToOne, JoinColumn } from 'typeorm';
import { Users } from '../users/users_entity';
import { Tasks } from '../tasks/tasks_entity';

@Index(['task_id', 'created_at'])
@Entity('comments')
export class Comments {
  @PrimaryGeneratedColumn('uuid')
  comment_id!: string;

  @Column({ type: 'text', nullable: false })
  comment!: string;

  @Column('uuid')
  task_id!: string;

  @ManyToOne(() => Tasks, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'task_id' })
  task!: Tasks;

  @Column('uuid', { nullable: true })
  user_id!: string | null;

  @ManyToOne(() => Users, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'user_id' })
  user!: Users | null;

  @Column({ type: 'text', nullable: true })
  supported_files!: string;

  @CreateDateColumn()
  created_at!: Date;

  @UpdateDateColumn()
  updated_at!: Date;
}
