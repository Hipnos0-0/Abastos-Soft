// tests/setup.ts
import 'dotenv/config';
import os from 'os';
import path from 'path';
import { randomBytes } from 'crypto';
import config from '../server_config.json';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || randomBytes(32).toString('hex');
process.env.DB_NAME = process.env.DB_NAME || 'pms_db_test';
process.env.QUEUE_PREFIX = 'bull-test';
process.env.STORAGE_PROVIDER = 'local';
process.env.LOCAL_UPLOAD_DIR = path.join(os.tmpdir(), `pms-test-uploads-${process.pid}`);
process.env.STORAGE_ENCRYPTION_KEY = randomBytes(32).toString('base64');
process.env.STORAGE_LOG = 'false';
process.env.ACTIVITY_LOG = 'false';
delete process.env.RABBITMQ_URL;
process.env.MAX_ACTIVE_TASKS_PER_PROJECT = '1000';
delete process.env.NOTIFY_WEBHOOK_URL;

if (process.env.DB_NAME === config.db_config.dbname) {
  throw new Error(
    `Las pruebas no pueden usar la base de datos de desarrollo (${config.db_config.dbname}). Define DB_NAME con otra base.`
  );
}
