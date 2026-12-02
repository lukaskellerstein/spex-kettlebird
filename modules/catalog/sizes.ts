/** The three sizes teas are sold in. Teapots and cups ('teaware') have none: one variant with an empty label. */
export const SIZES = ["50 g", "100 g", "250 g"] as const;
export type Size = (typeof SIZES)[number];

export const UNSIZED_KIND = "teaware";

export const isSize = (s: string): s is Size => (SIZES as readonly string[]).includes(s);
export const sizeSort = (s: Size) => SIZES.indexOf(s);
export const defaultLabel = (kindId: string): string => (kindId === UNSIZED_KIND ? "" : "100 g");
