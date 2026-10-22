const { parentPort, threadId } = require('node:worker_threads');

parentPort.on('message', (job) => {
  switch (job.op) {
    case 'echo':
      parentPort.postMessage({ result: { value: job.value, threadId } });
      break;
    case 'sleep':
      setTimeout(() => parentPort.postMessage({ result: { value: job.value, threadId } }), job.ms);
      break;
    case 'raw':
      parentPort.postMessage({ plain: job.value });
      break;
    case 'protocolError':
      parentPort.postMessage({ error: { name: 'RangeError', message: 'fallo controlado' } });
      break;
    case 'throw':
      throw new Error('excepción no controlada');
    case 'exit':
      process.exit(job.code ?? 0);
      break;
    case 'exitLater':
      parentPort.postMessage({ result: { value: job.value, threadId } });
      setTimeout(() => process.exit(0), 20);
      break;
    case 'hang':
      break;
    default:
      parentPort.postMessage({ error: { name: 'Error', message: `op desconocida ${job.op}` } });
  }
});
