const { parseBody } = require('../utils/parseBody');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');

// Simulación en memoria mientras no hay BD 
let ventas = [
  { id: 1, cliente: 'Frutas El Sol', producto: 'Caja de jitomate', cantidad: 20, total: 1200 },
];

function listarVentas(req, res) {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(ventas));
}

function obtenerVenta(req, res, id) {
  const venta = ventas.find((v) => v.id === Number(id));
  if (!venta) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Venta no encontrada' }));
    return;
  }
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(venta));
}

async function crearVenta(req, res) {
  const body = await parseBody(req);

  if (!body.cliente || !body.producto || !body.cantidad) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Faltan campos: cliente, producto, cantidad' }));
    return;
  }

  const nuevaVenta = {
    id: ventas.length + 1,
    cliente: body.cliente,
    producto: body.producto,
    cantidad: body.cantidad,
    total: body.cantidad * (body.precioUnitario || 0),
  };
  ventas.push(nuevaVenta);

  res.writeHead(201, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(nuevaVenta));
}

async function actualizarVenta(req, res, id) {
  const venta = ventas.find((v) => v.id === Number(id));
  if (!venta) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Venta no encontrada' }));
    return;
  }
  const body = await parseBody(req);
  Object.assign(venta, body);

  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(venta));
}

function eliminarVenta(req, res, id) {
  const index = ventas.findIndex((v) => v.id === Number(id));
  if (index === -1) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Venta no encontrada' }));
    return;
  }
  ventas.splice(index, 1);
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ mensaje: 'Venta eliminada' }));
}

// Convierte el stream crudo del body (texto CSV) en objetos JS, línea por línea,
// sin cargar el archivo completo en memoria.
function parseCsvLineTransform() {
  let buffer = '';
  let encabezados = null;

  return new Transform({
    objectMode: true,
    transform(chunk, encoding, callback) {
      buffer += chunk.toString('utf-8');
      const lineas = buffer.split('\n');
      buffer = lineas.pop(); 

      for (const linea of lineas) {
        if (!linea.trim()) continue;
        const valores = linea.split(',');
        if (!encabezados) {
          encabezados = valores.map((h) => h.trim());
          continue;
        }
        const objeto = {};
        encabezados.forEach((h, i) => (objeto[h] = valores[i]?.trim()));
        this.push(objeto);
      }
      callback();
    },
    flush(callback) {
      if (buffer.trim() && encabezados) {
        const valores = buffer.split(',');
        const objeto = {};
        encabezados.forEach((h, i) => (objeto[h] = valores[i]?.trim()));
        this.push(objeto);
      }
      callback();
    },
  });
}

async function importarVentasCsv(req, res) {
  const nuevasVentas = [];

  const acumulador = new Transform({
    objectMode: true,
    transform(objeto, encoding, callback) {
      nuevasVentas.push(objeto);
      callback();
    },
  });

  try {
    await pipeline(req, parseCsvLineTransform(), acumulador);

    nuevasVentas.forEach((v) => {
      ventas.push({
        id: ventas.length + 1,
        cliente: v.cliente,
        producto: v.producto,
        cantidad: Number(v.cantidad),
        total: Number(v.cantidad) * Number(v.precioUnitario || 0),
      });
    });

    res.writeHead(201, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ mensaje: `${nuevasVentas.length} ventas importadas` }));
  } catch (err) {
    console.error('Error importando CSV:', err.message);
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'CSV inválido' }));
  }
}

module.exports = { listarVentas, obtenerVenta, crearVenta, actualizarVenta, eliminarVenta };