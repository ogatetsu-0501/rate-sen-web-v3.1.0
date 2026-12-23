import assert from "node:assert/strict";
import { parentPort, Worker } from "node:worker_threads";
import { performance } from "node:perf_hooks";

const permutations = [[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
const orders = permutations.flatMap(a => permutations.flatMap(b => [0,1,2].map(end => [...a,...b,end])));
assert.equal(orders.length, 108);
function syntheticWinRate(ownIndex, opponentIndex) {
  if (ownIndex === 0 && opponentIndex === 0) return 0;
  if (ownIndex === 0 && opponentIndex === 1) return 100;
  return (ownIndex + 1) / (ownIndex + opponentIndex + 2) * 100;
}
const rows = orders.flatMap((own, i) => orders.map((opponent, j) => ({
  "own-order": own,
  "opponent-order": opponent,
  "own-win-rate": syntheticWinRate(i, j),
}))).sort((a,b) => b["own-win-rate"] - a["own-win-rate"]);
assert.equal(rows[0]["own-win-rate"], 100);
assert.equal(rows.at(-1)["own-win-rate"], 0);
function encode(order) {
  return order.reduce((key, digit) => key * 3 + digit, 0);
}
function decode(key, length) {
  const order = Array(length);
  for (let i = length - 1; i >= 0; --i) {
    order[i] = key % 3;
    key = Math.floor(key / 3);
  }
  return order;
}
function pack() {
  const keys = new Uint16Array(rows.length * 2);
  const rates = new Float64Array(rows.length);
  for (let i = 0; i < rows.length; ++i) {
    const row = rows[i];
    keys[2*i] = encode(row["own-order"]);
    keys[2*i+1] = encode(row["opponent-order"]);
    rates[i] = row["own-win-rate"];
  }
  return { keys, rates };
}
function readPage({ keys, rates }, start, limit) {
  return Array.from({ length: Math.max(0, Math.min(rates.length - start, limit)) }, (_, j) => {
    const i = start+j;
    return {
      "own-order": decode(keys[2*i], 7),
      "opponent-order": decode(keys[2*i+1], 7),
      "own-win-rate": rates[i],
    };
  });
}
if (parentPort) {
  parentPort.on("message", mode => {
    if (mode === "object") {
      parentPort.postMessage(rows);
    } else {
      const packed = pack();
      parentPort.postMessage(packed, [packed.keys.buffer, packed.rates.buffer]);
      assert.equal(packed.keys.byteLength + packed.rates.byteLength, 0);
    }
  });
} else {
  const worker = new Worker(new URL(import.meta.url));
  const timings = { object: [], transferable: [] };
  const median = values => [...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];
  try {
    for (let i = 0; i < 31; ++i) {
      for (const mode of i % 2 ? ["object","transferable"] : ["transferable","object"]) {
        const start = performance.now();
        const data = await new Promise((resolve, reject) => {
          const done = data => {
            worker.off("error", onError);
            resolve(data);
          };
          const onError = error => {
            worker.off("message", done);
            reject(error);
          };
          worker.once("message", done);
          worker.once("error", onError);
          worker.postMessage(mode);
        });
        const lastPage = 11660;
        const page = mode === "object" ? data.slice(lastPage,lastPage+20) : readPage(data,lastPage,20);
        const time = performance.now()-start;
        assert.deepEqual(page, rows.slice(lastPage,lastPage+20));
        if (mode === "transferable" && i === 0) {
          assert.deepEqual(readPage(data,0,rows.length),rows);
          console.log("verified every row, sorted positions and exact rates, including 0 and 100");
          console.log(JSON.stringify({ rows: rows.length, rowJSONBytes: Buffer.byteLength(JSON.stringify(rows)), bufferBytes: data.keys.byteLength + data.rates.byteLength }));
        }
        if (i > 5) timings[mode].push(time);
      }
    }
    console.log(JSON.stringify(Object.fromEntries(Object.entries(timings).map(([mode, t])=>[mode,{ medianMs: Number(median(t).toFixed(2)), samples:t.length }]))));
  } finally {
    await worker.terminate();
  }
}
