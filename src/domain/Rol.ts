export const ROLES = [
  'administrador_bodega',
  'cajero_bascula',
  'encargado_anden',
  'productor',
] as const;

export type Rol = (typeof ROLES)[number];

export function esRol(valor: unknown): valor is Rol {
  return typeof valor === 'string' && (ROLES as readonly string[]).includes(valor);
}
