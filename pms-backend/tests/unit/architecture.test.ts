// tests/unit/architecture.test.ts
import fs from 'fs';
import path from 'path';
import { expect } from 'chai';

const SRC = path.resolve(__dirname, '../../src');

const LAYERS: Record<string, number> = { domain: 0, use_cases: 1, adapters: 2, infrastructure: 3 };

const filesOf = (directory: string): string[] => {
  const absolute = path.join(SRC, directory);
  if (!fs.existsSync(absolute)) return [];
  return fs.readdirSync(absolute, { withFileTypes: true }).flatMap((entry) => {
    const relative = path.join(directory, entry.name);
    if (entry.isDirectory()) return filesOf(relative);
    return entry.name.endsWith('.ts') ? [relative] : [];
  });
};

const importsOf = (file: string): string[] => {
  const source = fs.readFileSync(path.join(SRC, file), 'utf8');
  const found: string[] = [];
  const pattern = /(?:import|export)\s+(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source)) !== null) found.push(match[1]);
  return found;
};

const layerOf = (file: string): number | undefined => LAYERS[file.split(path.sep)[0]];

const resolveLayer = (from: string, specifier: string): { kind: 'package' } | { kind: 'layer'; layer: number } | { kind: 'outside'; target: string } => {
  if (!specifier.startsWith('.')) return { kind: 'package' };
  const target = path.relative(SRC, path.resolve(path.dirname(path.join(SRC, from)), specifier));
  const layer = LAYERS[target.split(path.sep)[0]];
  return layer === undefined ? { kind: 'outside', target } : { kind: 'layer', layer };
};

describe('Pruebas de arquitectura: regla de dependencia', () => {
  const layered = Object.keys(LAYERS).flatMap(filesOf);

  it('debe existir código en cada capa', () => {
    for (const layer of Object.keys(LAYERS)) {
      expect(filesOf(layer).length, layer).to.be.greaterThan(0);
    }
  });

  it('las capas internas no deben importar frameworks ni librerías de infraestructura', () => {
    const banned = /^(express|typeorm|ioredis|bullmq|multer|jsonwebtoken|bcrypt|bcryptjs|nodemailer|pg|redis|@aws-sdk|helmet|@bull-board|express-validator|reflect-metadata)(\/|$)/;
    const offenders = layered
      .filter((file) => layerOf(file)! <= LAYERS.use_cases)
      .flatMap((file) => importsOf(file).filter((specifier) => banned.test(specifier)).map((specifier) => `${file} -> ${specifier}`));
    expect(offenders).to.deep.equal([]);
  });

  it('cada capa solo debe depender de capas internas o de la suya', () => {
    const offenders = layered.flatMap((file) =>
      importsOf(file).flatMap((specifier) => {
        const resolved = resolveLayer(file, specifier);
        if (resolved.kind === 'layer' && resolved.layer > layerOf(file)!) return [`${file} -> ${specifier}`];
        return [];
      })
    );
    expect(offenders).to.deep.equal([]);
  });

  it('el dominio y los casos de uso no deben importar código fuera de las capas limpias', () => {
    const offenders = layered
      .filter((file) => layerOf(file)! <= LAYERS.use_cases)
      .flatMap((file) =>
        importsOf(file).flatMap((specifier) => {
          const resolved = resolveLayer(file, specifier);
          return resolved.kind === 'outside' ? [`${file} -> ${specifier}`] : [];
        })
      );
    expect(offenders).to.deep.equal([]);
  });

  it('el dominio no debe importar casos de uso, adaptadores ni infraestructura', () => {
    const offenders = filesOf('domain').flatMap((file) =>
      importsOf(file).flatMap((specifier) => {
        const resolved = resolveLayer(file, specifier);
        return resolved.kind === 'layer' && resolved.layer > LAYERS.domain ? [`${file} -> ${specifier}`] : [];
      })
    );
    expect(offenders).to.deep.equal([]);
  });
});
