import { describe, expect, it } from "vitest";
import { clockHands } from "../views/analogClock";

const at = (iso: string) => Date.parse(iso) / 1000;

describe("the analogue clock's hands", () => {
  it("point straight up at twelve", () => {
    expect(clockHands(at("2026-10-04T12:00:00Z"), "UTC")).toEqual({ hour: 0, minute: 0, second: 0 });
  });

  it("show a quarter past three, with the hour hand a quarter of the way on", () => {
    const hands = clockHands(at("2026-10-04T15:15:00Z"), "UTC");
    expect(hands.hour).toBeCloseTo(97.5);
    expect(hands.minute).toBeCloseTo(90);
  });

  it("keep to the clocks of the time zone", () => {
    // 13:00 UTC is 18:00 in Karachi: the hour hand points at six.
    expect(clockHands(at("2026-10-04T13:00:00Z"), "Asia/Karachi").hour).toBeCloseTo(180);
  });

  it("move the second hand six degrees a second", () => {
    expect(clockHands(at("2026-10-04T12:00:10Z"), "UTC").second).toBe(60);
  });
});
