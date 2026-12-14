// New York grid: 2-cell-wide streets every 6 columns and every 5 rows, 4x3 buildings between them.
export const BLOCK_W = 6;
export const BLOCK_H = 5;

export const isBuilding = (x: number, y: number) => x % BLOCK_W >= 2 && y % BLOCK_H >= 2;
/** A cell where an avenue crosses a street. */
export const isInter = (x: number, y: number) => x % BLOCK_W < 2 && y % BLOCK_H < 2;
