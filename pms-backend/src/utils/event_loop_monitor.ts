// src/utils/event_loop_monitor.ts
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';

type IntervalHistogram = ReturnType<typeof monitorEventLoopDelay>;
type EventLoopUtilization = ReturnType<typeof performance.eventLoopUtilization>;

export interface EventLoopSnapshot {
  utilization: number;
  activeMs: number;
  idleMs: number;
  delayP50Ms: number;
  delayP99Ms: number;
  delayMaxMs: number;
}

const NS_PER_MS = 1e6;

export class EventLoopMonitor {
  private histogram: IntervalHistogram | null = null;
  private baseline: EventLoopUtilization | null = null;

  constructor(private readonly resolutionMs: number = 10) {}

  public start(): this {
    this.histogram = monitorEventLoopDelay({ resolution: this.resolutionMs });
    this.histogram.enable();
    this.baseline = performance.eventLoopUtilization();
    return this;
  }

  public snapshot(): EventLoopSnapshot {
    if (!this.histogram || !this.baseline) throw new Error('El monitor no está iniciado');
    const elu = performance.eventLoopUtilization(this.baseline);
    const delay = (value: number) => (Number.isNaN(value) ? 0 : value / NS_PER_MS);
    return {
      utilization: Number.isNaN(elu.utilization) ? 0 : elu.utilization,
      activeMs: elu.active,
      idleMs: elu.idle,
      delayP50Ms: delay(this.histogram.percentile(50)),
      delayP99Ms: delay(this.histogram.percentile(99)),
      delayMaxMs: delay(this.histogram.max)
    };
  }

  public stop(): EventLoopSnapshot {
    const result = this.snapshot();
    (this.histogram as IntervalHistogram).disable();
    this.histogram = null;
    this.baseline = null;
    return result;
  }
}

export const busyWait = (milliseconds: number): void => {
  const end = performance.now() + milliseconds;
  while (performance.now() < end) {
    continue;
  }
};

export const measureBlockingUtilization = async (blockMs: number): Promise<EventLoopSnapshot> => {
  await new Promise<void>((resolve) => setImmediate(resolve));
  const monitor = new EventLoopMonitor().start();
  await new Promise<void>((resolve) => setTimeout(resolve, 30));
  busyWait(blockMs);
  await new Promise<void>((resolve) => setTimeout(resolve, 50));
  return monitor.stop();
};
