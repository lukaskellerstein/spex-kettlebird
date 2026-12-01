// All time comes from an injected Clock; domain code never calls new Date() itself.

export type Clock = {
  now(): Date;
};

export const systemClock: Clock = {
  now: () => new Date(),
};
