/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  testMatch: ['**/*.test.ts'],
  setupFiles: ['<rootDir>/tests/setup/entorno.ts'],
  setupFilesAfterEnv: ['<rootDir>/tests/setup/silencio.ts'],
  globalSetup: '<rootDir>/tests/setup/global.ts',
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: 'tsconfig.test.json' }] },
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/server.ts',
    '!src/scripts/**',
    // Código de las primeras semanas (en memoria), fuera del alcance de estas pruebas
    '!src/routes/**',
    '!src/utils/**',
    '!src/application/use-cases/**',
    '!src/domain/value-objects/**',
    '!src/domain/entities/Cliente.ts',
    '!src/domain/entities/Venta.ts',
    '!src/domain/repositories/IClienteRepository.ts',
    '!src/domain/repositories/IVentaRepository.ts',
    '!src/infrastructure/repositories/*Memoria.ts',
  ],
  coverageDirectory: 'coverage',
  testTimeout: 30000,
};
