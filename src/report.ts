import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { CheckoutRunResult } from "./model.js";

const CSV_COLUMNS = [
  "paymentGatewayCapacity",
  "arrived",
  "completed",
  "abandoned",
  "meanWaitTime",
  "p95WaitTime",
  "abandonmentRate",
  "throughput",
  "utilization",
] as const;

/** Writes the capacity-sweep results as a CSV file, creating the output folder if needed. */
export function writeCapacitySweepCsv(rows: readonly CheckoutRunResult[], filePath: string): void {
  mkdirSync(dirname(filePath), { recursive: true });

  const lines = [
    CSV_COLUMNS.join(","),
    ...rows.map((row) => CSV_COLUMNS.map((column) => row[column]).join(",")),
  ];

  writeFileSync(filePath, lines.join("\n") + "\n", "utf8");
}
