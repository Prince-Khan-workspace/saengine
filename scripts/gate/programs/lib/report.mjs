/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/
// @ts-check

/** The result of the gate as Markdown, for the summary of the run. */

/**
 * @typedef {{ program: string, version: string, setup?: number, installed: number, files: number, seconds?: number }} SetupFigure
 * @typedef {{ program: string, version: string, run: number, seconds: number, processes: number, workingSet: number, privateBytes: number }} RunFigure
 * @typedef {{ setups: SetupFigure[], runs: RunFigure[], notes: string[] }} Figures
 */

const MB = (/** @type {number | undefined} */ bytes) => bytes === undefined ? '-' : `${Math.round(bytes / 1e6)} MB`;
const cell = (/** @type {string} */ text) => text.replace(/\s+/g, ' ').replace(/\|/g, '\\|').slice(0, 600);

/**
 * @param {{ results: { group: string, name: string, result: string, seconds: number, detail: string }[], figures: Figures, real: boolean, newVersion: string }} run
 */
export function summary({ results, figures, real, newVersion }) {
	const count = (/** @type {string} */ result) => results.filter(r => r.result === result).length;
	const lines = [
		`## Gate test of the programs: ${count('fail') ? `${count('fail')} failed` : count('skip') ? `incomplete, ${count('skip')} skipped` : 'passed'}`, '',
		`${count('pass')} passed, ${count('fail')} failed, ${count('skip')} skipped.${real ? '' : ' **No setup was run: unpacked builds stood in for the installed programs.**'}`, '',
		'| | Step | Time | Detail |', '| --- | --- | ---: | --- |',
		...results.map(r => `| ${{ pass: 'pass', fail: '**FAIL**', skip: 'skipped' }[r.result]} | ${cell(`${r.group}: ${r.name}`)} | ${r.seconds} s | ${cell(r.detail)} |`), '',
	];
	if (figures.setups.length) {
		lines.push('### Size', '', '| Program | Version | Setup | Installed | Files | Install time |', '| --- | --- | ---: | ---: | ---: | ---: |',
			...figures.setups.map(s => `| ${s.program} | ${s.version} | ${MB(s.setup)} | ${MB(s.installed)} | ${s.files} | ${s.seconds === undefined ? '-' : `${s.seconds.toFixed(0)} s`} |`), '');
	}
	if (figures.runs.length) {
		const names = [...new Set(figures.runs.map(r => r.program))];
		const row = (/** @type {string} */ name) => {
			const runs = figures.runs.filter(r => r.program === name);
			const each = (/** @type {(r: RunFigure) => string} */ text) => runs.map(text).join(' / ');
			return `| ${name} ${runs[0].version} | ${each(r => r.seconds.toFixed(1))} | ${each(r => String(Math.round(r.privateBytes / 1e6)))} | ${each(r => String(Math.round(r.workingSet / 1e6)))} | ${each(r => String(r.processes))} |`;
		};
		lines.push('### Start and memory, a copy of Sample Frame open, three runs', '',
			'| Program | Start [s] | Private bytes [MB] | Working set [MB] | Processes |', '| --- | ---: | ---: | ---: | ---: |', ...names.map(row), '',
			'Start: from starting the program until the project is on the page (Soil and SAEngine: the list of parts and the first page with content; Hub: the tiles). Memory: the sum over every process that runs from the program\'s folder, engine and store included, 30 s later (for the Hub also after the states of the parts were read). The working set counts memory shared by its processes more than once. 1 MB = 1,000,000 bytes.', '');
	}
	lines.push('### What the update proves', '',
		`The newer setup (${newVersion}) is the same build with a higher version stamp. It proves that the check finds it and passes over drafts, setups without a hash and those of other programs; that a wrong SHA-256 is refused; that the setup starts from the program; and that it replaces an installed version and keeps projects and settings. It does not prove a change between two different builds: files that are new, moved or gone, or a changed project format. The setups ran silently: the pages of the setup, and Windows' warning about an unsigned one, were not seen.`, '');
	return `${lines.join('\n')}\n`;
}
