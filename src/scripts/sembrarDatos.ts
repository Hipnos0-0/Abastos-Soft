import { PostgresClient } from '../infrastructure/database/PostgresClient';

async function main(): Promise<void> {
  const db = PostgresClient.obtener();
  await db.query(`
    INSERT INTO productores (nombre, rfc)
    SELECT 'Productor ' || g, 'PRO' || lpad(g::text, 6, '0') || 'AB1' FROM generate_series(1, 200) g
    ON CONFLICT (rfc) DO NOTHING`);
  await db.query(`
    INSERT INTO productos_agricolas (nombre, categoria, unidad)
    SELECT 'Producto ' || g, 'fruta', 'caja' FROM generate_series(1, 20) g
    ON CONFLICT (nombre) DO NOTHING`);
  await db.query(`
    INSERT INTO entradas_consignacion (productor_id)
    SELECT p.id FROM productores p CROSS JOIN generate_series(1, 10)`);
  await db.query(`
    INSERT INTO lotes (entrada_id, producto_id, productor_id, cantidad_cajas, peso_kg, frescura)
    SELECT e.id, p.id, e.productor_id, c.cajas, round((c.cajas * (8 + random() * 12))::numeric, 2),
           1 + floor(random() * 4)::int
    FROM entradas_consignacion e CROSS JOIN productos_agricolas p
    CROSS JOIN LATERAL (SELECT 1 + floor(random() * 99)::int + 0 * e.id * p.id AS cajas) c
    WHERE random() < 0.6`);
  await db.query('ANALYZE productores');
  await db.query('ANALYZE lotes');
  const { rows } = await db.query<{ total: string }>('SELECT count(*) AS total FROM lotes');
  console.log(`Listo. Lotes en la base: ${rows[0].total}`);
  await PostgresClient.cerrar();
}

main().catch((err: unknown) => {
  console.error('No se pudo sembrar:', err instanceof Error ? err.message : err);
  process.exit(1);
});
