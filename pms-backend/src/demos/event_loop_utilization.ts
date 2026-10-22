// src/demos/event_loop_utilization.ts
import { measureBlockingUtilization } from '../utils/event_loop_monitor';

if (require.main === module) {
  measureBlockingUtilization(200).then((snapshot) => {
    console.log(`Utilización del Event Loop: ${(snapshot.utilization * 100).toFixed(2)}%`);
    console.log(`Tiempo activo (Active): ${snapshot.activeMs.toFixed(2)} ms`);
    console.log(`Tiempo inactivo (Idle): ${snapshot.idleMs.toFixed(2)} ms`);
    console.log(`Retraso máximo del loop: ${snapshot.delayMaxMs.toFixed(2)} ms`);
  });
}
