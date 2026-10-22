// src/utils/common.ts
import bcrypt from 'bcrypt';

export const Rights = {
  ROLES: {
    ALL: 'add_role,edit_role,get_all_roles,get_details_role,delete_role',
    ADD: 'add_role',
    EDIT: 'edit_role',
    GET_ALL: 'get_all_roles',
    GET_DETAILS: 'get_details_role',
    DELETE: 'delete_role'
  },
  USERS: {
    ALL: 'add_user,edit_user,get_all_users,get_details_user,delete_user',
    ADD: 'add_user',
    EDIT: 'edit_user',
    GET_ALL: 'get_all_users',
    GET_DETAILS: 'get_details_user',
    DELETE: 'delete_user'
  },
  PROJECTS: {
    ALL: 'add_project,edit_project,get_all_projects,get_details_project,delete_project',
    ADD: 'add_project',
    EDIT: 'edit_project',
    GET_ALL: 'get_all_projects',
    GET_DETAILS: 'get_details_project',
    DELETE: 'delete_project'
  },
  TASKS: {
    ALL: 'add_task,edit_task,get_all_tasks,get_details_task,delete_task',
    ADD: 'add_task',
    EDIT: 'edit_task',
    GET_ALL: 'get_all_tasks',
    GET_DETAILS: 'get_details_task',
    DELETE: 'delete_task'
  },
  COMMENTS: {
    ALL: 'add_comment,edit_comment,get_all_comments,get_details_comment,delete_comment',
    ADD: 'add_comment',
    EDIT: 'edit_comment',
    GET_ALL: 'get_all_comments',
    GET_DETAILS: 'get_details_comment',
    DELETE: 'delete_comment'
  }
};

// Copia solo las claves permitidas que llegaron en el cuerpo de la petición
export const pick = (source: Record<string, any>, keys: string[]): Record<string, any> =>
  Object.fromEntries(keys.filter((key) => source[key] !== undefined).map((key) => [key, source[key]]));

// Página y tamaño desde la URL: por defecto 1 y 20, con límite máximo de 100
export const parsePagination = (query: Record<string, any>): { page: number; limit: number } => {
  const page = Math.max(1, parseInt(String(query.page ?? '1'), 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(String(query.limit ?? '20'), 10) || 20));
  return { page, limit };
};

 export const encryptString = async (plainText: string): Promise<string> => {
     const saltRounds = 10;
     return await bcrypt.hash(plainText, saltRounds);
   };

   export const bcryptCompare = async (plainText: string, hash: string): Promise<boolean> => {
     return await bcrypt.compare(plainText, hash);
   };

export const SERVER_CONST = {
  get JWTSECRET(): string {
    const secret = process.env.JWT_SECRET;
    if (!secret) throw new Error('JWT_SECRET no está definido en el entorno');
    return secret;
  },
  ACCESS_TOKEN_EXPIRY_TIME_SECONDS: 8 * 60 * 60,       // 8 horas
  REFRESH_TOKEN_EXPIRY_TIME_SECONDS: 7 * 24 * 60 * 60   // 1 semana
};   