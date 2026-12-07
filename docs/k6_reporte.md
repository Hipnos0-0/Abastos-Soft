# Reporte de rendimiento k6 - Abastos Soft

Servidor evaluado: http://localhost:3000

## Resultados

| Métrica | Valor |
| --- | --- |
| Peticiones totales | 60912.00 |
| Peticiones por segundo | 602.66 |
| Latencia p(95) global (ms) | 8.87 |
| Latencia p(95) carga sostenida (ms) | 6.65 |
| Latencia p(95) pico súbito (ms) | 9.78 |
| Latencia promedio (ms) | 3.84 |
| Latencia máxima (ms) | 238.97 |
| Tasa de error | 0.00 |
| Usuarios virtuales máximos | 351.00 |
| Uso máximo de conexiones PostgreSQL (%) | 72.00 |
| Máximo de peticiones esperando conexión | 0.00 |
| Cache Hit Ratio (0 a 1) | 1.00 |

## Umbrales

| Métrica | Umbral | Resultado |
| --- | --- | --- |
| `cache_hit_ratio` | `value>0.8` | cumple |
| `pg_pool_esperando` | `max<5` | cumple |
| `pg_conexiones_uso_pct` | `max<90` | cumple |
| `http_req_failed{escenario:pico}` | `rate<0.01` | cumple |
| `checks` | `rate>0.99` | cumple |
| `http_req_failed` | `rate<0.01` | cumple |
| `http_req_failed{escenario:sostenida}` | `rate<0.01` | cumple |
| `http_req_duration` | `p(95)<200` | cumple |
| `http_req_duration{escenario:pico}` | `p(95)<200` | cumple |
| `http_req_duration{escenario:sostenida}` | `p(95)<200` | cumple |
