import type { Point2D, ResolvedOpening, TempDimension, WallSegment } from './types.js';
/** Formats a millimetre length for temporary dimension labels. */
export declare function formatLengthMm(mm: number, unitSystem?: 'si' | 'imperial'): string;
/**
 * Parses a user-typed length string into SI millimetres.
 * Supports:
 * - bare numbers (interpreted as mm, e.g. `3500` -> 3500)
 * - metres (`3.5m`, `3.5 m` -> 3500)
 * - centimetres (`350cm` -> 3500)
 * - millimetres (`3500mm` -> 3500)
 * - feet & inches (`12'6"`, `12'-6"`, `12' 6.5"`, `12'`, `36"`)
 * Returns `undefined` if the input is invalid or non-positive.
 */
export declare function parseLengthInput(raw: string): number | undefined;
/** Builds the editable temporary dimension for a selected wall segment. */
export declare function wallTempDimensions(seg: WallSegment, unitSystem?: 'si' | 'imperial'): readonly TempDimension[];
/** Builds live jamb-to-corner editable temporary dimensions for a selected door or window. */
export declare function openingTempDimensions(opening: ResolvedOpening, seg: WallSegment, unitSystem?: 'si' | 'imperial'): readonly TempDimension[];
/** Builds a live drawing temporary dimension from `start` to `end` while chaining a wall. */
export declare function drawingTempDimension(start: Point2D, end: Point2D, unitSystem?: 'si' | 'imperial'): TempDimension | undefined;
