import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as tick } from "node:timers/promises";
import { createSerialSender } from "./serialSender.ts";

test("sends one at a time and merges what arrives meanwhile", async () => {
  const sent: string[] = [];
  const release: (() => void)[] = [];
  const send = createSerialSender<string>(
    (value) => {
      sent.push(value);
      return new Promise<void>((resolve) => release.push(resolve));
    },
    (a, b) => a + b,
    (error) => assert.fail(String(error)),
  );

  send("a");
  send("b");
  send("c");
  assert.deepEqual(sent, ["a"]);
  release.shift()?.();
  await tick();
  assert.deepEqual(sent, ["a", "bc"]);
  release.shift()?.();
  await tick();
  send("d");
  assert.deepEqual(sent, ["a", "bc", "d"]);
});

test("reports a failed send and carries on", async () => {
  const errors: unknown[] = [];
  const sent: number[] = [];
  const send = createSerialSender<number>(
    async (value) => {
      if (value === 1) throw new Error("closed");
      sent.push(value);
    },
    (_, next) => next,
    (error) => errors.push(error),
  );

  send(1);
  send(2);
  send(3);
  await tick();
  assert.equal(errors.length, 1);
  assert.deepEqual(sent, [3]);
});
