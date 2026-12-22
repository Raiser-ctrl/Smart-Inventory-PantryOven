import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  formatCompactInteger,
  formatExactNumber,
  formatInteger,
  getExactTooltip,
} from "../src/lib/format.ts";

describe("format helpers", () => {
  it("rounds integers and decimals using id-ID formatting", () => {
    assert.equal(formatInteger(1250), "1.250");
    assert.equal(formatInteger(12.6), "13");
    assert.equal(formatInteger(0.4), "0");
  });

  it("formats compact integers without decimals", () => {
    assert.equal(formatCompactInteger(0), "0");
    assert.equal(formatCompactInteger(999), "999");
  });

  it("preserves fractional precision for exact formatting", () => {
    assert.equal(formatExactNumber(0.4), "0,4");
    assert.equal(formatExactNumber(12.3456), "12,3456");
  });

  it("returns tooltip only when rounding alters the value", () => {
    assert.equal(getExactTooltip(10, "kg"), undefined);
    assert.equal(getExactTooltip(Number.NaN, "kg"), undefined);
    assert.equal(getExactTooltip(0.4, "kg"), "Nilai asli: 0,4 kg");
    assert.equal(getExactTooltip(2.5), "Nilai asli: 2,5");
  });
});
