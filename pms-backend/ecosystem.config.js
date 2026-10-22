module.exports = {
  apps: [
    {
      name: 'pms-api',
      script: 'dist/src/main.js',
      cwd: __dirname,
      exec_mode: 'fork',
      instances: 1,
      max_memory_restart: '500M',
      env_production: {
        NODE_ENV: 'production'
      }
    },
    {
      name: 'pms-worker',
      script: 'dist/src/workers/email_worker.js',
      cwd: __dirname,
      exec_mode: 'fork',
      instances: 1,
      max_memory_restart: '300M',
      env_production: {
        NODE_ENV: 'production'
      }
    },
    {
      name: 'pms-events',
      script: 'dist/src/workers/events_worker.js',
      cwd: __dirname,
      exec_mode: 'fork',
      instances: 1,
      stop_exit_codes: [0],
      max_memory_restart: '300M',
      env_production: {
        NODE_ENV: 'production'
      }
    },
    {
      name: 'pms-activity',
      script: 'dist/src/workers/activity_worker.js',
      cwd: __dirname,
      exec_mode: 'fork',
      instances: 1,
      max_memory_restart: '300M',
      env_production: {
        NODE_ENV: 'production'
      }
    }
  ]
};
