import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const raiz = join(__dirname, '..', '..');
const leer = (ruta: string): string => readFileSync(join(raiz, ruta), 'utf8');

describe('Respaldo automatizado de la base de datos (RNF10)', () => {
  it('docker-compose define el servicio de respaldo con volumen y orden de arranque', () => {
    const compose = leer('docker-compose.yml');
    expect(compose).toContain('respaldo:');
    expect(compose).toContain('/scripts/respaldo_db.sh');
    expect(compose).toContain('./respaldos:/respaldos');
    expect(compose).toMatch(/respaldo:[\s\S]*depends_on:[\s\S]*service_healthy/);
  });

  it('el script respalda con pg_dump comprimido, aplica retención y admite --una-vez', () => {
    const script = leer('scripts/respaldo_db.sh');
    expect(script).toContain('pg_dump --format=custom');
    expect(script).toContain('RESPALDO_RETENCION_DIAS');
    expect(script).toContain('--una-vez');
    expect(script).not.toContain('\r');
  });

  it('existe el script de restauración y los respaldos no se versionan', () => {
    expect(leer('scripts/restaurar_db.sh')).toContain('pg_restore');
    expect(existsSync(join(raiz, '.gitattributes'))).toBe(true);
    expect(leer('.gitignore')).toContain('respaldos/');
  });
});
