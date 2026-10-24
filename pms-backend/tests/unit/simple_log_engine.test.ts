// tests/unit/simple_log_engine.test.ts
import fs from 'fs';
import os from 'os';
import path from 'path';
import { expect } from 'chai';
import { SimpleLogEngine } from '../../src/engines/simple_log_engine';

describe('Pruebas unitarias: motor de registro append-only (Bitcask)', () => {
  let directory: string;
  let file: string;
  let opened: SimpleLogEngine[];

  const open = (): SimpleLogEngine => {
    const engine = new SimpleLogEngine(file);
    opened.push(engine);
    return engine;
  };

  const closeAll = () => {
    for (const engine of opened) {
      try {
        engine.close();
      } catch {
        continue;
      }
    }
    opened = [];
  };

  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pms-log-engine-'));
    file = path.join(directory, 'nested', 'datos.log');
    opened = [];
  });

  afterEach(() => {
    closeAll();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it('debe crear el directorio y devolver null para claves inexistentes', async () => {
    const engine = open();
    expect(await engine.get('nada')).to.equal(null);
    expect(fs.existsSync(file)).to.equal(true);
  });

  it('debe guardar y leer valores', async () => {
    const engine = open();
    await engine.set('a', '1');
    await engine.set('b', '2');

    expect(await engine.get('a')).to.equal('1');
    expect(await engine.get('b')).to.equal('2');
    expect(engine.size).to.equal(2);
  });

  it('debe devolver siempre el último valor de una clave', async () => {
    const engine = open();
    await engine.set('a', 'viejo');
    await engine.set('a', 'nuevo');

    expect(await engine.get('a')).to.equal('nuevo');
    expect(engine.size).to.equal(1);
  });

  it('debe leer valores más largos de 1 KB completos', async () => {
    const engine = open();
    const long = 'x'.repeat(10_000);
    await engine.set('largo', long);
    expect(await engine.get('largo')).to.equal(long);
  });

  it('debe conservar saltos de línea, comillas y caracteres Unicode', async () => {
    const engine = open();
    const value = 'línea 1\nlínea 2\r\n"comillas" ñ 日本語 😀';
    await engine.set('clave\ncon salto', value);
    expect(await engine.get('clave\ncon salto')).to.equal(value);
  });

  it('debe aceptar valores y claves vacíos', async () => {
    const engine = open();
    await engine.set('', 'vacía');
    await engine.set('k', '');
    expect(await engine.get('')).to.equal('vacía');
    expect(await engine.get('k')).to.equal('');
  });

  it('debe borrar con una lápida y no tocar claves inexistentes', async () => {
    const engine = open();
    await engine.set('a', '1');

    expect(await engine.delete('a')).to.equal(true);
    expect(await engine.get('a')).to.equal(null);
    expect(await engine.has('a')).to.equal(false);
    expect(await engine.delete('a')).to.equal(false);
    expect(await engine.delete('nunca')).to.equal(false);
  });

  it('debe reconstruir el índice al reabrir el archivo, incluidos borrados y actualizaciones', async () => {
    const first = open();
    await first.set('a', '1');
    await first.set('b', '2');
    await first.set('a', '3');
    await first.delete('b');
    first.close();

    const second = open();
    expect(await second.get('a')).to.equal('3');
    expect(await second.get('b')).to.equal(null);
    expect(second.size).to.equal(1);

    await second.set('c', '4');
    expect(await second.get('c')).to.equal('4');
    expect(await second.get('a')).to.equal('3');
  });

  it('debe seguir escribiendo en el offset correcto tras reabrir', async () => {
    const first = open();
    await first.set('a', 'uno');
    first.close();
    const second = open();
    await second.set('b', 'dos');
    second.close();

    const third = open();
    expect(await third.get('a')).to.equal('uno');
    expect(await third.get('b')).to.equal('dos');
  });

  it('debe descartar una última línea incompleta por una caída a mitad de escritura', async () => {
    const first = open();
    await first.set('a', '1');
    first.close();
    fs.appendFileSync(file, '{"key":"b","value":"trunc');

    const second = open();
    expect(await second.get('a')).to.equal('1');
    expect(await second.get('b')).to.equal(null);
    await second.set('b', '2');
    second.close();

    const third = open();
    expect(await third.get('b')).to.equal('2');
    expect(fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)).to.have.lengthOf(2);
  });

  it('debe detener la recuperación en una línea corrupta y truncar desde ahí', async () => {
    const first = open();
    await first.set('a', '1');
    first.close();
    fs.appendFileSync(file, 'esto no es json\n{"key":"x","value":"9"}\n');

    const second = open();
    expect(await second.get('a')).to.equal('1');
    expect(await second.get('x')).to.equal(null);
  });

  it('debe compactar el archivo conservando solo el valor vigente de cada clave', async () => {
    const engine = open();
    for (let i = 0; i < 50; i++) await engine.set('contador', String(i));
    await engine.set('otro', 'fijo');
    await engine.set('borrada', 'x');
    await engine.delete('borrada');
    const before = engine.bytes;

    await engine.compact();

    expect(engine.bytes).to.be.lessThan(before);
    expect(engine.bytes).to.equal(fs.statSync(file).size);
    expect(await engine.get('contador')).to.equal('49');
    expect(await engine.get('otro')).to.equal('fijo');
    expect(await engine.get('borrada')).to.equal(null);
    expect(engine.size).to.equal(2);
    expect(fs.existsSync(`${file}.compact`)).to.equal(false);
  });

  it('debe seguir funcionando después de compactar, también al reabrir', async () => {
    const engine = open();
    await engine.set('a', '1');
    await engine.set('a', '2');
    await engine.compact();
    await engine.set('b', '3');
    await engine.set('a', '4');
    engine.close();

    const reopened = open();
    expect(await reopened.get('a')).to.equal('4');
    expect(await reopened.get('b')).to.equal('3');
  });

  it('debe compactar un motor vacío sin error', async () => {
    const engine = open();
    await engine.compact();
    expect(engine.size).to.equal(0);
    expect(engine.bytes).to.equal(0);
  });
});
