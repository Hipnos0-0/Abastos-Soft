# Evidencia de índices (EXPLAIN ANALYZE)

Base con datos de prueba: 71,961 lotes, 16,795 ventas, 200 productores.

| Consulta | Índice usado | Tiempo de ejecución |
|---|---|---|
| `lotes WHERE producto_id = 3 AND productor_id = 5` | `IDX_lotes_producto_productor` (Bitmap Index Scan) | 0.715 ms |
| `lotes WHERE producto_id = 3 AND frescura = 4` | `IDX_lotes_producto_frescura` (Bitmap Index Scan) | 1.189 ms |
| `ventas WHERE fecha >= now() - 30 días AND tipo_pago = 'contado'` | `IDX_ventas_fecha_tipo_pago` (Bitmap Index Scan) | 12.287 ms |
| `productores WHERE rfc = '...'` | Seq Scan (la tabla tiene 200 filas; el planificador prefiere leerla completa; existe el índice único sobre `rfc`) | 0.043 ms |

Se reproduce con: `EXPLAIN (ANALYZE, BUFFERS) <consulta>;` en `psql`.
