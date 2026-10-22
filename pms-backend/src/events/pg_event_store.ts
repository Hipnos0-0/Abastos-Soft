// src/events/pg_event_store.ts
import { DataSource } from 'typeorm';
import { DomainEvent } from './stream_processor';

export interface StreamFilter {
  asOf?: Date;
  afterSeq?: number;
  limit?: number;
}

interface EventRow {
  seq: string;
  event_id: string;
  event_type: string;
  aggregate_id: string;
  project_id: string | null;
  occurred_at: Date;
  payload: Record<string, unknown>;
}

const toEvent = (row: EventRow): DomainEvent => ({
  eventId: row.event_id,
  eventType: row.event_type,
  aggregateId: row.aggregate_id,
  projectId: row.project_id,
  timestamp: new Date(row.occurred_at),
  payload: row.payload,
  sequence: Number(row.seq)
});

export class PgEventStore {
  constructor(private readonly dataSource: DataSource) {}

  public async loadAggregateStream(aggregateId: string, filter: StreamFilter = {}): Promise<DomainEvent[]> {
    const params: unknown[] = [aggregateId];
    let where = 'aggregate_id = $1';
    if (filter.asOf) {
      params.push(filter.asOf);
      where += ` AND occurred_at <= $${params.length}`;
    }
    if (filter.afterSeq !== undefined) {
      params.push(filter.afterSeq);
      where += ` AND seq > $${params.length}`;
    }
    let sql = `SELECT * FROM domain_events WHERE ${where} ORDER BY seq ASC`;
    if (filter.limit !== undefined) {
      params.push(filter.limit);
      sql += ` LIMIT $${params.length}`;
    }
    return (await this.dataSource.query(sql, params) as EventRow[]).map(toEvent);
  }

  public async loadProjectStreams(projectId: string, asOf?: Date): Promise<DomainEvent[]> {
    const params: unknown[] = [projectId];
    let timeFilter = '';
    if (asOf) {
      params.push(asOf);
      timeFilter = ` AND e.occurred_at <= $${params.length}`;
    }
    const sql = `
      SELECT e.* FROM domain_events e
      WHERE e.aggregate_id IN (
        SELECT aggregate_id FROM domain_events WHERE project_id = $1
        UNION
        SELECT aggregate_id FROM domain_events WHERE payload->>'fromProjectId' = $1::text
      )${timeFilter}
      ORDER BY e.seq ASC`;
    return (await this.dataSource.query(sql, params) as EventRow[]).map(toEvent);
  }
}
