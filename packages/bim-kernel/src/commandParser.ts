/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import { parseLengthInput } from './dimensions.js';

export type ArchToolName =
	| 'select'
	| 'wall'
	| 'door'
	| 'window'
	| 'room'
	| 'separator'
	| 'curtainWall'
	| 'ceiling'
	| 'roof'
	| 'ramp'
	| 'railing'
	| 'component'
	| 'mass'
	| 'delete';

export type ArchBarAction =
	| 'zoomExtents'
	| 'toggleElevation'
	| 'toggleSection'
	| 'toggleSectionB'
	| 'elevN'
	| 'elevS'
	| 'elevE'
	| 'elevW'
	| 'toggle3d'
	| 'undo'
	| 'redo'
	| 'closeChain'
	| 'finishChain';

export type ParsedCadCommand =
	| { readonly kind: 'tool'; readonly tool: ArchToolName }
	| { readonly kind: 'action'; readonly action: ArchBarAction }
	| { readonly kind: 'point'; readonly mode: 'absolute' | 'relative'; readonly xMm: number; readonly yMm: number }
	| { readonly kind: 'polar'; readonly distanceMm: number; readonly angleDeg: number }
	| { readonly kind: 'distance'; readonly distanceMm: number }
	| { readonly kind: 'unknown'; readonly raw: string };

const TOOL_ALIASES: Readonly<Record<string, ArchToolName>> = {
	s: 'select',
	sel: 'select',
	select: 'select',
	w: 'wall',
	wa: 'wall',
	wall: 'wall',
	dr: 'door',
	door: 'door',
	wn: 'window',
	win: 'window',
	window: 'window',
	rm: 'room',
	room: 'room',
	sep: 'separator',
	separator: 'separator',
	cw: 'curtainWall',
	curtain: 'curtainWall',
	curtainwall: 'curtainWall',
	cl: 'ceiling',
	ceiling: 'ceiling',
	rf: 'roof',
	roof: 'roof',
	rp: 'ramp',
	ramp: 'ramp',
	rl: 'railing',
	railing: 'railing',
	cm: 'component',
	comp: 'component',
	component: 'component',
	ms: 'mass',
	mass: 'mass',
	e: 'delete',
	del: 'delete',
	erase: 'delete',
	delete: 'delete',
};

const ACTION_ALIASES: Readonly<Record<string, ArchBarAction>> = {
	z: 'zoomExtents',
	ze: 'zoomExtents',
	zoom: 'zoomExtents',
	fit: 'zoomExtents',
	el: 'toggleElevation',
	elev: 'toggleElevation',
	elevation: 'toggleElevation',
	sec: 'toggleSection',
	section: 'toggleSection',
	aa: 'toggleSection',
	secb: 'toggleSectionB',
	sectionb: 'toggleSectionB',
	bb: 'toggleSectionB',
	elevn: 'elevN',
	north: 'elevN',
	elevs: 'elevS',
	south: 'elevS',
	eleve: 'elevE',
	east: 'elevE',
	elevw: 'elevW',
	west: 'elevW',
	'3d': 'toggle3d',
	split: 'toggle3d',
	u: 'undo',
	undo: 'undo',
	redo: 'redo',
	c: 'closeChain',
	close: 'closeChain',
	done: 'finishChain',
	end: 'finishChain',
};

/** Parses a signed length (supporting negative coordinates like `-2500` or `-3.5m` and `0`). */
function parseSignedLengthMm(raw: string): number | undefined {
	const trimmed = raw.trim();
	if (!trimmed) {
		return undefined;
	}
	if (/^[+-]?0(?:\.0+)?(?:\s*(?:mm|cm|m|in|"|'))?$/i.test(trimmed)) {
		return 0;
	}
	const neg = trimmed.startsWith('-');
	const absPart = neg || trimmed.startsWith('+') ? trimmed.slice(1).trim() : trimmed;
	const val = parseLengthInput(absPart);
	if (val === undefined) {
		return undefined;
	}
	return neg ? -val : val;
}

/**
 * Parses AutoCAD-style architectural command bar input:
 * - Tool & action aliases (`W`, `DR`, `WN`, `RM`, `3D`, `EL`, `ZE`, `U`, `C`)
 * - Absolute coordinates (`4000,3000`, `4m, 3m`)
 * - Relative Cartesian coordinates (`@4000,0`, `@-2.5m, 1.5m`)
 * - Relative Polar coordinates (`@4000<45`, `@12'<90`)
 * - Direct distance along current cursor angle (`3500`, `3.5m`, `12'6"`)
 */
export function parseCadCommand(raw: string): ParsedCadCommand {
	const trimmed = raw.trim();
	if (!trimmed) {
		return { kind: 'unknown', raw };
	}

	const lower = trimmed.toLowerCase();
	if (lower in TOOL_ALIASES) {
		return { kind: 'tool', tool: TOOL_ALIASES[lower] };
	}
	if (lower in ACTION_ALIASES) {
		return { kind: 'action', action: ACTION_ALIASES[lower] };
	}

	// Relative polar: @distance<angle (or distance<angle)
	const polarMatch = trimmed.match(/^@?([^<,]+)<\s*([+-]?\d+(?:\.\d+)?)$/);
	if (polarMatch) {
		const dist = parseLengthInput(polarMatch[1]);
		const angle = Number(polarMatch[2]);
		if (dist !== undefined && Number.isFinite(angle)) {
			return { kind: 'polar', distanceMm: dist, angleDeg: angle };
		}
	}

	// Cartesian coordinate: x,y or @dx,dy
	const commaIdx = trimmed.indexOf(',');
	if (commaIdx !== -1) {
		const isRel = trimmed.startsWith('@');
		const body = isRel ? trimmed.slice(1) : trimmed;
		const parts = body.split(',');
		if (parts.length === 2) {
			const xMm = parseSignedLengthMm(parts[0]);
			const yMm = parseSignedLengthMm(parts[1]);
			if (xMm !== undefined && yMm !== undefined) {
				return { kind: 'point', mode: isRel ? 'relative' : 'absolute', xMm, yMm };
			}
		}
	}

	// Direct positive distance (e.g. "3500", "3.5m", "12'6\"")
	const dist = parseLengthInput(trimmed);
	if (dist !== undefined) {
		return { kind: 'distance', distanceMm: dist };
	}

	return { kind: 'unknown', raw: trimmed };
}
