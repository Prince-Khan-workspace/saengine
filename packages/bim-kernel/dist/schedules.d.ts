import type { DoorTypeSpec, ResolvedOpening, WindowTypeSpec } from './types.js';
import type { DetectedRoom } from './rooms.js';
export interface OpeningScheduleRow {
    readonly mark: string;
    readonly kind: 'door' | 'window';
    readonly typeId: string;
    readonly typeName: string;
    readonly widthMm: number;
    readonly heightMm: number;
    readonly sillMm: number;
    readonly sizeLabel: string;
    readonly sillLabel: string;
    readonly count: number;
}
export interface RoomScheduleRow {
    readonly number: string;
    readonly name: string;
    readonly clearSizeLabel: string;
    readonly clearAreaM2: number;
    readonly grossAreaM2: number;
    readonly areaLabel: string;
}
export interface SheetSchedules {
    readonly openings: readonly OpeningScheduleRow[];
    readonly rooms: readonly RoomScheduleRow[];
    readonly totalDoorCount: number;
    readonly totalWindowCount: number;
    readonly totalClearAreaM2: number;
    readonly totalGrossAreaM2: number;
    readonly totalAreaLabel: string;
}
/**
 * Builds automatic architectural Door/Window Schedule and Room Area Schedule tables from resolved
 * openings and detected rooms, deduplicating identical opening types into marks (`D1`, `D2`, `W1`...)
 * and aggregating total door/window counts and total net/gross floor area (`m²` / `ft²`).
 */
export declare function buildSheetSchedules(openings: readonly ResolvedOpening[], detectedRooms: readonly DetectedRoom[], unitSystem?: 'si' | 'imperial', doorTypes?: ReadonlyMap<string, DoorTypeSpec>, windowTypes?: ReadonlyMap<string, WindowTypeSpec>): SheetSchedules;
