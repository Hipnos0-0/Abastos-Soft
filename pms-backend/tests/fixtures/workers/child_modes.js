process.on('message', (data) => {
  if (data.mode === 'hang') return;
  if (data.mode === 'crash') process.exit(1);
  if (data.mode === 'error') return process.send({ error: { name: 'TypeError', message: 'fallo en el hijo' } });
  process.send({ resultado: data.value });
});
