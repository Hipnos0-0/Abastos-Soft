const fs = require('fs');

const file = process.argv[2];
const config = JSON.parse(fs.readFileSync(file, 'utf8'));
config.db_config.password = '';
fs.writeFileSync(file, JSON.stringify(config, null, 2) + '\n');
console.log('Contraseña de base de datos excluida del paquete (define DB_PASSWORD en el servidor)');
