const { URL } = require('node:url');

const ventasRoutes = require('./routes/ventas.routes');
const { logger } = require('./middlewares/logger');
const reportesRoutes = require('./routes/reportes.routes');

// Demo Semana 1: I/O async vs bloqueante
async function obtenerVentasAsync() {
  await new Promise((resolve) => setTimeout(resolve, 2000));
  return { cajas: 120, arpias: 45, total: 8500 };
}

function calcularVentaBloqueante() {
  let total = 0;

  for (let i = 0; i < 500_000_000; i++) {
    total += i % 3;
  }

  return total;
}

async function router(req, res) {
  logger(req);

  const parsedUrl = new URL(
    req.url,
    `http://${req.headers.host}`
  );

  const path = parsedUrl.pathname;
  const method = req.method;

  try {
    if (path === '/health' && method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok' }));
      return;
    }

    if (path === '/venta-async' && method === 'GET') {
      const resultado = await obtenerVentasAsync();

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(resultado));
      return;
    }

    if (path === '/venta-bloqueante' && method === 'GET') {
      const resultado = calcularVentaBloqueante();

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ resultado }));
      return;
    }

    if (path === '/ventas' && method === 'GET') {
      return ventasRoutes.listarVentas(req, res);
    }

    if (path === '/ventas' && method === 'POST') {
      return await ventasRoutes.crearVenta(req, res);
    }

    // Exportar reporte de ventas en CSV
    if (path === '/reportes/ventas/csv' && method === 'GET') {
      return await reportesRoutes.exportarVentasCsv(req, res);
    }

    // Importar ventas desde CSV
    if (path === '/ventas/importar' && method === 'POST') {
      return await ventasRoutes.importarVentasCsv(req, res);
    }

    const match = path.match(/^\/ventas\/(\d+)$/);

    if (match) {
      const id = match[1];

      if (method === 'GET') {
        return ventasRoutes.obtenerVenta(req, res, id);
      }

      if (method === 'PUT') {
        return await ventasRoutes.actualizarVenta(req, res, id);
      }

      if (method === 'DELETE') {
        return ventasRoutes.eliminarVenta(req, res, id);
      }
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Ruta no encontrada' }));

  } catch (err) {
    console.error('Error no controlado:', err.message);

    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Error interno del servidor' }));
  }
}

module.exports = { router };