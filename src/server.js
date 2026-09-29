const cluster = require('node:cluster');
const os = require('node:os');
const http = require('node:http');
const { router } = require('./router');

const PORT = process.env.PORT || 3000;

if (cluster.isPrimary) {
  const numCPUs = os.cpus().length;
  console.log(`Proceso primario ${process.pid}. Levantando ${numCPUs} workers...`);

  for (let i = 0; i < numCPUs; i++) cluster.fork();

  cluster.on('exit', (worker, code, señal) => {
    console.log(`Worker ${worker.process.pid} murió (${señal || code}). Levantando reemplazo...`);
    cluster.fork();
  });
} else {
  const server = http.createServer(router);

  server.listen(PORT, () => {
    console.log(`Worker ${process.pid} escuchando en http://localhost:${PORT}`);
  });

  function apagarOrdenadamente(señal) {
    console.log(`Worker ${process.pid} recibió ${señal}. Cerrando conexiones en curso...`);
    server.close(() => {
      console.log(`Worker ${process.pid} cerrado correctamente.`);
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref(); // por si algo se cuelga
  }

  process.on('SIGINT', () => apagarOrdenadamente('SIGINT'));
  process.on('SIGTERM', () => apagarOrdenadamente('SIGTERM'));
}