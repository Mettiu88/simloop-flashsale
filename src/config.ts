/**
 * All tunable parameters for a single checkout simulation run live here,
 * in one place, so an experiment only ever has to override the fields it cares about.
 */
export interface ServiceTimeParams {
  /** Mean of the underlying normal distribution (log-scale). */
  mu: number;
  /** Standard deviation of the underlying normal distribution (log-scale). */
  sigma: number;
}

export interface ExperimentConfig {
  /** Concurrent slots on the payment gateway (the resource capacity, N). */
  paymentGatewayCapacity: number;
  /** Max number of customers allowed to wait for a free gateway slot. */
  queueCapacity: number;
  /** Customer arrival rate outside the flash-sale window (customers per time unit). */
  baseArrivalRate: number;
  /** Customer arrival rate during the flash-sale window (customers per time unit). */
  peakArrivalRate: number;
  /** Simulation time at which the flash-sale window opens. */
  peakWindowStart: number;
  /** How long the flash-sale window stays open. */
  peakWindowDuration: number;
  /** Parameters of the lognormal payment-processing time distribution. */
  serviceTimeParams: ServiceTimeParams;
  /** Total simulated duration (time units). */
  simulationDuration: number;
  /** Warm-up period: statistics collected before this instant are discarded. */
  warmupPeriod: number;
  /** Seed for the deterministic PRNG. */
  seed: number;
}

/**
 * Illustrative defaults for a Black-Friday-style flash sale: a quiet baseline,
 * a 10x arrival spike for two minutes, and a payment step time in seconds
 * (lognormal keeps it strictly positive with a realistic right tail).
 */
export const defaultConfig: ExperimentConfig = {
  paymentGatewayCapacity: 20,
  queueCapacity: 30,
  baseArrivalRate: 2,
  peakArrivalRate: 20,
  peakWindowStart: 300,
  peakWindowDuration: 120,
  serviceTimeParams: { mu: 0, sigma: 0.4 },
  simulationDuration: 1000,
  warmupPeriod: 100,
  seed: 42,
};

export interface CapacitySweepConfig {
  /** First value of paymentGatewayCapacity to test. */
  from: number;
  /** Last value of paymentGatewayCapacity to test (inclusive). */
  to: number;
  /** Increment between consecutive values of paymentGatewayCapacity. */
  step: number;
}

export const defaultCapacitySweep: CapacitySweepConfig = {
  from: 5,
  to: 50,
  step: 5,
};
