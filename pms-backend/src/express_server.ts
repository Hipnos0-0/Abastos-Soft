// src/express_server.ts
import { IServerConfig } from './utils/config';
import config from '../server_config.json';
import { createApp } from './app';
import { DatabaseUtil } from './utils/db';
import { closeAnalyticsPool } from './utils/analytics_pool';

export class ExpressServer {
  public static server: any = null;
  public server_config: IServerConfig = config;

  constructor() {
    if (!process.env.JWT_SECRET) {
      console.error('[ERROR] Define JWT_SECRET en el archivo .env antes de iniciar el API');
      process.exit(1);
    }
    const port = this.server_config.port ?? 3000;
    const app = createApp();
    console.log('Server Routes started for server');

    new DatabaseUtil();

    ExpressServer.server = app.listen(port, () => {
      console.log(`Server is running on port ${port} with pid = ${process.pid}`);
    });
  }

  public closeServer(): void {
    if (ExpressServer.server) {
      ExpressServer.server.close(() => {
        console.log('Server closed gracefully');
        closeAnalyticsPool().finally(() => process.exit(0));
      });
    }
  }
}
