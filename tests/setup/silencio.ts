// El logger JSON del servidor imprime una línea por petición: se silencia durante las pruebas.
beforeAll(() => {
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
});

afterAll(() => {
  jest.restoreAllMocks();
});
