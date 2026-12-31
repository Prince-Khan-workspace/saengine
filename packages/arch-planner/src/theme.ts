/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface ArchPlannerTheme {
	readonly background: string;
	readonly gridMinor: string;
	readonly gridMajor: string;
	readonly axisX: string;
	readonly axisY: string;
	readonly wallCoreFill: string;
	readonly wallFinishFill: string;
	readonly wallInsulationFill: string;
	readonly wallStroke: string;
	readonly wallSelectedStroke: string;
	readonly wallSelectedFill: string;
	readonly doorStroke: string;
	readonly doorSwing: string;
	readonly windowStroke: string;
	readonly windowGlass: string;
	readonly roomText: string;
	readonly roomSubtext: string;
	readonly gripFill: string;
	readonly gripStroke: string;
	readonly gripHoverFill: string;
	readonly dimLine: string;
	readonly dimPillBg: string;
	readonly dimPillBorder: string;
	readonly dimPillText: string;
	readonly snapMarker: string;
	readonly snapGuide: string;
	readonly previewStroke: string;
	readonly elevationBg: string;
	readonly elevationDatum: string;
}

export const DARK_THEME: ArchPlannerTheme = {
	background: '#1a1d23',
	gridMinor: 'rgba(255, 255, 255, 0.04)',
	gridMajor: 'rgba(255, 255, 255, 0.09)',
	axisX: 'rgba(244, 114, 114, 0.35)',
	axisY: 'rgba(114, 214, 144, 0.35)',
	wallCoreFill: '#3b4252',
	wallFinishFill: '#566075',
	wallInsulationFill: '#4c566a',
	wallStroke: '#e5e9f0',
	wallSelectedStroke: '#38bdf8',
	wallSelectedFill: 'rgba(56, 189, 248, 0.22)',
	doorStroke: '#f59e0b',
	doorSwing: 'rgba(245, 158, 11, 0.65)',
	windowStroke: '#38bdf8',
	windowGlass: 'rgba(56, 189, 248, 0.45)',
	roomText: '#d8dee9',
	roomSubtext: '#8fa1b3',
	gripFill: '#0ea5e9',
	gripStroke: '#ffffff',
	gripHoverFill: '#f59e0b',
	dimLine: '#94a3b8',
	dimPillBg: '#0f172a',
	dimPillBorder: '#38bdf8',
	dimPillText: '#f8fafc',
	snapMarker: '#22c55e',
	snapGuide: 'rgba(34, 197, 94, 0.6)',
	previewStroke: '#facc15',
	elevationBg: '#161920',
	elevationDatum: '#64748b',
};

export const LIGHT_THEME: ArchPlannerTheme = {
	background: '#f8fafc',
	gridMinor: 'rgba(15, 23, 42, 0.045)',
	gridMajor: 'rgba(15, 23, 42, 0.1)',
	axisX: 'rgba(220, 38, 38, 0.28)',
	axisY: 'rgba(22, 163, 74, 0.28)',
	wallCoreFill: '#cbd5e1',
	wallFinishFill: '#e2e8f0',
	wallInsulationFill: '#dbeafe',
	wallStroke: '#0f172a',
	wallSelectedStroke: '#0284c7',
	wallSelectedFill: 'rgba(2, 132, 199, 0.18)',
	doorStroke: '#b45309',
	doorSwing: 'rgba(180, 83, 9, 0.55)',
	windowStroke: '#0369a1',
	windowGlass: 'rgba(3, 105, 161, 0.3)',
	roomText: '#0f172a',
	roomSubtext: '#475569',
	gripFill: '#0284c7',
	gripStroke: '#ffffff',
	gripHoverFill: '#d97706',
	dimLine: '#475569',
	dimPillBg: '#ffffff',
	dimPillBorder: '#0284c7',
	dimPillText: '#0f172a',
	snapMarker: '#16a34a',
	snapGuide: 'rgba(22, 163, 74, 0.55)',
	previewStroke: '#d97706',
	elevationBg: '#f1f5f9',
	elevationDatum: '#64748b',
};

/** Maps AutoCAD Color Index (ACI) to a readable CSS color on dark or light canvases. */
export function aciToCss(aci: number, light: boolean): string {
	switch (aci) {
		case 1: return light ? '#dc2626' : '#f87171';
		case 2: return light ? '#d97706' : '#facc15';
		case 3: return light ? '#15803d' : '#4ade80';
		case 4: return light ? '#0369a1' : '#38bdf8';
		case 5: return light ? '#1d4ed8' : '#60a5fa';
		case 6: return light ? '#a21caf' : '#e879f9';
		case 7: return light ? '#1e293b' : '#e2e8f0';
		case 8: return light ? '#64748b' : '#94a3b8';
		case 9: return light ? '#94a3b8' : '#64748b';
		case 30: return light ? '#b45309' : '#fb923c';
		case 94: return light ? '#166534' : '#4ade80';
		case 144: return light ? '#0369a1' : '#38bdf8';
		case 212: return light ? '#86198f' : '#e879f9';
		case 251: return light ? '#94a3b8' : '#64748b';
		default: return light ? '#334155' : '#cbd5e1';
	}
}
