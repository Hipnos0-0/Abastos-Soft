// src/components/users/users_controller.ts
import { Request, Response } from 'express';
import * as jwt from 'jsonwebtoken';
import { UsersService } from './users_service';
import { Users } from './users_entity';
import { bcryptCompare, encryptString, parsePagination, SERVER_CONST } from '../../utils/common';
import { DatabaseUtil } from '../../utils/db';
import { sendMail } from '../../utils/email_util';
import { CacheUtil } from '../../utils/cache_util';

// Quita la contraseña de un usuario o de una lista de usuarios
const sanitize = (data: any): any => {
  if (Array.isArray(data)) return data.map((u) => sanitize(u));
  if (data && typeof data === 'object') {
    const { password, ...resto } = data;
    return resto;
  }
  return data;
};

export class UsersUtil {
  public static async getUserFromUsername(username: string): Promise<Users | null> {
    const repo = new DatabaseUtil().getRepository(Users);
    return repo.findOne({ where: { username } });
  }
    public static async getUserByEmail(email: string): Promise<Users | null> {
    const repo = new DatabaseUtil().getRepository(Users);
    return repo.findOne({ where: { email } });
  }

  // Precarga de todos los usuarios (sin contraseña) en Redis al arrancar el servidor
  public static async putAllUsersInCache(): Promise<void> {
    const result = await new UsersService().findAll();
    if (result.statusCode !== 200 || !Array.isArray(result.data)) {
      console.error(`Error al ejecutar putAllUsersInCache: ${result.message}`);
      return;
    }

    const users: Users[] = sanitize(result.data);
    const saved = await Promise.all(users.map((user) => CacheUtil.set('User', user.user_id, user)));
    console.log(`Usuarios cargados en caché: ${saved.filter(Boolean).length} de ${users.length}`);
  }
}

export class UserController {
  // Funciones flecha para que 'this' no se pierda al pasarlas a las rutas.
  // El servicio se crea dentro de cada petición, porque la BD no está lista al arrancar.

  public addHandler = async (req: Request, res: Response): Promise<void> => {
    const body = { ...req.body, password: await encryptString(req.body.password) };
    const result = await new UsersService().create(body);
    if (result.statusCode === 201) result.data = sanitize(result.data);
    res.status(result.statusCode).json(result);
  };

  public getAllHandler = async (req: Request, res: Response): Promise<void> => {
    const { page, limit } = parsePagination(req.query);
    const result = await new UsersService().findPaginated({}, page, limit);
    if (result.statusCode === 200) result.data = sanitize(result.data);
    res.status(result.statusCode).json(result);
  };

  // Cache-aside: primero Redis; si no está, PostgreSQL y luego se guarda en caché (sin contraseña)
  public getOneHandler = async (req: Request, res: Response): Promise<void> => {
    const userId = String(req.params.id);

    const userFromCache = await CacheUtil.get('User', userId);
    if (userFromCache) {
      res.status(200).json({ statusCode: 200, status: 'success', data: userFromCache });
      return;
    }

    const result = await new UsersService().findOne(userId);
    if (result.statusCode === 200) {
      result.data = sanitize(result.data);
      await CacheUtil.set('User', userId, result.data);
    }
    res.status(result.statusCode).json(result);
  };

  public updateHandler = async (req: Request, res: Response): Promise<void> => {
    const userId = String(req.params.id);
    const body = { ...req.body };
    if (body.password) body.password = await encryptString(body.password);

    const result = await new UsersService().update(userId, body);
    if (result.statusCode === 200) {
      // El capítulo solo invalida al borrar; también hay que hacerlo al actualizar para no servir datos viejos
      await CacheUtil.remove('User', userId);
      result.data = sanitize(result.data);
    }
    res.status(result.statusCode).json(result);
  };

  public deleteHandler = async (req: Request, res: Response): Promise<void> => {
    const userId = String(req.params.id);
    const result = await new UsersService().delete(userId);
    if (result.statusCode === 200) await CacheUtil.remove('User', userId);
    res.status(result.statusCode).json(result);
  };

  public changePasswordHandler = async (req: Request, res: Response): Promise<void> => {
    const userId = req.user?.user_id as string;
    const current = await new UsersService().findOne(userId);
    if (current.statusCode !== 200) {
      res.status(current.statusCode).json(current);
      return;
    }

    const user = current.data as Users;
    const isCurrentValid = await bcryptCompare(req.body.currentPassword, user.password);
    if (!isCurrentValid) {
      res.status(400).json({ statusCode: 400, status: 'error', message: 'La contraseña actual es incorrecta' });
      return;
    }

    const result = await new UsersService().update(userId, { password: await encryptString(req.body.newPassword) });
    if (result.statusCode === 200) await CacheUtil.remove('User', userId);
    res.status(result.statusCode).json(
      result.statusCode === 200
        ? { statusCode: 200, status: 'success', message: 'Contraseña actualizada' }
        : result
    );
  };

  // ---------- Inicio de sesión (público) ----------
  public login = async (req: Request, res: Response): Promise<void> => {
    const { email, password } = req.body;
    const service = new UsersService();

    const result = await service.findAll({ email });
    if (!result.data || (result.data as Users[]).length === 0) {
      res.status(404).json({ statusCode: 404, status: 'error', message: 'Correo electrónico no encontrado' });
      return;
    }

    const user = (result.data as Users[])[0];
    const isPasswordValid = await bcryptCompare(password, user.password);
    if (!isPasswordValid) {
      res.status(400).json({ statusCode: 400, status: 'error', message: 'Contraseña incorrecta' });
      return;
    }

    const accessToken = jwt.sign(
      { user_id: user.user_id, email: user.email, username: user.username },
      SERVER_CONST.JWTSECRET,
      { expiresIn: SERVER_CONST.ACCESS_TOKEN_EXPIRY_TIME_SECONDS }
    );

    const refreshToken = jwt.sign(
      { user_id: user.user_id, email: user.email, username: user.username },
      SERVER_CONST.JWTSECRET,
      { expiresIn: SERVER_CONST.REFRESH_TOKEN_EXPIRY_TIME_SECONDS }
    );

    res.status(200).json({
      statusCode: 200,
      status: 'success',
      data: { accessToken, refreshToken }
    });
  };
  
 public forgotPassword = async (req: Request, res: Response): Promise<void> => {
    const { email } = req.body;
    const user = await UsersUtil.getUserByEmail(email);
    if (!user) {
      res.status(404).json({ statusCode: 404, status: 'error', message: 'Correo electrónico no registrado' });
      return;
    }

    const resetToken = jwt.sign({ email: user.email }, SERVER_CONST.JWTSECRET, { expiresIn: '1h' });
    const resetLink = `http://127.0.0.1:3000/reset-password?token=${resetToken}`;

    const html = `
      <h2>Hola ${user.fullname ?? user.username},</h2>
      <p>Hemos recibido una solicitud para restablecer tu contraseña.</p>
      <p>Haz clic en el siguiente enlace para continuar (válido por 1 hora):</p>
      <a href="${resetLink}" style="background-color: #007bff; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px;">Restablecer Contraseña</a>
      <p>Si no solicitaste este cambio, puedes ignorar este correo de forma segura.</p>
    `;

    const sent = await sendMail(email, 'Recuperación de Contraseña - Sistema PMS', html);
    if (sent) {
      res.status(200).json({ statusCode: 200, status: 'success', message: 'Enlace de recuperación enviado al correo electrónico' });
    } else {
      res.status(500).json({ statusCode: 500, status: 'error', message: 'Fallo al enviar el correo de recuperación' });
    }
  };

  // ---------- Restablecer con el token del correo (público) ----------
  public resetPassword = async (req: Request, res: Response): Promise<void> => {
    const { token, newPassword } = req.body;
    try {
      const decoded = jwt.verify(token, SERVER_CONST.JWTSECRET) as { email: string };
      const user = await UsersUtil.getUserByEmail(decoded.email);
      if (!user) {
        res.status(404).json({ statusCode: 404, status: 'error', message: 'Usuario no encontrado' });
        return;
      }

      const result = await new UsersService().update(user.user_id, { password: await encryptString(newPassword) });
      if (result.statusCode === 200) await CacheUtil.remove('User', user.user_id);
      res.status(result.statusCode).json(
        result.statusCode === 200
          ? { statusCode: 200, status: 'success', message: 'Contraseña restablecida' }
          : result
      );
    } catch {
      res.status(400).json({ statusCode: 400, status: 'error', message: 'Token inválido o expirado' });
    }
  };

}
