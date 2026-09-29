const http = require('node:http');
const fs = require('node:fs/promises');

const PORT = process.env.PORT || 3000;

// Simula una consulta a base de datos / lectura de disco (I/O real, no bloqueante)
async function obtenerVentasAsync() {
  await new Promise((resolve) => setTimeout(resolve, 2000)); // simula latencia de I/O
  return { cajas: 120, arpias: 45, total: 8500 };
}

// Simula un cálculo pesado en el mismo hilo (bloqueante, mal ejemplo a propósito)
function calcularVentaBloqueante() {
  let total = 0;
  for (let i = 0; i < 5_000_000_000; i++) {
    total += i % 3;
  }
  return total;
}

const server = http.createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json');

  if (req.url === '/health') {
    res.writeHead(200);
    res.end(JSON.stringify({ status: 'ok' }));
    return;
  }

  if (req.url === '/venta-async') {
    console.log('-> Entrando a /venta-async', new Date().toISOString());
    const resultado = await obtenerVentasAsync();
    console.log('-> Saliendo de /venta-async', new Date().toISOString());
    res.writeHead(200);
    res.end(JSON.stringify(resultado));
    return;
  }

  if (req.url === '/venta-bloqueante') {
    console.log('-> Entrando a /venta-bloqueante', new Date().toISOString());
    const resultado = calcularVentaBloqueante();
    console.log('-> Saliendo de /venta-bloqueante', new Date().toISOString());
    res.writeHead(200);
    res.end(JSON.stringify({ resultado }));
    return;
  }

  res.writeHead(404);
  res.end(JSON.stringify({ error: 'Ruta no encontrada' }));
});

server.listen(PORT, () => {
  console.log(`Servidor de Abastos Soft corriendo en http://localhost:${PORT}`);
});