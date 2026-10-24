// src/utils/ddl_util.ts
import { DatabaseUtil } from './db';
import { encryptString } from './common';
import { RolesService } from '../components/roles/roles_service';
import { RolesUtil } from '../components/roles/roles_controller';
import { UsersService } from '../components/users/users_service';

export class DDLUtil {
  public static async addDefaultRole(): Promise<any> {
    const service = new RolesService();
    const rights = RolesUtil.getAllPermissionsFromRights().join(',');
    return service.create({
      name: 'SuperAdmin',
      description: 'Rol con acceso total al sistema',
      rights
    });
  }

  public static async addDefaultUser(role_id: string): Promise<any> {
    const service = new UsersService();
    return service.create({
      fullname: 'Super Administrador',
      username: 'superadmin',
      email: 'superadmin@pms.com',
      password: await encryptString('Admin123!'), // Cambiar después de la primera sesión
      role_ids: [role_id]
    });
  }

  // Crea el rol y el usuario maestro. Se ejecuta con: npx ts-node src/main.ts --init
  public static async init(): Promise<void> {
    await new DatabaseUtil().waitForConnection();
    console.log('Conectado a la base de datos PostgreSQL exitosamente');

    const roleResult: any = await DDLUtil.addDefaultRole();
    console.log('Resultado de Agregar Rol por Defecto:');
    console.log(JSON.stringify(roleResult, null, 2));
    if (roleResult.statusCode !== 201) return;

    const userResult: any = await DDLUtil.addDefaultUser(roleResult.data.role_id);
    if (userResult.data) delete userResult.data.password; // Nunca mostrar la contraseña
    console.log('Resultado de Agregar Usuario por Defecto:');
    console.log(JSON.stringify(userResult, null, 2));
  }
}
