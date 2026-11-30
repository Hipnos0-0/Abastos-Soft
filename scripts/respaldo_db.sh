#!/bin/sh
# Respaldo automatizado de PostgreSQL (RNF10).
#   - Genera un volcado comprimido (pg_dump -Fc) en RESPALDO_DIR.
#   - Repite cada RESPALDO_INTERVALO_HORAS horas (por defecto 24).
#   - Borra los respaldos con más de RESPALDO_RETENCION_DIAS días (por defecto 7).
#   - Con el argumento --una-vez hace un solo respaldo y termina.
# Usa las variables estándar de PostgreSQL: PGHOST, PGPORT, PGUSER, PGPASSWORD y PGDATABASE.
set -eu

DESTINO="${RESPALDO_DIR:-/respaldos}"
INTERVALO_HORAS="${RESPALDO_INTERVALO_HORAS:-24}"
RETENCION_DIAS="${RESPALDO_RETENCION_DIAS:-7}"
BASE="${PGDATABASE:-backend_db}"

mkdir -p "$DESTINO"

respaldar() {
  marca="$(date +%Y%m%d_%H%M%S)"
  archivo="$DESTINO/${BASE}_${marca}.dump"
  echo "[respaldo] $(date '+%Y-%m-%d %H:%M:%S') creando $archivo"
  if pg_dump --format=custom --no-owner --file="$archivo.parcial" "$BASE"; then
    mv "$archivo.parcial" "$archivo"
    echo "[respaldo] listo: $(wc -c < "$archivo") bytes"
  else
    rm -f "$archivo.parcial"
    echo "[respaldo] ERROR: no se pudo respaldar la base de datos" >&2
    return 1
  fi
  # Retención: elimina los respaldos antiguos
  find "$DESTINO" -name "${BASE}_*.dump" -mtime "+$RETENCION_DIAS" -exec rm -f {} +
}

if [ "${1:-}" = "--una-vez" ]; then
  respaldar
  exit $?
fi

echo "[respaldo] cada ${INTERVALO_HORAS} h, se conservan ${RETENCION_DIAS} días, destino $DESTINO"
while true; do
  respaldar || true
  sleep $((INTERVALO_HORAS * 3600))
done
