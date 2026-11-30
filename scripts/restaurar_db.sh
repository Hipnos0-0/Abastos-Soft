#!/bin/sh
# Restaura un respaldo creado por respaldo_db.sh.
#   uso: sh scripts/restaurar_db.sh respaldos/backend_db_20261129_230000.dump [base_destino]
# Usa PGHOST, PGPORT, PGUSER y PGPASSWORD. La base destino debe existir (por defecto PGDATABASE).
set -eu

ARCHIVO="${1:?Indica el archivo .dump a restaurar}"
BASE="${2:-${PGDATABASE:-backend_db}}"

[ -f "$ARCHIVO" ] || { echo "No existe el archivo: $ARCHIVO" >&2; exit 1; }
echo "[restaurar] $ARCHIVO -> base '$BASE'"
pg_restore --clean --if-exists --no-owner --dbname="$BASE" "$ARCHIVO"
echo "[restaurar] listo"
