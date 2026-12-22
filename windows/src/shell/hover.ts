/**
 * Whether the pointer has rested on the island long enough to open it, and has been away from it
 * long enough to close it. Judged from where the pointer is on a clock, not from enter and leave
 * events, because the island's window lets clicks through everywhere but on the island itself and
 * so hears nothing of the pointer until it is already there. Pure, so it can be tested.
 */
export interface HoverState {
  /** Whether the pointer's presence is holding the island open. */
  hovered: boolean;
  /** When the pointer last changed sides (arrived while closed, or left while open); 0 if it has not. */
  since: number;
}

export const HOVER_START: HoverState = { hovered: false, since: 0 };

export function hoverStep(
  state: HoverState,
  /** Whether the pointer is on the island (the closed pill, or the open panel). */
  inside: boolean,
  now: number,
  delays: { open: number; close: number },
  /** Whether the pointer is resting: one still on its way to something, or about to grab the island, is not asking for it to open. */
  still = true,
): HoverState {
  if (!state.hovered) {
    if (!inside) return state.since === 0 ? state : { hovered: false, since: 0 };
    // Opening waits for the pointer to come to rest; moving again starts the wait afresh.
    const since = still ? state.since || now : now;
    return now - since >= delays.open ? { hovered: true, since: 0 } : { hovered: false, since };
  }
  if (inside) return state.since === 0 ? state : { hovered: true, since: 0 };
  const since = state.since || now;
  return now - since >= delays.close ? { hovered: false, since: 0 } : { hovered: true, since };
}
