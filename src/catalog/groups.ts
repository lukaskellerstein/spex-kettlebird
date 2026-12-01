// The 5 fixed groups (FR-002, data-model.md → Group). The list changes only
// with a new spec. The database stores only the code.

export const GROUPS = [
  { code: 'green', heading: 'Green tea', place: 1, unit: 'for 100 g' },
  { code: 'black', heading: 'Black tea', place: 2, unit: 'for 100 g' },
  { code: 'oolong', heading: 'Oolong tea', place: 3, unit: 'for 100 g' },
  { code: 'herbal', heading: 'Herbal tea', place: 4, unit: 'for 100 g' },
  { code: 'teaware', heading: 'Teapots and cups', place: 5, unit: 'each' },
] as const;

export type Group = (typeof GROUPS)[number];
export type GroupCode = Group['code'];

export const GROUP_CODES: readonly GroupCode[] = GROUPS.map((group) => group.code);

export function isGroupCode(value: unknown): value is GroupCode {
  return typeof value === 'string' && (GROUP_CODES as readonly string[]).includes(value);
}

export function groupByCode(code: GroupCode): Group {
  const group = GROUPS.find((g) => g.code === code);
  if (!group) {
    throw new Error(`Unknown group code "${code}".`);
  }
  return group;
}
