import { Queue, Resource, SimulationEngine, type SimContext } from "simloop";
import type { ExperimentConfig } from "./config.js";

/**
 * Two event types are enough to model the checkout: a customer shows up,
 * and a payment finishes. Abandonment is not an event of its own — it is
 * the synchronous outcome of trying (and failing) to join the waiting room.
 */
interface FlashSaleEventMap extends Record<string, unknown> {
  "customer:arrive": null;
  "payment:done": null;
}

/**
 * Raw wait-time samples collected after warm-up, used to compute P95.
 * simloop's built-in StatsCollector only tracks mean/variance/min/max,
 * not percentiles, so the individual samples have to be kept separately.
 */
interface FlashSaleStore extends Record<string, unknown> {
  waitTimeSamples: number[];
}

export interface CheckoutRunResult {
  paymentGatewayCapacity: number;
  arrived: number;
  completed: number;
  abandoned: number;
  meanWaitTime: number;
  p95WaitTime: number;
  abandonmentRate: number;
  throughput: number;
  utilization: number;
}

const QUEUE_NAME = "checkout-queue";
const RESOURCE_NAME = "payment-gateway";

/** Piecewise-constant arrival rate: base rate, except during the flash-sale window. */
function arrivalRateAt(clock: number, config: ExperimentConfig): number {
  const peakEnd = config.peakWindowStart + config.peakWindowDuration;
  const inPeak = clock >= config.peakWindowStart && clock < peakEnd;
  return inPeak ? config.peakArrivalRate : config.baseArrivalRate;
}

/** Nearest-rank percentile (p in [0, 100]) over a raw sample array. */
function percentile(samples: readonly number[], p: number): number {
  if (samples.length === 0) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank))] ?? 0;
}

function scheduleNextArrival(
  ctx: SimContext<FlashSaleEventMap, FlashSaleStore>,
  config: ExperimentConfig,
): void {
  const rate = arrivalRateAt(ctx.clock, config);
  const interarrivalTime = ctx.dist.exponential(rate)();
  const nextArrival = ctx.clock + interarrivalTime;
  if (nextArrival <= config.simulationDuration) {
    ctx.schedule("customer:arrive", nextArrival, null);
  }
}

/**
 * Runs one checkout simulation and reduces it to the metrics needed for the
 * capacity-sweep report. A fresh Resource/Queue/SimulationEngine trio is
 * created per call so consecutive runs (different N) never share state.
 */
export function runCheckoutSimulation(config: ExperimentConfig): CheckoutRunResult {
  const waitingRoom = new Queue<{ arrivedAt: number }>(QUEUE_NAME, {
    maxCapacity: config.queueCapacity,
    overflowPolicy: "drop",
  });

  const gateway = new Resource<FlashSaleEventMap, FlashSaleStore>(RESOURCE_NAME, {
    capacity: config.paymentGatewayCapacity,
  });

  const sim = new SimulationEngine<FlashSaleEventMap, FlashSaleStore>({
    seed: config.seed,
    maxTime: config.simulationDuration,
    warmUpTime: config.warmupPeriod,
    logLevel: "silent",
    store: { waitTimeSamples: [] },
  });

  sim.on("customer:arrive", (_event, ctx) => {
    ctx.stats.increment("checkout.arrived");
    scheduleNextArrival(ctx, config);

    const arrivedAt = ctx.clock;
    let wasQueued = false;

    if (!gateway.isAvailable) {
      const admitted = waitingRoom.enqueue(ctx, { arrivedAt });
      if (!admitted) {
        // Waiting room is full: equivalent to a cart abandoned on error/timeout.
        // Counted automatically via `queue.checkout-queue.dropped`.
        return;
      }
      wasQueued = true;
    }

    gateway.request(ctx, (ctx2) => {
      if (wasQueued) {
        waitingRoom.dequeue(ctx2);
      }
      const waitTime = ctx2.clock - arrivedAt;
      ctx2.stats.record("checkout.waitTime", waitTime);
      if (ctx2.warmUpCompleted) {
        ctx2.store.waitTimeSamples.push(waitTime);
      }
      const serviceTime = ctx2.dist.lognormal(
        config.serviceTimeParams.mu,
        config.serviceTimeParams.sigma,
      )();
      ctx2.schedule("payment:done", ctx2.clock + serviceTime, null);
    });
  });

  sim.on("payment:done", (_event, ctx) => {
    ctx.stats.increment("checkout.completed");
    gateway.release(ctx);
  });

  sim.init((ctx) => {
    scheduleNextArrival(ctx, config);
  });

  const result = sim.run();
  const stats = result.stats;

  const arrived = stats["checkout.arrived"]?.count ?? 0;
  const completed = stats["checkout.completed"]?.count ?? 0;
  const abandoned = stats[`queue.${QUEUE_NAME}.dropped`]?.count ?? 0;
  const meanWaitTime = stats["checkout.waitTime"]?.mean ?? 0;
  const utilization = stats[`resource.${RESOURCE_NAME}.utilization`]?.mean ?? 0;

  const measuredDuration = config.simulationDuration - config.warmupPeriod;

  return {
    paymentGatewayCapacity: config.paymentGatewayCapacity,
    arrived,
    completed,
    abandoned,
    meanWaitTime,
    p95WaitTime: percentile(result.store.waitTimeSamples, 95),
    abandonmentRate: arrived > 0 ? abandoned / arrived : 0,
    throughput: measuredDuration > 0 ? completed / measuredDuration : 0,
    utilization,
  };
}
