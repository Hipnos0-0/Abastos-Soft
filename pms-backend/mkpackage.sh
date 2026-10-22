#!/bin/bash
set -e

VER=$(node -p "require('./package.json').version")
BUILD_DIR="./build"
DIST_DIR="./dist"
BINARIES_DIR="./binaries"

echo "=========================================="
echo "Iniciando empaquetado de producción v$VER"
echo "=========================================="

rm -rf "$BUILD_DIR" "$BINARIES_DIR"
mkdir -p "$BUILD_DIR" "$BINARIES_DIR"

echo "Compilando y ofuscando..."
npm run build:prod

cp package.json package-lock.json ecosystem.config.js "$BUILD_DIR/"
cp -r "$DIST_DIR" "$BUILD_DIR/dist"

node scripts/strip_db_password.js "$BUILD_DIR/dist/server_config.json"

ARCHIVE_NAME="pms_be_$VER.tgz"
echo "Comprimiendo $ARCHIVE_NAME..."
tar -czf "$BINARIES_DIR/$ARCHIVE_NAME" -C "$BUILD_DIR" .

echo "=========================================="
rm -rf "$BUILD_DIR"

echo "Paquete generado: $BINARIES_DIR/$ARCHIVE_NAME"
echo "=========================================="
