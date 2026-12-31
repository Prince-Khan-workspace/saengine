/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { DoorTypeSpec, ResolvedOpening, WindowTypeSpec } from './types.js';
import type { DetectedRoom } from './rooms.js';
import { formatAreaM2 } from './rooms.js';
import { formatLengthMm } from './dimensions.js';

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
export function buildSheetSchedules(
	openings: readonly ResolvedOpening[],
	detectedRooms: readonly DetectedRoom[],
	unitSystem: 'si' | 'imperial' = 'si',
	doorTypes?: ReadonlyMap<string, DoorTypeSpec>,
	windowTypes?: ReadonlyMap<string, WindowTypeSpec>,
): SheetSchedules {
	interface OpeningGroup {
		readonly kind: 'door' | 'window';
		readonly typeId: string;
		readonly typeName: string;
		readonly widthMm: number;
		readonly heightMm: number;
		readonly sillMm: number;
		count: number;
	}

	const groupMap = new Map<string, OpeningGroup>();
	let totalDoorCount = 0;
	let totalWindowCount = 0;

	const matchTypeName = (op: ResolvedOpening, w: number, h: number): string => {
		if (op.kind === 'door' && doorTypes) {
			for (const t of doorTypes.values()) {
				if (Math.round(t.width) === w && Math.round(t.height) === h) {
					return t.name;
				}
			}
		}
		if (op.kind === 'window' && windowTypes) {
			for (const t of windowTypes.values()) {
				if (Math.round(t.width) === w && Math.round(t.height) === h) {
					return t.name;
				}
			}
		}
		const styleLabel = op.style ? op.style.charAt(0).toUpperCase() + op.style.slice(1) : '';
		return `${styleLabel ? styleLabel + ' ' : ''}${op.kind === 'door' ? 'Door' : 'Window'}`;
	};

	for (const op of openings) {
		const w = Math.round(op.width);
		const h = Math.round(op.height);
		const sill = Math.round(op.sill);
		const typeId = `${op.kind}:${op.style || 'std'}:${w}x${h}`;
		const key = `${typeId}:${sill}`;
		if (op.kind === 'door') {
			totalDoorCount++;
		} else {
			totalWindowCount++;
		}
		const existing = groupMap.get(key);
		if (existing) {
			existing.count++;
		} else {
			groupMap.set(key, {
				kind: op.kind,
				typeId,
				typeName: matchTypeName(op, w, h),
				widthMm: w,
				heightMm: h,
				sillMm: sill,
				count: 1,
			});
		}
	}

	const doorGroups = [...groupMap.values()]
		.filter(g => g.kind === 'door')
		.sort((a, b) => b.widthMm - a.widthMm || a.typeId.localeCompare(b.typeId));
	const winGroups = [...groupMap.values()]
		.filter(g => g.kind === 'window')
		.sort((a, b) => b.widthMm - a.widthMm || a.typeId.localeCompare(b.typeId));

	const formatDim = (mm: number) => unitSystem === 'imperial' ? formatLengthMm(mm, 'imperial') : String(mm);

	const openingRows: OpeningScheduleRow[] = [];
	doorGroups.forEach((g, idx) => {
		openingRows.push({
			mark: `D${idx + 1}`,
			kind: 'door',
			typeId: g.typeId,
			typeName: g.typeName,
			widthMm: g.widthMm,
			heightMm: g.heightMm,
			sillMm: g.sillMm,
			sizeLabel: `${formatDim(g.widthMm)} × ${formatDim(g.heightMm)}`,
			sillLabel: formatDim(g.sillMm),
			count: g.count,
		});
	});
	winGroups.forEach((g, idx) => {
		openingRows.push({
			mark: `W${idx + 1}`,
			kind: 'window',
			typeId: g.typeId,
			typeName: g.typeName,
			widthMm: g.widthMm,
			heightMm: g.heightMm,
			sillMm: g.sillMm,
			sizeLabel: `${formatDim(g.widthMm)} × ${formatDim(g.heightMm)}`,
			sillLabel: formatDim(g.sillMm),
			count: g.count,
		});
	});

	let totalClearAreaM2 = 0;
	let totalGrossAreaM2 = 0;
	const roomRows: RoomScheduleRow[] = detectedRooms.map((rm, idx) => {
		totalClearAreaM2 += rm.clearAreaM2;
		totalGrossAreaM2 += rm.grossAreaM2;
		return {
			number: String(101 + idx),
			name: rm.name,
			clearSizeLabel: rm.clearSizeLabel,
			clearAreaM2: rm.clearAreaM2,
			grossAreaM2: rm.grossAreaM2,
			areaLabel: rm.areaLabel,
		};
	});

	return {
		openings: openingRows,
		rooms: roomRows,
		totalDoorCount,
		totalWindowCount,
		totalClearAreaM2,
		totalGrossAreaM2,
		totalAreaLabel: formatAreaM2(totalClearAreaM2, unitSystem),
	};
}
