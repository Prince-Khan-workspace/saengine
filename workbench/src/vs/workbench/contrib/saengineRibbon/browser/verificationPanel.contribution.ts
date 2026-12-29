/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '../../../../base/common/codicons.js';
import { localize } from '../../../../nls.js';
import { DataPanelRow } from '../../saengineProject/browser/engineDataPanelRegistry.js';
import { asArray, asBag, asStrings, num, parseList, registerPanelCommand, str } from '../../saengineProject/browser/dataPanelTools.js';

registerPanelCommand({
	id: 'saengine.manage.verificationManual',
	title: localize('u3.verify.title', "Verification Manual (PDF)"),
	part: 'fem',
	icon: Codicon.filePdf,
	requiresProject: false,
	autoRun: false,
	runLabel: localize('u3.verify.run', "Run Verification Pack"),
	help: localize('u3.verify.help', "Runs SAEngine closed-form and reference benchmarks, compares computed quantities against reference tolerances, and renders the Typst Verification Manual PDF."),
	fields: [
		{
			key: 'scope',
			label: localize('u3.verify.scope', "Benchmark Scope"),
			type: 'select',
			defaultValue: 'fast',
			options: [
				{ value: 'fast', label: localize('u3.verify.fast', "Fast cases only") },
				{ value: 'all', label: localize('u3.verify.all', "All cases (includes full FE models)") },
				{ value: 'selected', label: localize('u3.verify.selected', "Selected case IDs") },
			],
		},
		{
			key: 'caseIds',
			label: localize('u3.verify.caseIds', "Case IDs (comma-separated)"),
			type: 'text',
			defaultValue: '',
			placeholder: 'e.g. A1, D1',
			visibleWhen: values => values.scope === 'selected',
		},
		{ key: 'pdf', label: localize('u3.verify.pdf', "Generate Verification Manual PDF"), type: 'checkbox', defaultValue: true },
		{ key: 'outDir', label: localize('u3.verify.outDir', "Output Folder (blank = temp folder)"), type: 'folder', defaultValue: '' },
	],
	loadInitial: async () => {
		return undefined;
	},
	run: async (ctx, values) => {
		const scope = String(values.scope || 'fast');
		const ids = scope === 'selected' ? parseList(String(values.caseIds || '')) : undefined;
		const defaultOut = !String(values.outDir || '').trim() && ctx.project
			? `${ctx.project.root.fsPath}/11 Exports/Verification`
			: (String(values.outDir || '').trim() || undefined);
		const raw = asBag(await ctx.engineRequest('verification/run', {
			outDir: defaultOut,
			ids: ids?.length ? ids : undefined,
			fastOnly: scope === 'fast',
			pdf: Boolean(values.pdf),
		}));
		const summary = asBag(raw.summary);
		const cases = asArray(raw.cases).map(asBag);
		const caseRows: DataPanelRow[] = cases.map(c => ({
			id: str(c.id),
			title: str(c.title),
			category: str(c.category),
			quantities: asArray(c.quantities).length,
			seconds: num(c.seconds) ?? 0,
			status: c.error ? 'Error' : (c.pass ? 'Pass' : 'Fail'),
			error: str(c.error),
		}));
		const qtyRows: DataPanelRow[] = cases.flatMap(c =>
			asArray(c.quantities).map(asBag).map(q => ({
				caseId: str(c.id),
				name: str(q.name),
				unit: str(q.unit),
				reference: num(q.reference) ?? str(q.reference),
				saengine: num(q.saengine) ?? str(q.saengine),
				ratio: num(q.ratio) ?? '–',
				tolerance: num(q.tolerance) ?? '–',
				status: q.pass ? 'Pass' : 'Fail',
			}))
		);
		const outputFiles = [];
		if (typeof raw.pdfPath === 'string' && raw.pdfPath) {
			outputFiles.push({ label: localize('u3.verify.openPdf', "Open Verification Manual PDF"), path: raw.pdfPath });
		}
		if (typeof raw.jsonPath === 'string' && raw.jsonPath) {
			outputFiles.push({ label: localize('u3.verify.openJson', "Open verification.json"), path: raw.jsonPath });
		}
		const failed = num(summary.failed) ?? 0;
		const total = num(summary.cases) ?? cases.length;
		const passed = num(summary.passed) ?? 0;
		return {
			metrics: [
				{ label: localize('u3.verify.totalCases', "Cases"), value: String(total) },
				{ label: localize('u3.verify.passedCases', "Passed"), value: String(passed), tone: passed > 0 ? 'ok' : 'neutral' },
				{ label: localize('u3.verify.failedCases', "Failed"), value: String(failed), tone: failed ? 'fail' : 'ok' },
			],
			tables: [
				{
					id: 'cases',
					title: localize('u3.verify.casesTab', "Benchmark Cases"),
					columns: [
						{ key: 'id', title: localize('u3.col.id', "ID") },
						{ key: 'title', title: localize('u3.col.title', "Title") },
						{ key: 'category', title: localize('u3.col.category', "Category") },
						{ key: 'quantities', title: localize('u3.col.checks', "Checks"), type: 'number', align: 'right' },
						{ key: 'seconds', title: localize('u3.col.seconds', "Time [s]"), type: 'number', align: 'right' },
						{ key: 'status', title: localize('u3.col.result', "Result"), type: 'status' },
					],
					rows: caseRows,
				},
				{
					id: 'quantities',
					title: localize('u3.verify.qtyTab', "Compared Quantities"),
					columns: [
						{ key: 'caseId', title: localize('u3.col.case', "Case") },
						{ key: 'name', title: localize('u3.col.quantity', "Quantity") },
						{ key: 'unit', title: localize('u3.col.unit', "Unit") },
						{ key: 'reference', title: localize('u3.col.referenceVal', "Reference"), type: 'number', align: 'right' },
						{ key: 'saengine', title: localize('u3.col.saengineVal', "SAEngine"), type: 'number', align: 'right' },
						{ key: 'ratio', title: localize('u3.col.ratio', "Ratio"), type: 'number', align: 'right' },
						{ key: 'status', title: localize('u3.col.status', "Status"), type: 'status' },
					],
					rows: qtyRows,
				},
			],
			outputFiles,
			notes: asStrings(raw.warnings),
			problems: asStrings(raw.problems),
		};
	},
	secondaryActions: [{
		id: 'listCases',
		label: localize('u3.verify.listCases', "List Available Cases"),
		icon: Codicon.checklist,
		run: async ctx => {
			const res = asBag(await ctx.engineRequest('verification/cases', {}));
			const list = asArray(res.cases).map(c => `${str(asBag(c).id)}: ${str(asBag(c).title)}`);
			ctx.notificationService.info(localize('u3.verify.availableCases', "Verification cases ({0}): {1}", list.length, list.join(', ')));
		},
	}],
});
