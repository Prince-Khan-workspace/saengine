/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/
// @ts-check

/** What an engineer does in a window of SAEngine Soil, and of today's SAEngine, which has the same soil screens. */

import { byText, Page, sleep, until } from './cdp.mjs';

const EDITOR = `[...document.querySelectorAll('.saengine-soil-editor')].find(e => e.offsetParent)`;
const QUICK = `[...document.querySelectorAll('.quick-input-widget')].find(e => e.offsetParent)`;
const NOTES = `[...document.querySelectorAll('.notification-list-item')].map(e => e.innerText.replace(/\\s+/g, ' ').trim())`;

/** The settings the window needs to be driven: its own dialogs, as Windows' ones cannot be reached. */
export const SETTINGS = {
	'window.dialogStyle': 'custom',
	'files.simpleDialog.enable': true,
	'window.restoreWindows': 'none',
	// Asked for by hand in the update step; the check at start would put a message over the page.
	'saengine.update.checkOnStartup': false,
};

export class Workbench {

	/** @param {Page} page */
	constructor(page) {
		this.page = page;
	}

	/**
	 * Waits for the window of the program on `port`: one whose title names `project` when given.
	 * @param {number} port @param {string} [project] @param {number} [ms]
	 */
	static async open(port, project, ms = 120_000) {
		const page = await Page.open(port, /workbench\.html/, ms, project ? async p => (await p.js('document.title')).includes(project) : undefined);
		const window = new Workbench(page);
		await page.until(`!!document.querySelector('.monaco-workbench .part.statusbar')`, ms, 'the window to be drawn');
		return window;
	}

	/** A fixed page size: on a small screen the ribbon folds its groups away. */
	async fixedSize() {
		await this.page.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
		await sleep(700);
	}

	/** The question about diagnostics lies over the page until it is answered. */
	async answerQuestions() {
		if (await this.page.js(`!!(${byText('No Thanks')})`)) {
			await this.page.click(byText('No Thanks'));
		}
	}

	/** The parts the project window lists. @returns {Promise<string[]>} */
	parts() {
		return until(() => this.page.js(`(() => { const n = [...document.querySelectorAll('.sa-nav-part .sa-nav-name')].map(e => e.textContent); return n.length > 1 ? n : undefined; })()`), 60_000, 'the list of parts');
	}

	/** @param {string} name */
	openPart(name) {
		return this.page.click(`[...document.querySelectorAll('.sa-nav-part .sa-nav-name')].find(e => e.textContent === ${JSON.stringify(name)})`);
	}

	soilEditor(ms = 90_000) {
		return this.page.until(`!!(${EDITOR})?.innerText.includes('Report')`, ms, 'the soil report');
	}

	/** @returns {Promise<string>} */
	text() {
		return this.page.js(`(${EDITOR})?.innerText ?? ''`);
	}

	quickText() {
		return this.page.js(`(${QUICK})?.innerText ?? ''`);
	}

	/** Answers the quick input that is open. @param {string} text */
	async answer(text) {
		await this.page.js(`(() => { const i = (${QUICK}).querySelector('input'); i.focus(); i.select(); return true; })()`);
		await this.page.type(text);
		await sleep(600);
	}

	/** Gives the open folder or file question an answer. @param {string} path */
	async choosePath(path) {
		await until(async () => /[A-Za-z]:\\/.test(await this.page.js(`(${QUICK})?.querySelector('input')?.value ?? ''`)), 30_000, 'the question for a folder or file');
		await this.answer(path);
		await sleep(1000);
		await this.page.click(`[...(${QUICK}).querySelectorAll('.monaco-button')].find(e => /^(OK|Save)$/.test(e.textContent.trim()))`);
	}

	/** Runs a command by its name, as from the command palette. @param {string} name */
	async command(name) {
		await until(async () => {
			await this.page.js(`document.querySelector('.monaco-workbench').focus(), true`);
			await this.page.key('F1');
			await sleep(700);
			return this.page.js(`!!(${QUICK})`);
		}, 30_000, 'the command palette');
		await this.page.type(name);
		await until(async () => (await this.page.js(`(${QUICK})?.querySelector('.monaco-list-row')?.textContent ?? ''`)).includes(name), 20_000, `the command ${name}`);
		await this.page.key('Enter');
	}

	/**
	 * Lets the window read a list of releases from the test's own server. Its pages may reach only
	 * https addresses; that rule is lifted in this window alone, for the time of the test.
	 */
	async allowTestServer() {
		await this.page.send('Page.setBypassCSP', { enabled: true });
		await this.page.js('window.beforeReload = true');
		await this.command('Developer: Reload Window');
		await this.page.until(`!window.beforeReload && !!(${byText('New Project...')})`, 60_000, 'the start page after a reload');
	}

	/** Home page, New Project: a name, the default design code, a folder. @param {string} name @param {string} folder */
	async newProject(name, folder) {
		await this.page.click(byText('New Project...'), 1, 60_000);
		await until(async () => /Project name/.test(await this.quickText()), 20_000, 'the question for the name');
		await this.page.type(name);
		await this.page.key('Enter');
		// The list of design codes comes from the engine, which starts now.
		await until(async () => { const t = await this.quickText(); return /New Project/.test(t) && !/Project name/.test(t) && /\n.*\n/.test(t); }, 120_000, 'the list of design codes');
		await sleep(500);
		const codes = (await this.quickText()).split('\n').length;
		await this.page.key('Enter');
		await this.choosePath(folder.endsWith('\\') ? folder : `${folder}\\`);
		return codes;
	}

	/** @param {string} label @param {string} value */
	async field(label, value) {
		const input = `(${EDITOR}).querySelector('input[aria-label=${JSON.stringify(label)}]')`;
		await this.page.click(input);
		await this.page.js(`${input}.select(), true`);
		await this.page.type(value);
		await this.page.key('Tab');
	}

	/** One cell of the log sheet. @param {'strata' | 'samples'} sheet @param {number} row @param {number} column @param {string} value */
	async cell(sheet, row, column, value) {
		const cell = `[...(${EDITOR}).querySelector('.soil-grid[data-sheet=${sheet}] tbody').rows][${row}]?.querySelectorAll('td.soil-grid-cell')[${column}]`;
		await until(async () => {
			await this.page.click(cell);
			return this.page.js(`${cell}.classList.contains('active')`);
		}, 15_000, `cell ${row + 1}, ${column + 1} of the ${sheet} sheet`);
		await this.page.key('F2');
		await this.page.until(`document.activeElement.classList.contains('soil-grid-editor')`, 5000, 'the cell to be edited');
		if (await this.page.js(`document.activeElement.tagName === 'SELECT'`)) {
			await this.page.js(`(() => { const s = document.activeElement; s.value = ${JSON.stringify(value)}; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
		} else {
			await this.page.js('document.activeElement.select(), true');
			await this.page.type(value);
		}
		await this.page.key('Enter');
		await sleep(300);
	}

	/**
	 * Enters a borehole by hand, step by step: two layers and three SPT records.
	 * @param {{ depth: number, water: number }} borehole
	 */
	async addBorehole({ depth, water }) {
		await this.command('Add Borehole to the Soil Report');
		await this.page.until(`!!(${byText('Next: Strata')})`, 30_000, 'the entry screen');
		await sleep(500);
		await this.field('Termination depth (m)', String(depth));
		await this.field('Water table (m)', String(water));
		await this.page.click(byText('Next: Strata'));
		await sleep(700);
		// Top, bottom and soil type.
		await this.cell('strata', 0, 0, '0');
		await this.cell('strata', 0, 1, '4');
		await this.cell('strata', 1, 0, '4');
		await this.cell('strata', 1, 1, String(depth));
		await this.cell('strata', 1, 2, 'sand');
		await this.page.click(byText('Next: SPT and lab'));
		await sleep(700);
		for (const [row, [at, n1, n2]] of [[2, 3, 4], [6, 8, 10], [9, 12, 14]].entries()) {
			await this.cell('samples', row, 0, String(at));
			await this.cell('samples', row, 5, String(n1));
			await this.cell('samples', row, 6, String(n2));
		}
		await this.page.click(byText('Create Borehole'));
		await this.page.until(`!!(${byText('Edit Borehole')})`, 60_000, 'the log of the new borehole');
	}

	/** Changes the water table of the borehole that is shown. @param {number} depth */
	async setWaterTable(depth) {
		await this.page.click(byText('Log')).catch(() => { });
		await this.page.click(byText('Edit Borehole'), 1, 60_000);
		await this.page.until(`!!(${EDITOR}).querySelector('input[aria-label="Water table (m)"]')`, 20_000, 'the details of the borehole');
		await this.field('Water table (m)', String(depth));
		await this.page.click(byText('Save'));
		await this.page.until(`!!(${byText('Edit Borehole')})`, 60_000, 'the log of the borehole');
	}

	/** The Results view, once the engine has worked them out. @returns {Promise<string>} */
	async results() {
		await this.page.click(byText('Results'), 1, 60_000);
		await this.page.until(`!!(${EDITOR}).querySelector('.soil-tile-title') && /Site class/.test((${EDITOR}).innerText) && /Settlement/.test((${EDITOR}).innerText)`, 180_000, 'the results');
		await sleep(1000);
		return this.text();
	}

	/**
	 * The table of allowable bearing pressures in the Results view with `name` selected in the list:
	 * a borehole, or Report for the lowest of all. One text per row: Df, then a value for each width.
	 * @param {string} name @returns {Promise<string[]>}
	 */
	async bearingRows(name) {
		const item = `[...(${EDITOR}).querySelectorAll('.soil-list-item')].find(e => e.querySelector('.soil-list-name')?.textContent === ${JSON.stringify(name)})`;
		await this.page.click(item);
		await this.page.until(`${item}?.getAttribute('aria-selected') === 'true' && !!(${EDITOR}).querySelector('table.soil-bearing')`, 60_000, `the bearing table of ${name}`);
		// The letters behind a value say what governs it.
		return this.page.js(`[...(${EDITOR}).querySelector('table.soil-bearing').tBodies[0].rows].map(r => [...r.cells].map(c => (c.querySelector('span') ?? c).textContent.trim()).join(' '))`);
	}

	/** The Map view; what it says about itself. @returns {Promise<{ offline: boolean, note: string, boreholes: string[] }>} */
	async map() {
		await this.page.click(byText('Map'), 1, 60_000);
		await this.page.until(`!!(${EDITOR}).querySelector('.soil-map-view .soil-map-list')`, 60_000, 'the map');
		return this.mapState();
	}

	/** @returns {Promise<{ offline: boolean, note: string, boreholes: string[] }>} */
	mapState() {
		return this.page.js(`(() => { const v = (${EDITOR}).querySelector('.soil-map-view'); return { offline: v.classList.contains('offline'), note: v.querySelector('.soil-map-note')?.innerText ?? '', boreholes: [...v.querySelectorAll('.soil-map-list[role=listbox] .soil-map-item-id')].map(e => e.textContent) }; })()`);
	}

	/** Cuts this window off the network, or connects it again. @param {boolean} offline */
	async network(offline) {
		await this.page.send('Network.enable');
		await this.page.send('Network.emulateNetworkConditions', { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
	}

	/** @returns {Promise<string[]>} */
	notifications() {
		return this.page.js(NOTES);
	}

	/** Waits for a message of the program that matches. @param {RegExp} pattern @param {number} ms */
	notification(pattern, ms) {
		return until(async () => (await this.notifications()).find(n => pattern.test(n)), ms, `the message ${pattern}`);
	}
}
