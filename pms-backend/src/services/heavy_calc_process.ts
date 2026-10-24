// src/services/heavy_calc_process.ts
export const heavyCalc = (numero: number): number => {
  let resultado = 0;
  for (let i = 0; i < numero; i++) {
    resultado += Math.sqrt(i);
  }
  return resultado;
};

process.on('message', (data: { numero: number }) => {
  if (!process.send) return;
  try {
    if (!data || !Number.isInteger(data.numero) || data.numero < 0) throw new RangeError('numero debe ser un entero mayor o igual a 0');
    process.send({ resultado: heavyCalc(data.numero) });
  } catch (error: any) {
    process.send({ error: { name: error?.name ?? 'Error', message: error?.message ?? String(error) } });
  }
});
