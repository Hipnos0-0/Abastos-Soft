const http = require('node:http');
const { router } = require('./router');

const PORT = process.env.PORT || 3000;

const server = http.createServer(router);

server.listen(PORT, () => {
  console.log(`Servidor de Abastos Soft corriendo en http://localhost:${PORT}`);
});