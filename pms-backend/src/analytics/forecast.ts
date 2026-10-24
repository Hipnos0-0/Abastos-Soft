// src/analytics/forecast.ts
import { DomainEvent, EVENT_TYPES } from '../events/stream_processor';
import { Status } from '../domain/task_types';

export const DAY_MS = 86_400_000;
export const MAX_SIMULATIONS = 1_000_000;
export const MAX_TOTAL_DRAWS = 500_000_000;
export const MIN_SAMPLES = 3;

export interface ForecastInput {
  samples: number[];
  remaining: number;
  simulations: number;
  parallelism: number;
  seed: number;
}

export interface ForecastResult {
  simulations: number;
  remaining: number;
  parallelism: number;
  sampleCount: number;
  meanDays: number;
  minDays: number;
  p50Days: number;
  p85Days: number;
  p95Days: number;
  maxDays: number;
}

export const mulberry32 = (seed: number): (() => number) => {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export const percentile = (sorted: Float64Array, fraction: number): number => {
  if (sorted.length === 0) return 0;
  const rank = Math.ceil(fraction * sorted.length);
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank - 1))];
};

const round = (value: number): number => Math.round(value * 1000) / 1000;

export const validateForecastInput = (input: ForecastInput): void => {
  if (!input || !Array.isArray(input.samples) || input.samples.length === 0 || input.samples.some((value) => !Number.isFinite(value) || value < 0)) {
    throw new RangeError('samples debe ser una lista no vacía de duraciones finitas y no negativas');
  }
  if (!Number.isInteger(input.remaining) || input.remaining < 0) throw new RangeError('remaining debe ser un entero mayor o igual a 0');
  if (!Number.isInteger(input.simulations) || input.simulations < 1 || input.simulations > MAX_SIMULATIONS) {
    throw new RangeError(`simulations debe ser un entero entre 1 y ${MAX_SIMULATIONS}`);
  }
  if (!Number.isFinite(input.parallelism) || input.parallelism < 1) throw new RangeError('parallelism debe ser un número mayor o igual a 1');
  if (!Number.isInteger(input.seed) || input.seed < 0) throw new RangeError('seed debe ser un entero mayor o igual a 0');
  if (input.simulations * input.remaining > MAX_TOTAL_DRAWS) throw new RangeError('La simulación pedida es demasiado grande');
};

export const runForecast = (input: ForecastInput): ForecastResult => {
  validateForecastInput(input);

  const { samples, remaining, simulations, parallelism } = input;
  const random = mulberry32(input.seed);
  const durations = new Float64Array(simulations);
  const count = samples.length;
  let sum = 0;

  for (let simulation = 0; simulation < simulations; simulation++) {
    let total = 0;
    for (let task = 0; task < remaining; task++) total += samples[Math.floor(random() * count)];
    const days = total / parallelism;
    durations[simulation] = days;
    sum += days;
  }
  durations.sort();

  return {
    simulations,
    remaining,
    parallelism,
    sampleCount: count,
    meanDays: round(sum / simulations),
    minDays: round(durations[0]),
    p50Days: round(percentile(durations, 0.5)),
    p85Days: round(percentile(durations, 0.85)),
    p95Days: round(percentile(durations, 0.95)),
    maxDays: round(durations[simulations - 1])
  };
};

export const cycleTimesDays = (events: Iterable<DomainEvent>): number[] => {
  const tasks = new Map<string, { start: number | null; created: number | null; completed: number | null }>();

  for (const event of events) {
    const entry = tasks.get(event.aggregateId) ?? { start: null, created: null, completed: null };
    const time = event.timestamp.getTime();
    if (event.eventType === EVENT_TYPES.taskCreated && entry.created === null) entry.created = time;
    if (event.eventType === EVENT_TYPES.taskStatusChanged && event.payload?.newStatus === Status.InProgress && entry.start === null) entry.start = time;
    if (event.eventType === EVENT_TYPES.taskCompleted) entry.completed = time;
    if (event.eventType === EVENT_TYPES.taskDeleted && entry.completed === null) entry.created = null;
    tasks.set(event.aggregateId, entry);
  }

  const durations: number[] = [];
  for (const entry of tasks.values()) {
    const start = entry.start ?? entry.created;
    if (entry.completed === null || start === null) continue;
    durations.push(Math.max(0, entry.completed - start) / DAY_MS);
  }
  return durations;
};
