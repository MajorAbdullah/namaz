import { describe, expect, it } from "vitest";
import { HOVER_START, type HoverState, hoverStep } from "../shell/hover";

const delays = { open: 450, close: 250 };

/** Runs the pointer through a script of [time, onIsland] samples and returns each answer. */
function run(samples: [number, boolean][], from: HoverState = HOVER_START) {
  let state = from;
  // The clock never reads 0, which the state keeps for "not started".
  return samples.map(([time, inside]) => (state = hoverStep(state, inside, 1000 + time, delays)).hovered);
}

describe("opening by resting the pointer on the island", () => {
  it("does not open for a pointer that only passes over", () => {
    expect(run([[0, true], [100, true], [200, true], [300, false], [400, false]])).toEqual([false, false, false, false, false]);
  });

  it("opens once the pointer has rested for the delay", () => {
    expect(run([[0, true], [200, true], [440, true], [450, true], [500, true]])).toEqual([false, false, false, true, true]);
  });

  it("starts the wait again if the pointer leaves and comes back", () => {
    expect(run([[0, true], [300, true], [350, false], [400, true], [800, true], [860, true]])).toEqual([false, false, false, false, false, true]);
  });

  it("opens at once when there is no delay (other systems)", () => {
    let state = HOVER_START;
    state = hoverStep(state, true, 5, { open: 0, close: 0 });
    expect(state.hovered).toBe(true);
  });
});

describe("closing when the pointer has gone", () => {
  const open: HoverState = { hovered: true, since: 0 };

  it("stays open through a brief slip off the island", () => {
    expect(run([[0, false], [100, false], [150, true], [400, true]], open)).toEqual([true, true, true, true]);
  });

  it("closes once the pointer has been away for the delay", () => {
    expect(run([[0, false], [100, false], [260, false]], open)).toEqual([true, true, false]);
  });

  it("stays open while the pointer is on it", () => {
    expect(run([[0, true], [1000, true], [5000, true]], open)).toEqual([true, true, true]);
  });
});

describe("a pointer that is on its way to grab the island", () => {
  it("does not open it while still moving, however long it takes", () => {
    let state = HOVER_START;
    for (let t = 0; t < 3000; t += 60) state = hoverStep(state, true, 1000 + t, delays, false);
    expect(state.hovered).toBe(false);
  });

  it("opens only after the pointer has then been still for the whole wait", () => {
    let state = HOVER_START;
    for (let t = 0; t < 1000; t += 60) state = hoverStep(state, true, 1000 + t, delays, false);
    for (let t = 1000; t < 1400; t += 60) state = hoverStep(state, true, 1000 + t, delays, true);
    expect(state.hovered).toBe(false); // 400 ms still: not yet
    state = hoverStep(state, true, 1000 + 1400 + 100, delays, true);
    expect(state.hovered).toBe(true);
  });
});
