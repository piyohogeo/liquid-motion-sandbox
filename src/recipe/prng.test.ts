import { describe, expect, it } from "vitest";

import {
  DEFAULT_SEED,
  hashSeedString,
  integerSeedFrom,
  strictUint32SeedFrom,
} from "./prng";

describe("integerSeedFrom", () => {
  it("passes plain non-negative integers through unchanged", () => {
    expect(integerSeedFrom("0")).toBe(0);
    expect(integerSeedFrom("1")).toBe(1);
    expect(integerSeedFrom("123456")).toBe(123456);
  });

  it("zero-extends integers that exceed uint32 (existing behavior)", () => {
    expect(integerSeedFrom("4294967296")).toBe(0);
  });

  it("hashes non-integer text instead of rejecting it", () => {
    expect(integerSeedFrom("abc")).toBe(hashSeedString("abc"));
    expect(integerSeedFrom("-1")).toBe(hashSeedString("-1"));
    expect(integerSeedFrom("")).toBe(hashSeedString(""));
  });

  it("provides a default seed of 1", () => {
    expect(DEFAULT_SEED).toBe(1);
  });
});

describe("strictUint32SeedFrom", () => {
  it("accepts valid decimal unsigned 32-bit integers", () => {
    expect(strictUint32SeedFrom("0")).toBe(0);
    expect(strictUint32SeedFrom("1")).toBe(1);
    expect(strictUint32SeedFrom("4294967295")).toBe(0xffffffff);
    expect(strictUint32SeedFrom(" 123 ")).toBe(123);
    expect(strictUint32SeedFrom("007")).toBe(7);
  });

  it("rejects values outside 0..4294967295", () => {
    expect(strictUint32SeedFrom("4294967296")).toBeNull();
    expect(strictUint32SeedFrom("999999999999999999999")).toBeNull();
  });

  it("rejects signs, fractions, and non-numeric text", () => {
    expect(strictUint32SeedFrom("-1")).toBeNull();
    expect(strictUint32SeedFrom("+1")).toBeNull();
    expect(strictUint32SeedFrom("1.5")).toBeNull();
    expect(strictUint32SeedFrom("abc")).toBeNull();
    expect(strictUint32SeedFrom("")).toBeNull();
    expect(strictUint32SeedFrom("   ")).toBeNull();
  });
});
