# flash-sale-sim

A minimal [simloop](https://simloop.vercel.app/docs) simulation of an e-commerce checkout
during a flash sale (think Black Friday). It answers one question:

> **How many concurrent slots does the payment gateway need to keep wait time and
> cart abandonment under control during the traffic spike?**

It runs the same scenario for a range of gateway capacities (`N`) and writes the
resulting metrics to a CSV for plotting.

## Install & run

```bash
npm install
npm run simulate
```

`npm run simulate` compiles the TypeScript sources (`npm run build`) and runs the
sweep, printing a progress line per capacity and writing
[output/capacity-sweep.csv](output/capacity-sweep.csv).

All parameters live in one place, [src/config.ts](src/config.ts) — edit
`defaultConfig` or `defaultCapacitySweep` and re-run to try a different scenario.

## The model

- **Customers arrive** (`customer:arrive`) following a Poisson-like process: the time
  between arrivals is drawn from an exponential distribution. The rate is
  piecewise-constant — a low `baseArrivalRate` outside the flash-sale window, and a
  much higher `peakArrivalRate` between `peakWindowStart` and
  `peakWindowStart + peakWindowDuration`. Each arrival immediately schedules the next
  one, sampling whichever rate applies at that instant (see [Assumptions](#assumptions)).
- **The payment gateway** is a simloop `Resource` with `paymentGatewayCapacity` (`N`)
  concurrent slots — the parameter this experiment sweeps. Processing time is drawn
  from a lognormal distribution (`serviceTimeParams`), which stays strictly positive
  and has the right-skewed tail typical of real service/response times.
- **The waiting room** in front of the gateway is a simloop `Queue` with bounded
  `queueCapacity` and `overflowPolicy: 'drop'`. A customer who arrives while the
  gateway is full tries to join this queue; if the queue is also full, the attempt
  is dropped — modeling a shopper whose cart is abandoned because checkout errored
  out or timed out under load, not because they voluntarily walked away.
- **Warm-up**: the first `warmupPeriod` time units run to let the system reach a
  representative state before simloop resets all statistics and starts counting.
- **Seed**: the whole run is seeded (`seed`) via simloop's deterministic PRNG, so a
  given config always reproduces the same numbers.

Wherever simloop already tracks a statistic automatically (gateway `utilization`,
queue `dropped` count, wait times) the code reads it from `SimulationResult.stats`
instead of recomputing it. The one metric simloop doesn't provide out of the box is
a wait-time **percentile**, so raw post-warm-up samples are kept in the simulation
store and reduced to P95 after the run.

## Interpreting `output/capacity-sweep.csv`

One row per tested value of `paymentGatewayCapacity`:

| column                 | meaning                                                                 |
|------------------------|--------------------------------------------------------------------------|
| `paymentGatewayCapacity` | N — concurrent payment-gateway slots for that run                      |
| `arrived`              | customers that arrived after warm-up                                     |
| `completed`            | payments that finished successfully after warm-up                        |
| `abandoned`            | customers dropped because the waiting room was full                      |
| `meanWaitTime`         | average time spent waiting for a free gateway slot                       |
| `p95WaitTime`          | 95th-percentile wait time (worst-case experience for most customers)     |
| `abandonmentRate`      | `abandoned / arrived`                                                     |
| `throughput`           | completed payments per time unit                                         |
| `utilization`          | average fraction of gateway slots in use                                 |

## Assumptions

- Time units are abstract ("seconds" is a reasonable mental model given the default
  parameters); rescale `config.ts` freely.
- The arrival process is a piecewise-constant-rate approximation of a non-homogeneous
  Poisson process: each new arrival samples the exponential distribution using the
  rate in effect *at the moment it's generated*, rather than a formal
  thinning/rejection scheme. This is accurate as long as interarrival times are
  small relative to how fast the rate changes, which holds for the default config.
- `utilization` is simloop's built-in stat: the mean of `inUse / capacity` sampled at
  each grant/release event, not a continuous time integral — a good approximation
  given how frequently those events fire here, but not an exact area-under-the-curve.
- Customers still queued or mid-payment when the simulation clock ends are not
  counted anywhere (neither completed nor abandoned) — a normal finite-horizon
  boundary effect, most visible in `arrived` vs. `completed` counts being a few
  customers apart even when abandonment is 0.
- The waiting room only models customers who cannot yet get a gateway slot; it does
  not add its own service or think time.
- A single seed is used per capacity value in the sweep (not averaged over multiple
  seeds).
