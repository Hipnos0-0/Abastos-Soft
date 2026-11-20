/** Repite la comprobación hasta que se cumple o se acaba el tiempo (para trabajo asíncrono). */
export async function esperarHasta(
  condicion: () => Promise<boolean> | boolean,
  limiteMs = 10000,
  pasoMs = 50,
): Promise<void> {
  const inicio = Date.now();
  while (Date.now() - inicio < limiteMs) {
    if (await condicion()) return;
    await new Promise((resolver) => setTimeout(resolver, pasoMs));
  }
  throw new Error(`La condición no se cumplió en ${limiteMs} ms`);
}
