// src/engines/simple_log_engine.ts
import * as fs from 'fs';
import * as path from 'path';

interface IndexEntry {
  offset: number;
  length: number;
}

interface LogRecord {
  key: string;
  value?: string;
  deleted?: true;
}

const NEWLINE = 0x0a;

export class SimpleLogEngine {
  private index = new Map<string, IndexEntry>();
  private fileOffset = 0;
  private fd: number;

  constructor(private readonly filepath: string) {
    fs.mkdirSync(path.dirname(filepath), { recursive: true });
    fs.closeSync(fs.openSync(filepath, 'a'));
    this.recover();
    this.fd = fs.openSync(filepath, 'a+');
  }

  public async set(key: string, value: string): Promise<void> {
    this.append({ key, value });
  }

  public async delete(key: string): Promise<boolean> {
    if (!this.index.has(key)) return false;
    this.append({ key, deleted: true });
    return true;
  }

  public async get(key: string): Promise<string | null> {
    const entry = this.index.get(key);
    if (entry === undefined) return null;

    const buffer = Buffer.alloc(entry.length);
    fs.readSync(this.fd, buffer, 0, entry.length, entry.offset);
    return (JSON.parse(buffer.toString('utf-8')) as LogRecord).value ?? null;
  }

  public async has(key: string): Promise<boolean> {
    return this.index.has(key);
  }

  public get size(): number {
    return this.index.size;
  }

  public get bytes(): number {
    return this.fileOffset;
  }

  public async compact(): Promise<void> {
    const temporary = `${this.filepath}.compact`;
    const out = fs.openSync(temporary, 'w');
    const fresh = new Map<string, IndexEntry>();
    let offset = 0;

    try {
      for (const key of [...this.index.keys()].sort()) {
        const value = await this.get(key);
        const buffer = Buffer.from(JSON.stringify({ key, value }) + '\n', 'utf-8');
        fs.writeSync(out, buffer);
        fresh.set(key, { offset, length: buffer.length - 1 });
        offset += buffer.length;
      }
      fs.fsyncSync(out);
    } finally {
      fs.closeSync(out);
    }

    fs.closeSync(this.fd);
    fs.renameSync(temporary, this.filepath);
    this.fd = fs.openSync(this.filepath, 'a+');
    this.index = fresh;
    this.fileOffset = offset;
  }

  public close(): void {
    fs.closeSync(this.fd);
  }

  private append(record: LogRecord): void {
    const buffer = Buffer.from(JSON.stringify(record) + '\n', 'utf-8');
    fs.writeSync(this.fd, buffer, 0, buffer.length);

    if (record.deleted) {
      this.index.delete(record.key);
    } else {
      this.index.set(record.key, { offset: this.fileOffset, length: buffer.length - 1 });
    }
    this.fileOffset += buffer.length;
  }

  private recover(): void {
    const data = fs.readFileSync(this.filepath);
    let start = 0;

    while (start < data.length) {
      const end = data.indexOf(NEWLINE, start);
      if (end === -1) break;

      const record = this.parse(data.subarray(start, end));
      if (record === null) break;

      if (record.deleted) {
        this.index.delete(record.key);
      } else {
        this.index.set(record.key, { offset: start, length: end - start });
      }
      start = end + 1;
    }

    if (start < data.length) fs.truncateSync(this.filepath, start);
    this.fileOffset = start;
  }

  private parse(line: Buffer): LogRecord | null {
    try {
      const record = JSON.parse(line.toString('utf-8')) as LogRecord;
      return typeof record.key === 'string' ? record : null;
    } catch {
      return null;
    }
  }
}
