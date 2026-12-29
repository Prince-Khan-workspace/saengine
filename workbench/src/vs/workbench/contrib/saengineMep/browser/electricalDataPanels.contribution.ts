/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '../../../../base/common/codicons.js';
import { localize } from '../../../../nls.js';
import { DataPanelRow } from '../../saengineProject/browser/engineDataPanelRegistry.js';
import { asArray, asBag, asStrings, formatScalar, num, openMepSectionAction, registerMepPanel, str } from './mepDataPanels.js';

registerMepPanel({
	id: 'saengine.mep.electrical.boards',
	title: localize('u3.mep.boards.title', "Distribution Boards & Circuits"),
	part: 'mep',
	icon: Codicon.circuitBoard,
	help: localize('u3.mep.boards.help', "Evaluates distribution boards, phase balancing across L1/L2/L3, feeder cables, incomer ratings, and final circuit schedules."),
	secondaryActions: openMepSectionAction('electrical', localize('u3.mep.boards.openSec', "Open MEP Electrical")),
	run: async ctx => {
		const raw = asBag(await ctx.engineRequest('mep/electricalCableSize', {
			projectRoot: ctx.project!.root.fsPath,
			mode: 'project',
		}));
		const boards = asArray(raw.boards).map(asBag);
		const circuits = asArray(raw.circuits).map(asBag);
		const maxImbalance = boards.reduce((mx, b) => Math.max(mx, num(b.imbalancePct) ?? 0), 0);
		const failingCircuits = circuits.filter(c => c.ok === false).length;

		const boardRows: DataPanelRow[] = boards.map(b => ({
			id: str(b.id),
			story: str(b.story),
			incomer: `${str(b.incomerType, 'MCCB')} ${str(b.incomerRating)} A`,
			busbarRating: num(b.busbarRating) ?? '–',
			ways: `${str(b.usedWays, '0')}/${str(b.ways, '0')}`,
			feeder: `${str(b.feederCableSize)} mm² ${str(b.feederConductor)} ${str(b.feederInsulation)}`,
			loadKw: num(b.totalLoadW) !== undefined ? Number(((num(b.totalLoadW) ?? 0) / 1000).toFixed(2)) : '–',
			imbalancePct: num(b.imbalancePct) ?? 0,
			ik3MaxKa: num(b.ik3MaxKa) ?? '–',
			status: b.ok === false ? 'Fail' : 'Pass',
		}));

		const circuitRows: DataPanelRow[] = circuits.map(c => ({
			board: str(c.board),
			way: num(c.way) ?? '–',
			id: str(c.id),
			description: str(c.description),
			phase: str(c.phase),
			loadW: num(c.loadW) ?? 0,
			ib: num(c.ib) ?? 0,
			device: `${str(c.deviceType, 'MCB')} ${str(c.curve)}${str(c.rating)}A`,
			cable: `${str(c.cableSize)} mm² ${str(c.conductor)} ${str(c.insulation)}`,
			cumVdPct: num(c.cumVdPct) ?? 0,
			status: c.ok === false ? 'Fail' : 'Pass',
		}));

		return {
			metrics: [
				{ label: localize('u3.mep.boards.mBoards', "Boards"), value: String(boardRows.length), tone: boardRows.length ? 'ok' : 'warn' },
				{ label: localize('u3.mep.boards.mCircuits', "Circuits"), value: String(circuitRows.length) },
				{ label: localize('u3.mep.boards.mImbal', "Max Imbalance"), value: `${maxImbalance.toFixed(1)}%`, tone: maxImbalance > 15 ? 'warn' : 'ok' },
				{ label: localize('u3.mep.boards.mFailing', "Failing Circuits"), value: String(failingCircuits), tone: failingCircuits ? 'fail' : 'ok' },
			],
			tables: [
				{
					id: 'boards',
					title: localize('u3.mep.boards.boardsTab', "Distribution Boards"),
					columns: [
						{ key: 'id', title: localize('u3.mep.boards.colBoardId', "Board") },
						{ key: 'story', title: localize('u3.mep.boards.colStory', "Story") },
						{ key: 'incomer', title: localize('u3.mep.boards.colIncomer', "Incomer") },
						{ key: 'busbarRating', title: localize('u3.mep.boards.colBusbar', "Busbar [A]"), type: 'number', align: 'right' },
						{ key: 'ways', title: localize('u3.mep.boards.colWays', "Ways") },
						{ key: 'feeder', title: localize('u3.mep.boards.colFeeder', "Feeder Cable") },
						{ key: 'loadKw', title: localize('u3.mep.boards.colLoadKw', "Load [kW]"), type: 'number', align: 'right' },
						{ key: 'imbalancePct', title: localize('u3.mep.boards.colImbal', "Imbalance [%]"), type: 'number', align: 'right' },
						{ key: 'ik3MaxKa', title: localize('u3.mep.boards.colIk3', "Ik3 [kA]"), type: 'number', align: 'right' },
						{ key: 'status', title: localize('u3.mep.boards.colBoardStatus', "Status"), type: 'status' },
					],
					rows: boardRows,
				},
				{
					id: 'circuits',
					title: localize('u3.mep.boards.circuitsTab', "Final Circuits"),
					columns: [
						{ key: 'board', title: localize('u3.mep.boards.colCBoard', "Board") },
						{ key: 'way', title: localize('u3.mep.boards.colWay', "Way"), type: 'number', align: 'right' },
						{ key: 'id', title: localize('u3.mep.boards.colCId', "Circuit") },
						{ key: 'description', title: localize('u3.mep.boards.colDesc', "Description") },
						{ key: 'phase', title: localize('u3.mep.boards.colPhase', "Phase") },
						{ key: 'loadW', title: localize('u3.mep.boards.colLoadW', "Load [W]"), type: 'number', align: 'right' },
						{ key: 'ib', title: localize('u3.mep.boards.colIb', "Ib [A]"), type: 'number', align: 'right' },
						{ key: 'device', title: localize('u3.mep.boards.colDevice', "Breaker") },
						{ key: 'cable', title: localize('u3.mep.boards.colCable', "Cable") },
						{ key: 'cumVdPct', title: localize('u3.mep.boards.colCumVd', "Cum. Vd [%]"), type: 'number', align: 'right' },
						{ key: 'status', title: localize('u3.mep.boards.colCStatus', "Status"), type: 'status' },
					],
					rows: circuitRows,
				},
			],
			notes: asStrings(raw.notes),
			problems: asStrings(raw.problems),
		};
	},
});

registerMepPanel({
	id: 'saengine.mep.electrical.cables',
	title: localize('u3.mep.cables.title', "Cable Sizing Calculator & Schedule"),
	part: 'mep',
	icon: Codicon.plug,
	help: localize('u3.mep.cables.help', "Size project circuit cables or run a standalone IEC 60364-5-52 cable sizing check with ambient/grouping derating and voltage drop."),
	fields: [
		{
			key: 'mode',
			label: localize('u3.mep.cables.mode', "Mode"),
			type: 'select',
			defaultValue: 'project',
			options: [
				{ value: 'project', label: localize('u3.mep.cables.modeProject', "Project Cable Schedule") },
				{ value: 'calculator', label: localize('u3.mep.cables.modeCalc', "Single Cable Calculator") },
			],
		},
		{ key: 'designCurrentA', label: localize('u3.mep.cables.ib', "Design Current Ib [A]"), type: 'number', defaultValue: 32, min: 0.1, visibleWhen: v => v.mode === 'calculator' },
		{ key: 'lengthM', label: localize('u3.mep.cables.len', "Length [m]"), type: 'number', defaultValue: 30, min: 0.5, visibleWhen: v => v.mode === 'calculator' },
		{
			key: 'phases',
			label: localize('u3.mep.cables.phases', "Phases"),
			type: 'select',
			defaultValue: '1',
			options: [
				{ value: '1', label: localize('u3.mep.cables.ph1', "1-Phase (230 V)") },
				{ value: '3', label: localize('u3.mep.cables.ph3', "3-Phase (400 V)") },
			],
			visibleWhen: v => v.mode === 'calculator',
		},
		{
			key: 'conductor',
			label: localize('u3.mep.cables.cond', "Conductor"),
			type: 'select',
			defaultValue: 'Cu',
			options: [{ value: 'Cu', label: 'Cu' }, { value: 'Al', label: 'Al' }],
			visibleWhen: v => v.mode === 'calculator',
		},
		{
			key: 'insulation',
			label: localize('u3.mep.cables.ins', "Insulation"),
			type: 'select',
			defaultValue: 'PVC',
			options: [{ value: 'PVC', label: 'PVC (70°C)' }, { value: 'XLPE', label: 'XLPE (90°C)' }],
			visibleWhen: v => v.mode === 'calculator',
		},
		{
			key: 'installationMethod',
			label: localize('u3.mep.cables.instMethod', "Method"),
			type: 'select',
			defaultValue: 'C',
			options: [
				{ value: 'C', label: localize('u3.mep.cables.methC', "C (Clipped direct)") },
				{ value: 'B', label: localize('u3.mep.cables.methB', "B (Conduit / trunking)") },
				{ value: 'E', label: localize('u3.mep.cables.methE', "E (Free air / tray)") },
				{ value: 'D', label: localize('u3.mep.cables.methD', "D (Buried in ground)") },
			],
			visibleWhen: v => v.mode === 'calculator',
		},
		{ key: 'ambientC', label: localize('u3.mep.cables.amb', "Ambient [°C]"), type: 'number', defaultValue: 35, visibleWhen: v => v.mode === 'calculator' },
		{ key: 'groupedCircuits', label: localize('u3.mep.cables.grp', "Grouped Circuits"), type: 'number', defaultValue: 1, min: 1, visibleWhen: v => v.mode === 'calculator' },
		{ key: 'vdLimitPct', label: localize('u3.mep.cables.vdLim', "Vd Limit [%]"), type: 'number', defaultValue: 4, min: 0.5, visibleWhen: v => v.mode === 'calculator' },
	],
	secondaryActions: openMepSectionAction('electrical', localize('u3.mep.cables.openSec', "Open MEP Electrical")),
	run: async (ctx, values) => {
		const mode = String(values.mode || 'project');
		const raw = asBag(await ctx.engineRequest('mep/electricalCableSize', {
			projectRoot: ctx.project!.root.fsPath,
			mode,
			designCurrentA: Number(values.designCurrentA) || 32,
			lengthM: Number(values.lengthM) || 30,
			phases: Number(values.phases) || 1,
			conductor: String(values.conductor || 'Cu'),
			insulation: String(values.insulation || 'PVC'),
			installationMethod: String(values.installationMethod || 'C'),
			ambientC: Number(values.ambientC) || 35,
			groupedCircuits: Number(values.groupedCircuits) || 1,
			vdLimitPct: Number(values.vdLimitPct) || 4,
		}));

		if (mode === 'calculator') {
			const r = asBag(raw.result);
			const ok = Boolean(r.ok);
			const rows: DataPanelRow[] = Object.keys(r).length ? [
				{ parameter: localize('u3.mep.cables.rSize', "Selected Cable Size"), value: `${str(r.size)} mm² (${str(r.conductor)} ${str(r.insulation)})`, status: ok ? 'Pass' : 'Fail' },
				{ parameter: localize('u3.mep.cables.rRec', "Recommended Size"), value: r.recommendedSize ? `${str(r.recommendedSize)} mm²` : 'None', status: r.recommendedSize ? 'OK' : 'Fail' },
				{ parameter: localize('u3.mep.cables.rIbIn', "Design Ib / Breaker In"), value: `${str(r.Ib)} A / ${str(r.In)} A`, status: r.ampacityOk ? 'Pass' : 'Fail' },
				{ parameter: localize('u3.mep.cables.rAmp', "Base It / Derated Iz"), value: `${str(r.It)} A / ${num(r.Iz)?.toFixed(1) ?? '–'} A`, status: r.ampacityOk ? 'Pass' : 'Fail' },
				{ parameter: localize('u3.mep.cables.rFactors', "Correction Factors (Ca / Cg / Ci)"), value: `${str(r.Ca)} / ${str(r.Cg)} / ${str(r.Ci)} (total ${num(r.factor)?.toFixed(3) ?? '–'})`, status: 'OK' },
				{ parameter: localize('u3.mep.cables.rVd', "Voltage Drop"), value: `${num(r.vdV)?.toFixed(2) ?? '–'} V (${num(r.vdPct)?.toFixed(2) ?? '–'}%)`, status: r.vdOk ? 'Pass' : 'Fail' },
				{ parameter: localize('u3.mep.cables.rLim', "Allowable Vd Limit"), value: `${str(r.vdLimitPct)}%`, status: r.vdOk ? 'Pass' : 'Fail' },
			] : [];
			return {
				metrics: [
					{ label: localize('u3.mep.cables.mSize', "Cable Size"), value: r.size ? `${str(r.size)} mm²` : '–', tone: ok ? 'ok' : 'fail' },
					{ label: localize('u3.mep.cables.mIz', "Derated Iz"), value: num(r.Iz) !== undefined ? `${num(r.Iz)!.toFixed(1)} A` : '–' },
					{ label: localize('u3.mep.cables.mVd', "Voltage Drop"), value: num(r.vdPct) !== undefined ? `${num(r.vdPct)!.toFixed(2)}%` : '–', tone: r.vdOk ? 'ok' : 'fail' },
				],
				tables: [{
					id: 'calc',
					title: localize('u3.mep.cables.calcTab', "Cable Sizing Calculation"),
					columns: [
						{ key: 'parameter', title: localize('u3.mep.cables.colParam', "Parameter") },
						{ key: 'value', title: localize('u3.mep.cables.colVal', "Result") },
						{ key: 'status', title: localize('u3.mep.cables.colCalcStatus', "Check"), type: 'status' },
					],
					rows,
				}],
				notes: asStrings(raw.notes),
				problems: asStrings(raw.problems),
			};
		}

		const circuits = asArray(raw.circuits).map(asBag);
		const rows: DataPanelRow[] = circuits.map(c => ({
			board: str(c.board),
			id: str(c.id),
			description: str(c.description),
			ib: num(c.ib) ?? 0,
			rating: num(c.rating) ?? 0,
			cableSize: num(c.cableSize) ?? 0,
			cpcSize: num(c.cpcSize) ?? 0,
			Iz: num(c.Iz) ?? 0,
			cumVdPct: num(c.cumVdPct) ?? 0,
			recommendedSize: num(c.recommendedSize) ?? '–',
			status: c.ampacityOk && c.vdOk ? 'Pass' : 'Fail',
		}));
		const failing = rows.filter(r => r.status === 'Fail').length;
		return {
			metrics: [
				{ label: localize('u3.mep.cables.mSchedCount', "Circuits Sized"), value: String(rows.length) },
				{ label: localize('u3.mep.cables.mSchedFail', "Failing Cables"), value: String(failing), tone: failing ? 'fail' : 'ok' },
			],
			tables: [{
				id: 'cables',
				title: localize('u3.mep.cables.schedTab', "Project Cable Schedule"),
				columns: [
					{ key: 'board', title: localize('u3.mep.cables.colBoard', "Board") },
					{ key: 'id', title: localize('u3.mep.cables.colId', "Circuit") },
					{ key: 'description', title: localize('u3.mep.cables.colDesc', "Description") },
					{ key: 'ib', title: localize('u3.mep.cables.colIb', "Ib [A]"), type: 'number', align: 'right' },
					{ key: 'rating', title: localize('u3.mep.cables.colIn', "In [A]"), type: 'number', align: 'right' },
					{ key: 'cableSize', title: localize('u3.mep.cables.colSize', "Cable [mm²]"), type: 'number', align: 'right' },
					{ key: 'cpcSize', title: localize('u3.mep.cables.colCpc', "CPC [mm²]"), type: 'number', align: 'right' },
					{ key: 'Iz', title: localize('u3.mep.cables.colIz', "Iz [A]"), type: 'number', align: 'right' },
					{ key: 'cumVdPct', title: localize('u3.mep.cables.colCumVd', "Cum. Vd [%]"), type: 'number', align: 'right' },
					{ key: 'recommendedSize', title: localize('u3.mep.cables.colRec', "Rec. [mm²]"), type: 'number', align: 'right' },
					{ key: 'status', title: localize('u3.mep.cables.colStatus', "Status"), type: 'status' },
				],
				rows,
			}],
			notes: asStrings(raw.notes),
			problems: asStrings(raw.problems),
		};
	},
});

registerMepPanel({
	id: 'saengine.mep.electrical.voltageDrop',
	title: localize('u3.mep.vd.title', "Voltage Drop Audit"),
	part: 'mep',
	icon: Codicon.pulse,
	help: localize('u3.mep.vd.help', "Checks cumulative voltage drop (sub-main feeder + final circuit) across all boards and circuits against code pack voltage drop limits."),
	fields: [
		{ key: 'onlyFailing', label: localize('u3.mep.vd.onlyFailing', "Show failing circuits only"), type: 'checkbox', defaultValue: false },
	],
	secondaryActions: openMepSectionAction('electrical', localize('u3.mep.vd.openSec', "Open MEP Electrical")),
	run: async (ctx, values) => {
		const raw = asBag(await ctx.engineRequest('mep/electricalCableSize', {
			projectRoot: ctx.project!.root.fsPath,
			mode: 'project',
		}));
		const boards = asArray(raw.boards).map(asBag);
		const allCircuits = asArray(raw.circuits).map(asBag);
		const failingVd = asArray(raw.failingVd).map(asBag);
		const onlyFailing = Boolean(values.onlyFailing);
		const filtered = onlyFailing ? allCircuits.filter(c => c.vdOk === false) : allCircuits;
		const maxCumVd = allCircuits.reduce((mx, c) => Math.max(mx, num(c.cumVdPct) ?? 0), 0);

		const cktRows: DataPanelRow[] = filtered.map(c => ({
			board: str(c.board),
			id: str(c.id),
			description: str(c.description),
			kind: str(c.kind),
			length: num(c.length) ?? 0,
			cableSize: num(c.cableSize) ?? 0,
			vdV: num(c.vdV) ?? 0,
			vdPct: num(c.vdPct) ?? 0,
			cumVdPct: num(c.cumVdPct) ?? 0,
			vdLimitPct: num(c.vdLimitPct) ?? 0,
			recommendedSize: num(c.recommendedSize) ?? '–',
			status: c.vdOk ? 'Pass' : 'Fail',
		}));

		const feederRows: DataPanelRow[] = boards.map(b => ({
			id: str(b.id),
			story: str(b.story),
			feederLength: num(b.feederLength) ?? 0,
			feederCableSize: num(b.feederCableSize) ?? 0,
			feederVdPct: num(b.feederVdPct) ?? 0,
			upstreamVdPct: num(b.upstreamVdPct) ?? 0,
		}));

		return {
			metrics: [
				{ label: localize('u3.mep.vd.mChecked', "Checked Circuits"), value: String(allCircuits.length) },
				{ label: localize('u3.mep.vd.mFailing', "Failing Vd"), value: String(failingVd.length), tone: failingVd.length ? 'fail' : 'ok' },
				{ label: localize('u3.mep.vd.mMax', "Max Cum. Vd"), value: `${maxCumVd.toFixed(2)}%`, tone: failingVd.length ? 'warn' : 'ok' },
			],
			tables: [
				{
					id: 'circuits',
					title: localize('u3.mep.vd.circuitsTab', "Circuit Voltage Drop"),
					columns: [
						{ key: 'board', title: localize('u3.mep.vd.colBoard', "Board") },
						{ key: 'id', title: localize('u3.mep.vd.colId', "Circuit") },
						{ key: 'description', title: localize('u3.mep.vd.colDesc', "Description") },
						{ key: 'kind', title: localize('u3.mep.vd.colKind', "Kind") },
						{ key: 'length', title: localize('u3.mep.vd.colLen', "Length [m]"), type: 'number', align: 'right' },
						{ key: 'cableSize', title: localize('u3.mep.vd.colSize', "Cable [mm²]"), type: 'number', align: 'right' },
						{ key: 'vdV', title: localize('u3.mep.vd.colVdV', "Vd [V]"), type: 'number', align: 'right' },
						{ key: 'vdPct', title: localize('u3.mep.vd.colVdPct', "Run Vd [%]"), type: 'number', align: 'right' },
						{ key: 'cumVdPct', title: localize('u3.mep.vd.colCumVd', "Cum. Vd [%]"), type: 'number', align: 'right' },
						{ key: 'vdLimitPct', title: localize('u3.mep.vd.colLimit', "Limit [%]"), type: 'number', align: 'right' },
						{ key: 'recommendedSize', title: localize('u3.mep.vd.colRec', "Rec. [mm²]"), type: 'number', align: 'right' },
						{ key: 'status', title: localize('u3.mep.vd.colStatus', "Status"), type: 'status' },
					],
					rows: cktRows,
					emptyMessage: localize('u3.mep.vd.empty', "No circuits match the current voltage drop filter."),
				},
				{
					id: 'feeders',
					title: localize('u3.mep.vd.feedersTab', "Sub-Main Feeders"),
					columns: [
						{ key: 'id', title: localize('u3.mep.vd.colFBoard', "Board") },
						{ key: 'story', title: localize('u3.mep.vd.colFStory', "Story") },
						{ key: 'feederLength', title: localize('u3.mep.vd.colFLen', "Feeder [m]"), type: 'number', align: 'right' },
						{ key: 'feederCableSize', title: localize('u3.mep.vd.colFSize', "Cable [mm²]"), type: 'number', align: 'right' },
						{ key: 'feederVdPct', title: localize('u3.mep.vd.colFVd', "Feeder Vd [%]"), type: 'number', align: 'right' },
						{ key: 'upstreamVdPct', title: localize('u3.mep.vd.colUpVd', "Upstream Cum. Vd [%]"), type: 'number', align: 'right' },
					],
					rows: feederRows,
				},
			],
			notes: asStrings(raw.notes),
			problems: asStrings(raw.problems),
		};
	},
});

registerMepPanel({
	id: 'saengine.mep.electrical.shortCircuit',
	title: localize('u3.mep.sc.title', "Short-Circuit & Fault Protection"),
	part: 'mep',
	icon: Codicon.symbolEvent,
	help: localize('u3.mep.sc.help', "Reports IEC 60909 prospective fault currents (Ik3 / Ik1), breaker breaking capacity (Icu), and earth-fault loop impedance (Zs) disconnection checks."),
	secondaryActions: openMepSectionAction('electrical', localize('u3.mep.sc.openSec', "Open MEP Electrical")),
	run: async ctx => {
		const raw = asBag(await ctx.engineRequest('mep/electricalCableSize', {
			projectRoot: ctx.project!.root.fsPath,
			mode: 'project',
		}));
		const boards = asArray(raw.boards).map(asBag);
		const circuits = asArray(raw.circuits).map(asBag);
		const source = asBag(raw.shortCircuit);

		const maxIk3 = boards.reduce((mx, b) => Math.max(mx, num(b.ik3MaxKa) ?? 0), 0);
		const faultFailures = boards.filter(b => b.incomerBreakingOk === false).length
			+ circuits.filter(c => c.breakingOk === false || c.disconnectionOk === false || c.faultOk === false).length;

		const boardRows: DataPanelRow[] = boards.map(b => ({
			id: str(b.id),
			story: str(b.story),
			incomer: `${str(b.incomerType, 'MCCB')} ${str(b.incomerRating)} A`,
			ik3MaxKa: num(b.ik3MaxKa) ?? 0,
			ik1MinKa: num(b.ik1MinKa) ?? 0,
			zsOhm: num(b.zsOhm) ?? 0,
			status: b.incomerBreakingOk === false ? 'Fail' : 'Pass',
		}));

		const cktRows: DataPanelRow[] = circuits.map(c => ({
			board: str(c.board),
			id: str(c.id),
			device: `${str(c.deviceType, 'MCB')} ${str(c.curve)}${str(c.rating)}A`,
			breakingCapacityKa: num(c.breakingCapacityKa) ?? 0,
			endZsOhm: num(c.endZsOhm) ?? 0,
			zsMaxOhm: num(c.zsMaxOhm) ?? 0,
			breakingOk: c.breakingOk ? 'Pass' : 'Fail',
			disconnectionOk: c.disconnectionOk ? 'Pass' : 'Fail',
			note: str(c.note, '–'),
		}));

		const sourceRows: DataPanelRow[] = Object.entries(source).map(([k, v]) => ({
			property: k,
			value: formatScalar(v),
		}));

		return {
			metrics: [
				{ label: localize('u3.mep.sc.mMaxIk3', "Max Board Ik3"), value: `${maxIk3.toFixed(2)} kA` },
				{ label: localize('u3.mep.sc.mBoards', "Boards Checked"), value: String(boardRows.length) },
				{ label: localize('u3.mep.sc.mFails', "Fault Failures"), value: String(faultFailures), tone: faultFailures ? 'fail' : 'ok' },
			],
			tables: [
				{
					id: 'boards',
					title: localize('u3.mep.sc.boardsTab', "Board Fault Levels"),
					columns: [
						{ key: 'id', title: localize('u3.mep.sc.colBoard', "Board") },
						{ key: 'story', title: localize('u3.mep.sc.colStory', "Story") },
						{ key: 'incomer', title: localize('u3.mep.sc.colIncomer', "Incomer") },
						{ key: 'ik3MaxKa', title: localize('u3.mep.sc.colIk3', "Ik3 Max [kA]"), type: 'number', align: 'right' },
						{ key: 'ik1MinKa', title: localize('u3.mep.sc.colIk1', "Ik1 Min [kA]"), type: 'number', align: 'right' },
						{ key: 'zsOhm', title: localize('u3.mep.sc.colZs', "Zs [Ω]"), type: 'number', align: 'right' },
						{ key: 'status', title: localize('u3.mep.sc.colBStatus', "Breaking"), type: 'status' },
					],
					rows: boardRows,
				},
				{
					id: 'circuits',
					title: localize('u3.mep.sc.circuitsTab', "Circuit Protection & Zs"),
					columns: [
						{ key: 'board', title: localize('u3.mep.sc.colCBoard', "Board") },
						{ key: 'id', title: localize('u3.mep.sc.colCId', "Circuit") },
						{ key: 'device', title: localize('u3.mep.sc.colDevice', "Device") },
						{ key: 'breakingCapacityKa', title: localize('u3.mep.sc.colIcu', "Icu [kA]"), type: 'number', align: 'right' },
						{ key: 'endZsOhm', title: localize('u3.mep.sc.colEndZs', "End Zs [Ω]"), type: 'number', align: 'right' },
						{ key: 'zsMaxOhm', title: localize('u3.mep.sc.colMaxZs', "Max Zs [Ω]"), type: 'number', align: 'right' },
						{ key: 'breakingOk', title: localize('u3.mep.sc.colBrkOk', "Breaking"), type: 'status' },
						{ key: 'disconnectionOk', title: localize('u3.mep.sc.colDiscOk', "Disconnection"), type: 'status' },
						{ key: 'note', title: localize('u3.mep.sc.colNote', "Note") },
					],
					rows: cktRows,
				},
				{
					id: 'source',
					title: localize('u3.mep.sc.sourceTab', "Transformer Source"),
					columns: [
						{ key: 'property', title: localize('u3.mep.sc.colSrcProp', "Property") },
						{ key: 'value', title: localize('u3.mep.sc.colSrcVal', "Value") },
					],
					rows: sourceRows,
				},
			],
			notes: asStrings(raw.notes),
			problems: asStrings(raw.problems),
		};
	},
});

registerMepPanel({
	id: 'saengine.mep.electrical.lighting',
	title: localize('u3.mep.light.title', "Interior Lighting Design"),
	part: 'mep',
	icon: Codicon.lightbulb,
	help: localize('u3.mep.light.help', "Computes lumen-method luminaire counts, even grid spacing, achieved illuminance [lx], lighting power density [W/m²] and lighting circuits."),
	fields: [
		{
			key: 'luminaireType',
			label: localize('u3.mep.light.lumType', "Luminaire"),
			type: 'select',
			defaultValue: 'ledPanel600',
			options: [
				{ value: 'ledPanel600', label: localize('u3.mep.light.panel600', "LED Panel 600×600") },
				{ value: 'ledDownlight', label: localize('u3.mep.light.downlight', "LED Downlight") },
				{ value: 'ledBatten', label: localize('u3.mep.light.batten', "LED Batten") },
				{ value: 'highBay', label: localize('u3.mep.light.highBay', "LED High Bay") },
			],
		},
		{ key: 'maintenanceFactor', label: localize('u3.mep.light.mf', "Maintenance Factor"), type: 'number', defaultValue: 0.8, min: 0.4, max: 1, step: '0.05' },
		{ key: 'workPlaneM', label: localize('u3.mep.light.wp', "Work Plane [m]"), type: 'number', defaultValue: 0.8, min: 0, max: 2, step: '0.05' },
		{
			key: 'reflectance',
			label: localize('u3.mep.light.ref', "Reflectances (C/W/F)"),
			type: 'select',
			defaultValue: '70/50/20',
			options: [
				{ value: '70/50/20', label: '70 / 50 / 20' },
				{ value: '50/30/10', label: '50 / 30 / 10' },
				{ value: '70/30/10', label: '70 / 30 / 10' },
				{ value: '30/30/10', label: '30 / 30 / 10' },
			],
		},
	],
	secondaryActions: openMepSectionAction('electrical', localize('u3.mep.light.openSec', "Open MEP Electrical")),
	run: async (ctx, values) => {
		const raw = asBag(await ctx.engineRequest('mep/electricalLighting', {
			projectRoot: ctx.project!.root.fsPath,
			luminaireType: String(values.luminaireType || 'ledPanel600'),
			maintenanceFactor: Number(values.maintenanceFactor) || 0.8,
			workPlaneM: Number(values.workPlaneM) || 0.8,
			reflectance: String(values.reflectance || '70/50/20'),
		}));
		const rooms = asArray(raw.rooms).map(asBag);
		const stories = asArray(raw.stories).map(asBag);
		const circuits = asArray(raw.circuits).map(asBag);

		const roomRows: DataPanelRow[] = rooms.map(r => {
			const target = num(r.targetLux) ?? 0;
			const achieved = num(r.achievedLux) ?? 0;
			return {
				story: str(r.story),
				label: str(r.label || r.room),
				use: str(r.use),
				area: num(r.area) ?? 0,
				targetLux: target,
				achievedLux: achieved,
				count: num(r.count) ?? 0,
				grid: `${str(r.nx, '1')}×${str(r.ny, '1')}`,
				lpd: num(r.lpd) ?? 0,
				status: achieved >= target - 1 ? 'Pass' : 'Warn',
			};
		});

		const storyRows: DataPanelRow[] = stories.map(s => ({
			story: str(s.story),
			area: num(s.area) ?? 0,
			count: num(s.count) ?? 0,
			kw: num(s.kw) ?? 0,
			lpd: num(s.lpd) ?? 0,
			circuits: num(s.circuits) ?? 0,
		}));

		const cktRows: DataPanelRow[] = circuits.map(c => ({
			id: str(c.id),
			story: str(c.story),
			luminaireCount: asArray(c.luminaires).length,
			watts: num(c.watts) ?? 0,
			amps: num(c.amps) ?? 0,
			mcbAmps: num(c.mcbAmps) ?? 0,
		}));

		return {
			metrics: [
				{ label: localize('u3.mep.light.mLum', "Luminaires"), value: String(raw.luminaireCount ?? 0), tone: (num(raw.luminaireCount) ?? 0) > 0 ? 'ok' : 'warn' },
				{ label: localize('u3.mep.light.mKw', "Total Power"), value: `${str(raw.totalKw, '0')} kW` },
				{ label: localize('u3.mep.light.mRooms', "Rooms"), value: String(roomRows.length) },
				{ label: localize('u3.mep.light.mCircuits', "Circuits"), value: String(cktRows.length) },
			],
			tables: [
				{
					id: 'rooms',
					title: localize('u3.mep.light.roomsTab', "Room Lighting Design"),
					columns: [
						{ key: 'story', title: localize('u3.mep.light.colStory', "Story") },
						{ key: 'label', title: localize('u3.mep.light.colRoom', "Room") },
						{ key: 'use', title: localize('u3.mep.light.colUse', "Use") },
						{ key: 'area', title: localize('u3.mep.light.colArea', "Area [m²]"), type: 'number', align: 'right' },
						{ key: 'targetLux', title: localize('u3.mep.light.colTarget', "Target [lx]"), type: 'number', align: 'right' },
						{ key: 'achievedLux', title: localize('u3.mep.light.colAchieved', "Achieved [lx]"), type: 'number', align: 'right' },
						{ key: 'count', title: localize('u3.mep.light.colCount', "Qty"), type: 'number', align: 'right' },
						{ key: 'grid', title: localize('u3.mep.light.colGrid', "Grid") },
						{ key: 'lpd', title: localize('u3.mep.light.colLpd', "LPD [W/m²]"), type: 'number', align: 'right' },
						{ key: 'status', title: localize('u3.mep.light.colStatus', "Check"), type: 'status' },
					],
					rows: roomRows,
				},
				{
					id: 'stories',
					title: localize('u3.mep.light.storiesTab', "Story Summary"),
					columns: [
						{ key: 'story', title: localize('u3.mep.light.colSStory', "Story") },
						{ key: 'area', title: localize('u3.mep.light.colSArea', "Area [m²]"), type: 'number', align: 'right' },
						{ key: 'count', title: localize('u3.mep.light.colSQty', "Luminaires"), type: 'number', align: 'right' },
						{ key: 'kw', title: localize('u3.mep.light.colSKw', "Power [kW]"), type: 'number', align: 'right' },
						{ key: 'lpd', title: localize('u3.mep.light.colSLpd', "LPD [W/m²]"), type: 'number', align: 'right' },
						{ key: 'circuits', title: localize('u3.mep.light.colSCkt', "Circuits"), type: 'number', align: 'right' },
					],
					rows: storyRows,
				},
				{
					id: 'circuits',
					title: localize('u3.mep.light.circuitsTab', "Lighting Circuits"),
					columns: [
						{ key: 'id', title: localize('u3.mep.light.colCId', "Circuit") },
						{ key: 'story', title: localize('u3.mep.light.colCStory', "Story") },
						{ key: 'luminaireCount', title: localize('u3.mep.light.colCLum', "Luminaires"), type: 'number', align: 'right' },
						{ key: 'watts', title: localize('u3.mep.light.colCWatts', "Load [W]"), type: 'number', align: 'right' },
						{ key: 'amps', title: localize('u3.mep.light.colCAmps', "Current [A]"), type: 'number', align: 'right' },
						{ key: 'mcbAmps', title: localize('u3.mep.light.colCMcb', "MCB [A]"), type: 'number', align: 'right' },
					],
					rows: cktRows,
				},
			],
			notes: asStrings(raw.notes),
			problems: asStrings(raw.problems),
		};
	},
});

registerMepPanel({
	id: 'saengine.mep.electrical.uses',
	title: localize('u3.mep.elecUses.title', "Electrical Load Density Table"),
	part: 'mep',
	requiresProject: false,
	icon: Codicon.book,
	help: localize('u3.mep.elecUses.help', "Lists code-pack minimum electrical load densities [W/m²] for non-air-conditioned and air-conditioned occupancies."),
	secondaryActions: openMepSectionAction('electrical', localize('u3.mep.elecUses.openSec', "Open MEP Electrical")),
	run: async ctx => {
		const raw = asBag(await ctx.engineRequest('mep/electricalUses', {}));
		const rows: DataPanelRow[] = asArray(raw.uses).map(asBag).map(u => ({
			label: str(u.label),
			nonAc: num(u.nonAc) ?? '–',
			ac: num(u.ac) ?? '–',
			source: str(u.source, '–'),
		}));
		return {
			metrics: [
				{ label: localize('u3.mep.elecUses.mCount', "Occupancy Categories"), value: String(rows.length) },
			],
			tables: [{
				id: 'uses',
				title: localize('u3.mep.elecUses.tab', "Minimum Electrical Load Densities"),
				columns: [
					{ key: 'label', title: localize('u3.mep.elecUses.colLabel', "Occupancy") },
					{ key: 'nonAc', title: localize('u3.mep.elecUses.colNonAc', "Non-A/C [W/m²]"), type: 'number', align: 'right' },
					{ key: 'ac', title: localize('u3.mep.elecUses.colAc', "A/C [W/m²]"), type: 'number', align: 'right' },
					{ key: 'source', title: localize('u3.mep.elecUses.colSource', "Reference") },
				],
				rows,
			}],
		};
	},
});

registerMepPanel({
	id: 'saengine.mep.electrical.demand',
	title: localize('u3.mep.elecDem.title', "Electrical Demand Schedule & Plant Rooms"),
	part: 'mep',
	icon: Codicon.graph,
	help: localize('u3.mep.elecDem.help', "Summarizes connected load, diversified maximum demand (kW / kVA), story demand breakdown, and substation/generator room checks."),
	secondaryActions: openMepSectionAction('electrical', localize('u3.mep.elecDem.openSec', "Open MEP Electrical")),
	run: async ctx => {
		const raw = asBag(await ctx.engineRequest('mep/electricalReport', {
			projectRoot: ctx.project!.root.fsPath,
		}));
		const demand = asBag(raw.demand);
		const stories = asArray(demand.stories).map(asBag);
		const rooms = asArray(raw.rooms).map(asBag);

		const storyRows: DataPanelRow[] = stories.map(s => ({
			story: str(s.story),
			use: str(s.useLabel || s.use, '–'),
			area: num(s.area) ?? 0,
			density: num(s.density) ?? 0,
			connected: num(s.connected) ?? 0,
			demand: num(s.demand) ?? 0,
			kva: num(s.kva) ?? 0,
		}));

		const roomRows: DataPanelRow[] = rooms.map(r => ({
			name: str(r.name),
			demand: num(r.demand) ?? '–',
			capacity: num(r.capacity) ?? '–',
			unit: str(r.unit, 'm²'),
			status: r.ok === false ? 'Fail' : 'Pass',
			note: str(r.note, '–'),
		}));

		const roomFails = roomRows.filter(r => r.status === 'Fail').length;
		return {
			metrics: [
				{ label: localize('u3.mep.elecDem.mConn', "Connected Load"), value: `${(num(demand.connected) ?? 0).toFixed(1)} kW` },
				{ label: localize('u3.mep.elecDem.mMax', "Maximum Demand"), value: `${(num(demand.maximumDemand) ?? 0).toFixed(1)} kW (${(num(demand.kva) ?? 0).toFixed(1)} kVA)` },
				{ label: localize('u3.mep.elecDem.mCurrent', "Line Current (400 V)"), value: `${(num(demand.current) ?? 0).toFixed(0)} A` },
				{ label: localize('u3.mep.elecDem.mRooms', "Room Check Fails"), value: String(roomFails), tone: roomFails ? 'fail' : 'ok' },
			],
			tables: [
				{
					id: 'stories',
					title: localize('u3.mep.elecDem.storiesTab', "Demand by Story"),
					columns: [
						{ key: 'story', title: localize('u3.mep.elecDem.colStory', "Story") },
						{ key: 'use', title: localize('u3.mep.elecDem.colUse', "Occupancy") },
						{ key: 'area', title: localize('u3.mep.elecDem.colArea', "Area [m²]"), type: 'number', align: 'right' },
						{ key: 'density', title: localize('u3.mep.elecDem.colDens', "Unit Load [W/m²]"), type: 'number', align: 'right' },
						{ key: 'connected', title: localize('u3.mep.elecDem.colConn', "Connected [kW]"), type: 'number', align: 'right' },
						{ key: 'demand', title: localize('u3.mep.elecDem.colDem', "Demand [kW]"), type: 'number', align: 'right' },
						{ key: 'kva', title: localize('u3.mep.elecDem.colKva', "Demand [kVA]"), type: 'number', align: 'right' },
					],
					rows: storyRows,
				},
				{
					id: 'rooms',
					title: localize('u3.mep.elecDem.roomsTab', "Electrical Room Checks"),
					columns: [
						{ key: 'name', title: localize('u3.mep.elecDem.colRName', "Room Check") },
						{ key: 'demand', title: localize('u3.mep.elecDem.colRDem', "Required"), type: 'number', align: 'right' },
						{ key: 'capacity', title: localize('u3.mep.elecDem.colRCap', "Provided"), type: 'number', align: 'right' },
						{ key: 'unit', title: localize('u3.mep.elecDem.colRUnit', "Unit") },
						{ key: 'status', title: localize('u3.mep.elecDem.colRStatus', "Status"), type: 'status' },
						{ key: 'note', title: localize('u3.mep.elecDem.colRNote', "Note") },
					],
					rows: roomRows,
				},
			],
			notes: [...asStrings(raw.notes), ...asStrings(demand.notes)],
			problems: asStrings(raw.problems),
		};
	},
});

registerMepPanel({
	id: 'saengine.mep.electrical.supply',
	title: localize('u3.mep.elecSup.title', "Substation, Transformers, Generator & UPS"),
	part: 'mep',
	icon: Codicon.zap,
	help: localize('u3.mep.elecSup.help', "Evaluates substation transformer rating, standby diesel generator and fuel tank sizing, UPS capacity, and proposed heavy equipment."),
	secondaryActions: openMepSectionAction('electrical', localize('u3.mep.elecSup.openSec', "Open MEP Electrical")),
	run: async ctx => {
		const raw = asBag(await ctx.engineRequest('mep/electricalReport', {
			projectRoot: ctx.project!.root.fsPath,
		}));
		const supply = asBag(raw.supply);
		const tx = asBag(supply.transformers);
		const gen = asBag(supply.generator);
		const ups = asBag(supply.ups);
		const proposed = asArray(raw.equipment).map(asBag);

		const sourceRows: DataPanelRow[] = [
			...(Object.keys(tx).length ? [{
				source: localize('u3.mep.elecSup.tx', "Transformers"),
				required: num(tx.required) ?? '–',
				provided: num(tx.total) ?? '–',
				unit: 'kVA',
				note: `${str(tx.count, '0')} × ${str(tx.rating, '–')} kVA${tx.substationArea ? `; substation ${str(tx.substationArea)} m²` : ''}`,
			}] : []),
			...(Object.keys(gen).length && num(gen.kva) ? [{
				source: localize('u3.mep.elecSup.gen', "Standby Generator"),
				required: num(gen.required) ?? '–',
				provided: num(gen.kva) ?? '–',
				unit: 'kVA',
				note: `Fuel ${str(gen.fuel, '–')} L (${str(gen.fuelHours, '–')} h)${gen.roomArea ? `; room ${str(gen.roomArea)} m²` : ''}`,
			}] : []),
			...(Object.keys(ups).length && num(ups.kva) ? [{
				source: localize('u3.mep.elecSup.ups', "UPS & Battery"),
				required: num(ups.load) !== undefined ? Number((num(ups.load)! / 0.9).toFixed(1)) : '–',
				provided: num(ups.kva) ?? '–',
				unit: 'kVA',
				note: `${str(ups.autonomy, '15')} min autonomy; UPS ${str(ups.upsWeight, '–')} kN, battery ${str(ups.batteryWeight, '–')} kN`,
			}] : []),
		];

		const proposedRows: DataPanelRow[] = proposed.map(e => ({
			id: str(e.id),
			kind: str(e.kind),
			name: str(e.name, '–'),
			story: str(e.story, '–'),
			rating: num(e.rating) ?? '–',
			operatingWeight: num(e.operatingWeight) ?? 0,
			size: `${str(e.length, '–')}×${str(e.width, '–')} mm`,
		}));

		return {
			metrics: [
				{ label: localize('u3.mep.elecSup.mVolt', "Supply Voltage"), value: str(supply.voltage, '0.4kV') },
				{ label: localize('u3.mep.elecSup.mTx', "Transformers"), value: num(tx.count) ? `${str(tx.count)} × ${str(tx.rating)} kVA` : 'None' },
				{ label: localize('u3.mep.elecSup.mGen', "Generator"), value: num(gen.kva) ? `${str(gen.kva)} kVA` : 'None' },
				{ label: localize('u3.mep.elecSup.mUps', "UPS"), value: num(ups.kva) ? `${str(ups.kva)} kVA` : 'None' },
			],
			tables: [
				{
					id: 'sources',
					title: localize('u3.mep.elecSup.sourcesTab', "Power Supply Equipment Sizing"),
					columns: [
						{ key: 'source', title: localize('u3.mep.elecSup.colSource', "Source") },
						{ key: 'required', title: localize('u3.mep.elecSup.colReq', "Required"), type: 'number', align: 'right' },
						{ key: 'provided', title: localize('u3.mep.elecSup.colProv', "Provided"), type: 'number', align: 'right' },
						{ key: 'unit', title: localize('u3.mep.elecSup.colUnit', "Unit") },
						{ key: 'note', title: localize('u3.mep.elecSup.colNote', "Details") },
					],
					rows: sourceRows,
				},
				{
					id: 'proposed',
					title: localize('u3.mep.elecSup.propTab', "Proposed Equipment Loads"),
					columns: [
						{ key: 'id', title: localize('u3.mep.elecSup.colPId', "ID") },
						{ key: 'kind', title: localize('u3.mep.elecSup.colPKind', "Kind") },
						{ key: 'name', title: localize('u3.mep.elecSup.colPName', "Name") },
						{ key: 'story', title: localize('u3.mep.elecSup.colPStory', "Story") },
						{ key: 'rating', title: localize('u3.mep.elecSup.colPRating', "Rating"), type: 'number', align: 'right' },
						{ key: 'operatingWeight', title: localize('u3.mep.elecSup.colPWeight', "Weight [kN]"), type: 'number', align: 'right' },
						{ key: 'size', title: localize('u3.mep.elecSup.colPSize', "Footprint") },
					],
					rows: proposedRows,
				},
			],
			notes: asStrings(raw.notes),
			problems: asStrings(raw.problems),
		};
	},
});

registerMepPanel({
	id: 'saengine.mep.electrical.lightning',
	title: localize('u3.mep.elecLightn.title', "Lightning Protection & Earthing"),
	part: 'mep',
	icon: Codicon.shield,
	help: localize('u3.mep.elecLightn.help', "Evaluates lightning risk index, IEC/BNBC protection level, roof air terminals, structural down-conductor columns, and earthing resistance limits."),
	secondaryActions: openMepSectionAction('electrical', localize('u3.mep.elecLightn.openSec', "Open MEP Electrical")),
	run: async ctx => {
		const raw = asBag(await ctx.engineRequest('mep/electricalReport', {
			projectRoot: ctx.project!.root.fsPath,
		}));
		const ltg = asBag(raw.lightning);
		const risk = asBag(ltg.risk);
		const earth = asBag(ltg.earth);
		const downConductors = asArray(ltg.downConductors).map(asBag);
		const airTerminals = asArray(ltg.airTerminals);

		const dcRows: DataPanelRow[] = downConductors.map((dc, i) => {
			const cols = asStrings(dc.columns);
			return {
				id: str(dc.id || `DC${i + 1}`),
				column: cols[0] ?? str(dc.column, '–'),
				columns: cols.join(' -> ') || '–',
				foundation: str(dc.foundation, '–'),
				testBox: num(dc.testBox) ?? '–',
				conductor: str(dc.conductor, '–'),
			};
		});

		const summaryRows: DataPanelRow[] = Object.keys(ltg).length ? [
			{ parameter: localize('u3.mep.elecLightn.pLevel', "Protection Level"), value: str(ltg.level, '–') },
			{ parameter: localize('u3.mep.elecLightn.pDecision', "Risk Decision"), value: str(risk.decision, '–') },
			{ parameter: localize('u3.mep.elecLightn.pRisk', "Total Risk Index"), value: formatScalar(risk.total) },
			{ parameter: localize('u3.mep.elecLightn.pEarth', "Earthing Arrangement"), value: str(earth.arrangement || ltg.earthing, '–') },
			{ parameter: localize('u3.mep.elecLightn.pRes', "Max Earth Resistance"), value: num(earth.limit) !== undefined ? `${num(earth.limit)} Ω` : '–' },
			{ parameter: localize('u3.mep.elecLightn.pClear', "Separation Clearance"), value: num(earth.clearance) !== undefined ? `${num(earth.clearance)!.toFixed(2)} m` : '–' },
		] : [];

		return {
			metrics: [
				{ label: localize('u3.mep.elecLightn.mRisk', "Risk Index"), value: formatScalar(risk.total) },
				{ label: localize('u3.mep.elecLightn.mDecision', "Decision"), value: str(risk.decision, '–'), tone: risk.decision === 'required' ? 'warn' : 'ok' },
				{ label: localize('u3.mep.elecLightn.mDown', "Down Conductors"), value: String(dcRows.length) },
				{ label: localize('u3.mep.elecLightn.mAir', "Air Terminals"), value: String(airTerminals.length) },
			],
			tables: [
				{
					id: 'downConductors',
					title: localize('u3.mep.elecLightn.dcTab', "Down-Conductor Columns"),
					columns: [
						{ key: 'id', title: localize('u3.mep.elecLightn.colId', "ID") },
						{ key: 'column', title: localize('u3.mep.elecLightn.colBase', "Base Column") },
						{ key: 'columns', title: localize('u3.mep.elecLightn.colChain', "Continuous Stack") },
						{ key: 'foundation', title: localize('u3.mep.elecLightn.colFound', "Foundation Electrode") },
						{ key: 'testBox', title: localize('u3.mep.elecLightn.colTest', "Test Box [mm]"), type: 'number', align: 'right' },
						{ key: 'conductor', title: localize('u3.mep.elecLightn.colCond', "Conductor") },
					],
					rows: dcRows,
				},
				{
					id: 'summary',
					title: localize('u3.mep.elecLightn.sumTab', "Lightning & Earthing Parameters"),
					columns: [
						{ key: 'parameter', title: localize('u3.mep.elecLightn.colParam', "Parameter") },
						{ key: 'value', title: localize('u3.mep.elecLightn.colVal', "Value") },
					],
					rows: summaryRows,
				},
			],
			notes: [...asStrings(ltg.structuralNotes), ...asStrings(ltg.notes), ...asStrings(raw.notes)],
			problems: asStrings(raw.problems),
		};
	},
});

registerMepPanel({
	id: 'saengine.mep.electrical.risers',
	title: localize('u3.mep.elecRisers.title', "Electrical Risers & Cable Tray Crossings"),
	part: 'mep',
	icon: Codicon.arrowUp,
	help: localize('u3.mep.elecRisers.help', "Sizes rising mains and busbars, evaluates cable tray beam crossings and headroom, and lists required structural openings."),
	secondaryActions: openMepSectionAction('electrical', localize('u3.mep.elecRisers.openSec', "Open MEP Electrical")),
	run: async ctx => {
		const raw = asBag(await ctx.engineRequest('mep/electricalReport', {
			projectRoot: ctx.project!.root.fsPath,
		}));
		const risers = asArray(raw.risers).map(asBag);
		const trays = asArray(raw.trays).map(asBag);
		const openings = asArray(raw.openings);

		const riserRows: DataPanelRow[] = risers.map(r => {
			const w = num(r.width);
			const d = num(r.depth);
			const size = w !== undefined && d !== undefined ? `${Math.round(w)}×${Math.round(d)} mm` : '–';
			return {
				id: str(r.id),
				kind: str(r.kind, '–'),
				current: num(r.current) ?? 0,
				rating: num(r.rating) ?? '–',
				size,
				status: r.ok === false ? 'Fail' : 'Pass',
				note: asStrings(r.notes).join('; ') || '–',
			};
		});

		const trayRows: DataPanelRow[] = trays.map(t => {
			const below = t.passesBelow === true;
			const fits = t.fits !== false;
			return {
				tray: str(t.tray || t.id),
				beam: str(t.beam, '–'),
				passesBelow: below ? 'Yes' : 'No',
				fits: fits ? 'Yes' : 'No',
				status: below || fits ? 'Pass' : 'Fail',
			};
		});

		return {
			metrics: [
				{ label: localize('u3.mep.elecRisers.mRisers', "Risers"), value: String(riserRows.length) },
				{ label: localize('u3.mep.elecRisers.mTrays', "Tray Crossings"), value: String(trayRows.length) },
				{ label: localize('u3.mep.elecRisers.mOpen', "Missing Openings"), value: String(openings.length), tone: openings.length ? 'warn' : 'ok' },
			],
			tables: [
				{
					id: 'risers',
					title: localize('u3.mep.elecRisers.risersTab', "Electrical Risers"),
					columns: [
						{ key: 'id', title: localize('u3.mep.elecRisers.colId', "Riser") },
						{ key: 'kind', title: localize('u3.mep.elecRisers.colKind', "Kind") },
						{ key: 'current', title: localize('u3.mep.elecRisers.colCurr', "Current [A]"), type: 'number', align: 'right' },
						{ key: 'rating', title: localize('u3.mep.elecRisers.colRat', "Rating [A]"), type: 'number', align: 'right' },
						{ key: 'size', title: localize('u3.mep.elecRisers.colSize', "Dimensions") },
						{ key: 'status', title: localize('u3.mep.elecRisers.colStatus', "Status"), type: 'status' },
						{ key: 'note', title: localize('u3.mep.elecRisers.colNote', "Note") },
					],
					rows: riserRows,
				},
				{
					id: 'trays',
					title: localize('u3.mep.elecRisers.traysTab', "Cable Tray Beam Crossings"),
					columns: [
						{ key: 'tray', title: localize('u3.mep.elecRisers.colTTray', "Tray") },
						{ key: 'beam', title: localize('u3.mep.elecRisers.colTBeam', "Beam") },
						{ key: 'passesBelow', title: localize('u3.mep.elecRisers.colTBelow', "Passes Below") },
						{ key: 'fits', title: localize('u3.mep.elecRisers.colTFits', "Web Opening Fits") },
						{ key: 'status', title: localize('u3.mep.elecRisers.colTStatus', "Status"), type: 'status' },
					],
					rows: trayRows,
				},
			],
			notes: asStrings(raw.notes),
			problems: asStrings(raw.problems),
		};
	},
});
