import { api, detenerServidor, iniciarServidor } from '../helpers/app';
import { conToken, tokenDeRol } from '../helpers/usuarios';

const BASE = '/api/v1/examen-20034474';

describe('Examen 20034474', () => {
  let admin: string;
  let productor: string;

  beforeAll(async () => {
    await iniciarServidor();
    admin = await tokenDeRol('administrador_bodega');
    productor = await tokenDeRol('productor');
  });
  afterAll(detenerServidor);

  it('diagnostico: 401 sin token y 403 con rol productor', async () => {
    expect((await api().get(`${BASE}/diagnostico`)).status).toBe(401);
    expect((await api().get(`${BASE}/diagnostico`).set(conToken(productor))).status).toBe(403);
  });

  it('diagnostico: 200 con administrador y matricula correcta', async () => {
    const r = await api().get(`${BASE}/diagnostico`).set(conToken(admin));
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      matricula: '20034474',
      entidadPrincipal: 'ProductoAgricola',
      status: 'VERIFICADO_ZERO_AI',
    });
  });

  it('validar-nota: 401 sin token, 400 con payload invalido y 201 con valido', async () => {
    expect((await api().post(`${BASE}/validar-nota`).send({})).status).toBe(401);
    const invalidos = [
      {},
      { codigo: 'abc', cantidad: 1 },
      { codigo: 'ABCD', cantidad: 0 },
      { codigo: 'ABCD', cantidad: 1.5 },
      { codigo: 'ABCD', cantidad: '2' },
      { codigo: 'ABCD', cantidad: 2, extra: true },
    ];
    for (const cuerpo of invalidos) {
      const r = await api().post(`${BASE}/validar-nota`).set(conToken(admin)).send(cuerpo);
      expect([400, 422]).toContain(r.status);
    }
    const ok = await api()
      .post(`${BASE}/validar-nota`)
      .set(conToken(productor))
      .send({ codigo: 'ABCD', cantidad: 3 });
    expect(ok.status).toBe(201);
    expect(ok.body).toEqual({ ok: true, matricula: '20034474', codigo: 'ABCD', cantidad: 3 });
  });
});