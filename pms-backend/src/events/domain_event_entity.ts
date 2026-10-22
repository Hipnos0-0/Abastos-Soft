// src/events/domain_event_entity.ts
import { Entity, Index, PrimaryGeneratedColumn, Column } from 'typeorm';

@Index(['event_id'], { unique: true })
@Index(['aggregate_id', 'seq'])
@Index(['project_id', 'seq'])
@Entity('domain_events')
export class DomainEventRecord {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  seq!: string;

  @Column('uuid', { default: () => 'gen_random_uuid()' })
  event_id!: string;

  @Column({ type: 'varchar', length: 40 })
  event_type!: string;

  @Column({ type: 'varchar', length: 20, default: 'task' })
  aggregate_type!: string;

  @Column('uuid')
  aggregate_id!: string;

  @Column('uuid', { nullable: true })
  project_id!: string | null;

  @Column({ type: 'timestamptz', default: () => 'clock_timestamp()' })
  occurred_at!: Date;

  @Column('jsonb')
  payload!: Record<string, unknown>;
}
