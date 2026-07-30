import { defaultCapacitySweep, defaultConfig } from "./config.js";
import { runCheckoutSimulation, type CheckoutRunResult } from "./model.js";
import { writeCapacitySweepCsv } from "./report.js";

const OUTPUT_PATH = "output/capacity-sweep.csv";

function main(): void {
  const { from, to, step } = defaultCapacitySweep;
  const rows: CheckoutRunResult[] = [];

  for (let capacity = from; capacity <= to; capacity += step) {
    const result = runCheckoutSimulation({ ...defaultConfig, paymentGatewayCapacity: capacity });
    rows.push(result);
    console.log(
      `N=${capacity} | meanWait=${result.meanWaitTime.toFixed(2)} | p95Wait=${result.p95WaitTime.toFixed(2)} | ` +
        `abandonment=${(result.abandonmentRate * 100).toFixed(1)}% | throughput=${result.throughput.toFixed(2)} | ` +
        `utilization=${(result.utilization * 100).toFixed(1)}%`,
    );
  }

  writeCapacitySweepCsv(rows, OUTPUT_PATH);
  console.log(`\nWrote ${rows.length} rows to ${OUTPUT_PATH}`);
}

main();
