const { Transform } = require('node:stream');

function csvTransform() {
  let headerEnviado = false;

  return new Transform({
    objectMode: true, 
    transform(venta, encoding, callback) {
      let salida = '';

      if (!headerEnviado) {
        salida += Object.keys(venta).join(',') + '\n';
        headerEnviado = true;
      }
      salida += Object.values(venta).join(',') + '\n';


      callback(null, Buffer.from(salida, 'utf-8'));
    },
  });
}

module.exports = { csvTransform };