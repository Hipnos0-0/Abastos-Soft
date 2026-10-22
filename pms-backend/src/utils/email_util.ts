// src/utils/email_util.ts
   import nodemailer, { Transporter } from 'nodemailer';

   let transporter: Transporter | null = null;
   const getTransporter = async (): Promise<Transporter> => {  if (transporter) return transporter;

  if (process.env.SMTP_HOST) {
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true',
      requireTLS: true,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
    });
  } else {
    const testAccount = await nodemailer.createTestAccount();
    transporter = nodemailer.createTransport({
      host: 'smtp.ethereal.email',
      port: 587,
      secure: false,
      auth: { user: testAccount.user, pass: testAccount.pass }
    });
    console.log('[Correo de prueba] Usando Ethereal: los correos se ven con el enlace "Vista previa" que aparece abajo.');
  }
  return transporter;
};

export const sendMail = async (to: string, subject: string, html: string): Promise<boolean> => {
  try {
    const t = await getTransporter();
    const info = await t.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER || '"Sistema PMS" <no-reply@pms.local>',
      to,
      subject,
      html
    });
    const preview = nodemailer.getTestMessageUrl(info);
    if (preview) console.log('Vista previa del correo:', preview);
    return true;
  } catch (error) {
    console.log('Error al enviar correo:', error);
    return false;
  }
};