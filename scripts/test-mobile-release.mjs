import assert from "node:assert/strict";
import { compareSemver } from "../src/lib/mobile-release.ts";

assert.equal(compareSemver("1.0.0", "1.0.0"), 0);
assert.equal(compareSemver("1.0.0", "1.0.1"), -1);
assert.equal(compareSemver("1.2.0", "1.1.9"), 1);
assert.equal(compareSemver("1.0", "1.0.0"), 0);
console.log("mobile release version compare: ok");
