// src/events/cdc_setup.ts
import { DataSource } from 'typeorm';

export const CDC_LOCK_KEY = 7_017_001;
export const TASK_TRIGGER = 'pms_task_events';
export const APPEND_ONLY_TRIGGER = 'pms_domain_events_append_only';

const CAPTURE_FUNCTION = `
CREATE OR REPLACE FUNCTION pms_capture_task_events() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO domain_events (event_type, aggregate_id, project_id, payload)
    VALUES ('TaskCreated', NEW.task_id, NEW.project_id, jsonb_build_object(
      'title', NEW.name, 'projectId', NEW.project_id, 'assignedUserId', NEW.user_id,
      'status', NEW.status::text, 'priority', NEW.priority::text));
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.project_id IS DISTINCT FROM OLD.project_id THEN
      INSERT INTO domain_events (event_type, aggregate_id, project_id, payload)
      VALUES ('TaskMoved', NEW.task_id, NEW.project_id,
        jsonb_build_object('fromProjectId', OLD.project_id, 'toProjectId', NEW.project_id));
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      INSERT INTO domain_events (event_type, aggregate_id, project_id, payload)
      VALUES ('TaskStatusChanged', NEW.task_id, NEW.project_id,
        jsonb_build_object('oldStatus', OLD.status::text, 'newStatus', NEW.status::text));
      IF NEW.status::text = 'Completed' THEN
        INSERT INTO domain_events (event_type, aggregate_id, project_id, payload)
        VALUES ('TaskCompleted', NEW.task_id, NEW.project_id,
          jsonb_build_object('oldStatus', OLD.status::text, 'newStatus', NEW.status::text));
      END IF;
    END IF;
    IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
      INSERT INTO domain_events (event_type, aggregate_id, project_id, payload)
      VALUES ('TaskAssigned', NEW.task_id, NEW.project_id,
        jsonb_build_object('oldUserId', OLD.user_id, 'newUserId', NEW.user_id));
    END IF;
    IF (NEW.name, NEW.description, NEW.priority::text, NEW.estimated_start_time, NEW.estimated_end_time)
       IS DISTINCT FROM (OLD.name, OLD.description, OLD.priority::text, OLD.estimated_start_time, OLD.estimated_end_time) THEN
      INSERT INTO domain_events (event_type, aggregate_id, project_id, payload)
      VALUES ('TaskUpdated', NEW.task_id, NEW.project_id, jsonb_build_object(
        'title', NEW.name, 'description', NEW.description, 'priority', NEW.priority::text,
        'estimatedStart', NEW.estimated_start_time, 'estimatedEnd', NEW.estimated_end_time));
    END IF;
    RETURN NEW;
  ELSE
    INSERT INTO domain_events (event_type, aggregate_id, project_id, payload)
    VALUES ('TaskDeleted', OLD.task_id, OLD.project_id, jsonb_build_object(
      'title', OLD.name, 'projectId', OLD.project_id, 'assignedUserId', OLD.user_id, 'status', OLD.status::text));
    RETURN OLD;
  END IF;
END;
$$ LANGUAGE plpgsql;`;

const APPEND_ONLY_FUNCTION = `
CREATE OR REPLACE FUNCTION pms_domain_events_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'domain_events es de solo anexar: % no está permitido', TG_OP USING ERRCODE = '55000';
END;
$$ LANGUAGE plpgsql;`;

const BACKFILL_CREATED = `
INSERT INTO domain_events (event_type, aggregate_id, project_id, occurred_at, payload)
SELECT 'TaskCreated', t.task_id, t.project_id, t.created_at::timestamptz,
  jsonb_build_object('title', t.name, 'projectId', t.project_id, 'assignedUserId', t.user_id,
    'status', 'Not-Started', 'priority', t.priority::text, 'backfilled', true)
FROM tasks t
WHERE NOT EXISTS (SELECT 1 FROM domain_events e WHERE e.aggregate_id = t.task_id)
ORDER BY t.created_at`;

const BACKFILL_STATUS = `
INSERT INTO domain_events (event_type, aggregate_id, project_id, occurred_at, payload)
SELECT 'TaskStatusChanged', t.task_id, t.project_id, t.updated_at::timestamptz,
  jsonb_build_object('oldStatus', 'Not-Started', 'newStatus', t.status::text, 'backfilled', true)
FROM tasks t
JOIN domain_events c ON c.aggregate_id = t.task_id AND c.event_type = 'TaskCreated' AND c.payload->>'backfilled' = 'true'
WHERE t.status::text <> 'Not-Started'
  AND NOT EXISTS (SELECT 1 FROM domain_events s WHERE s.aggregate_id = t.task_id AND s.event_type = 'TaskStatusChanged')
ORDER BY t.updated_at`;

export const installChangeCapture = async (dataSource: DataSource): Promise<void> => {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  try {
    await runner.query('SELECT pg_advisory_lock($1)', [CDC_LOCK_KEY]);
    try {
      await runner.query(CAPTURE_FUNCTION);
      await runner.query(`CREATE OR REPLACE TRIGGER ${TASK_TRIGGER} AFTER INSERT OR UPDATE OR DELETE ON tasks FOR EACH ROW EXECUTE FUNCTION pms_capture_task_events()`);
      await runner.query(APPEND_ONLY_FUNCTION);
      await runner.query(`CREATE OR REPLACE TRIGGER ${APPEND_ONLY_TRIGGER} BEFORE UPDATE OR DELETE ON domain_events FOR EACH ROW EXECUTE FUNCTION pms_domain_events_immutable()`);
      await runner.query(BACKFILL_CREATED);
      await runner.query(BACKFILL_STATUS);
    } finally {
      await runner.query('SELECT pg_advisory_unlock($1)', [CDC_LOCK_KEY]);
    }
  } finally {
    await runner.release();
  }
};
