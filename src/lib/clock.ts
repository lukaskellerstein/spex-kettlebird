// All time comes from an injected Clock; domain code never calls new Date() itself.

export type Clock = {
  // Wall-clock time, for anything stored or shown.
  now(): Date;
  // Milliseconds from an arbitrary start that never jumps back, for durations.
  monotonicMs(): number;
};

export const systemClock: Clock = {
  now: () => new Date(),
  monotonicMs: () => performance.now(),
};
