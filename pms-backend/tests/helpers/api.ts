// tests/helpers/api.ts
import request from 'supertest';
import { createApp } from '../../src/app';
import { TEST_ADMIN } from './state';

export const app = createApp();

export const login = async (email: string, password: string): Promise<string> => {
  const res = await request(app).post('/api/users/login').send({ email, password });
  return res.body.data?.accessToken as string;
};

export const adminToken = (): Promise<string> => login(TEST_ADMIN.email, TEST_ADMIN.password);

export const createRoleAndUser = async (
  token: string,
  suffix: string,
  rights: string,
  password = 'Prueba123!'
): Promise<{ roleId: string; userId: string; email: string; token: string }> => {
  const role = await request(app).post('/api/roles').set('Authorization', `Bearer ${token}`)
    .send({ name: `Rol ${suffix}`, description: 'Rol de prueba', rights });
  const email = `${suffix}@test.local`;
  const user = await request(app).post('/api/users').set('Authorization', `Bearer ${token}`)
    .send({ fullname: `Usuario ${suffix}`, username: suffix, email, password, role_ids: [role.body.data.role_id] });
  return {
    roleId: role.body.data.role_id,
    userId: user.body.data.user_id,
    email,
    token: await login(email, password)
  };
};
