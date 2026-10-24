// tests/unit/notification_util.test.ts
import { expect } from 'chai';
import { escapeHtml, NotificationUtil } from '../../src/utils/notification_util';

describe('Pruebas unitarias: utilidad de notificaciones', () => {
  describe('escapeHtml', () => {
    it('debe escapar los cinco caracteres peligrosos', () => {
      expect(escapeHtml(`<a href="x" onclick='y'>&</a>`))
        .to.equal('&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
    });

    it('debe dejar intacto el texto sin caracteres especiales', () => {
      expect(escapeHtml('Tarea normal 123')).to.equal('Tarea normal 123');
    });
  });

  describe('enqueueEmails', () => {
    it('no debe hacer nada cuando no hay destinatarios', async () => {
      await NotificationUtil.enqueueEmails([], 'Asunto', '<p>cuerpo</p>');
    });
  });
});
