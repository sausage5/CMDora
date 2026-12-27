import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");

test("every file names the same version", () => {
  const { version } = JSON.parse(read("package.json"));
  const lock = JSON.parse(read("package-lock.json"));
  assert.deepEqual([lock.version, lock.packages[""].version], [version, version]);
  assert.equal(JSON.parse(read("src-tauri/tauri.conf.json")).version, version);
  assert.equal(/^version = "(.+)"/m.exec(read("src-tauri/Cargo.toml"))?.[1], version);
  assert.equal(/name = "cmdora"\r?\nversion = "(.+)"/.exec(read("src-tauri/Cargo.lock"))?.[1], version);
  assert.ok(read("README.md").includes(`CMDora_${version}_x64-setup.exe`));
  assert.equal(/^## (\S+)/m.exec(read("CHANGELOG.md"))?.[1], version);
});
