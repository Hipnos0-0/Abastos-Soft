const { parseBody } = require('../utils/parseBody');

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

module.exports = { listarVentas, obtenerVenta, crearVenta, actualizarVenta, eliminarVenta };