import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { appendParts } from "../cloudflare-data/masters/part-additions.mjs";

if (typeof process.threadCpuUsage !== "function") {
  throw new Error("Run this synthetic benchmark with Node 24.");
}
const previous = { categories: [{ "type-id": "Bl" }], parts: Array.from({ length: 3000 }, (_, i) => {
  const id = String(i + 1).padStart(4, "0");
  return { "part-id": "Bl-" + id, "part-name-id": id, "type-id": "Bl", name: "既存" + i, enabled: true };
}) };
const before = structuredClone(previous);
const inputs = [1, 10, 100].map(length => Array.from({ length }, (_, i) => ({ "type-id": "Bl", name: "追加" + i })));
const results = inputs.map(() => ({ cpu: [], elapsed: [] }));
const batch = 32;
for (let round = 0; round < 24; round++) {
  for (let k = 0; k < 3; k++) {
    const j = (round + k) % 3;
    const additions = inputs[j];
    let result;
    const start = performance.now();
    const cpuStart = process.threadCpuUsage();
    for (let n = 0; n < batch; n++) result = appendParts(previous, additions);
    const cpu = process.threadCpuUsage(cpuStart);
    const elapsed = performance.now() - start;
    assert.equal(result.parts.at(-1)["part-id"], "Bl-" + (3000 + additions.length));
    assert.equal(result.newIds.size, additions.length);
    assert.equal(previous.parts.length, 3000);
    if (round < 3) continue;
    results[j].cpu.push((cpu.user + cpu.system) / (1000 * batch));
    results[j].elapsed.push(elapsed / batch);
  }
}
assert.deepEqual(previous, before);
function summary(values) {
  const sorted = values.toSorted((a,b) => a-b);
  return { median: sorted[10], p90: sorted[18] };
}
console.log(JSON.stringify({ node: process.version, units: "ms per call, distribution of 21 batch means, not request latency",
  batch, warmupBatches: 3, results: results.map(({cpu, elapsed}, i) => ({
    additions: inputs[i].length, threadCpu: summary(cpu), elapsed: summary(elapsed),
  })) }, null, 2));
