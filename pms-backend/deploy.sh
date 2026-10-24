#!/bin/bash
set -e

SERVER_USER="ubuntu"
SERVER_IP="${SERVER_IP:?Define SERVER_IP, por ejemplo SERVER_IP=203.0.113.10}"
KEY_PATH="${KEY_PATH:-./mi_clave_ec2.pem}"
SSH_PORT="${SSH_PORT:-22}"
REMOTE_DIR="/home/ubuntu/pms-backend"
VER=$(node -p "require('./package.json').version")
ARCHIVE_NAME="pms_be_$VER.tgz"
ARCHIVE_PATH="./binaries/$ARCHIVE_NAME"

if [ ! -f "$ARCHIVE_PATH" ]; then
  echo "No existe $ARCHIVE_PATH. Ejecuta primero: bash mkpackage.sh"
  exit 1
fi

echo "=========================================="
echo "Iniciando despliegue hacia $SERVER_IP"
echo "=========================================="

ssh -p "$SSH_PORT" -i "$KEY_PATH" "$SERVER_USER@$SERVER_IP" "mkdir -p $REMOTE_DIR"
scp -P "$SSH_PORT" -i "$KEY_PATH" "$ARCHIVE_PATH" "$SERVER_USER@$SERVER_IP:$REMOTE_DIR/"

ssh -p "$SSH_PORT" -i "$KEY_PATH" "$SERVER_USER@$SERVER_IP" \
  "cd $REMOTE_DIR && tar -xzf $ARCHIVE_NAME && npm ci --omit=dev && pm2 startOrRestart ecosystem.config.js --env production && pm2 save"

echo "=========================================="
echo "Despliegue finalizado."
echo "=========================================="
