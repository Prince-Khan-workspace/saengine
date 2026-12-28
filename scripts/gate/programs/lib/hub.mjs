/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/
// @ts-check

/** What an engineer does in the window of SAEngine Hub. */

import { byText, Page, sleep, until } from './cdp.mjs';

const tile = (/** @type {string} */ id) => `document.querySelector('button.tile[data-app=${id}]')`;

export class HubWindow {

	/** @param {Page} page */
	constructor(page) {
		this.page = page;
	}

	/** @param {number} port */
	static async open(port, ms = 90_000) {
		const page = await Page.open(port, /ui\/index\.html/, ms);
		await page.until(`!!window.hub && document.getElementById('main')?.innerText.length > 20`, ms, 'the page of the Hub');
		return new HubWindow(page);
	}

	/** @returns {Promise<any>} */
	state() {
		return this.page.js('window.hub.state()');
	}

	/**
	 * A program's tile: `kind` is where it opens, `text` the state of its part, and `mark` what kind
	 * of state that is (tileState of the Hub's ui/view.js): `bad` for a part that fails or cannot be read.
	 * @param {string} id @returns {Promise<{ kind: string, text: string, mark: string, tag: string }>}
	 */
	tile(id) {
		return this.page.js(`(() => { const e = ${tile(id)}; return e && { kind: ['own', 'inside', 'missing'].find(k => e.classList.contains(k)), text: e.querySelector('.state')?.innerText.trim() ?? '', mark: ['done', 'part', 'none', 'warn', 'bad'].find(k => e.querySelector('.state')?.classList.contains(k)) ?? '', tag: e.querySelector('.tag')?.textContent ?? '' }; })()`);
	}

	/** @param {string} id */
	clickTile(id) {
		return this.page.click(tile(id));
	}

	/** Waits until the parts' states of the current project have been read and are on the tiles. */
	statuses(ms = 180_000) {
		return this.page.until(`[...document.querySelectorAll('.tile .state')].filter(e => e.innerText.trim()).length > 5`, ms, 'the states on the tiles');
	}

	dialog() {
		return this.page.js(`(() => { const d = document.getElementById('dialog'); return d?.open ? d.innerText : ''; })()`);
	}

	/** The New project form, as filled in by hand. @param {string} name @returns {Promise<string>} what the dialog says at the end */
	async newProject(name) {
		await this.page.click(`document.querySelector('[data-key="nav-Projects"]')`);
		await this.page.click(byText('New project'));
		await this.page.until(`document.getElementById('dialog').open`, 10_000, 'the New project form');
		await this.page.js(`(() => { for (const [k, v] of Object.entries({ name: ${JSON.stringify(name)}, gridsX: '3x6000', gridsY: '2x5000', location: 'dhaka', occupancy: 'residential' })) { document.querySelector('#dialog [name=' + k + ']').value = v; } return true; })()`);
		await this.page.click(byText('Create project'));
		return until(async () => {
			const text = await this.dialog();
			const error = await this.page.js(`document.querySelector('#dialog .error')?.textContent ?? ''`);
			if (error) {
				return `error: ${error}`;
			}
			return /is ready/.test(text) ? text : '';
		}, 240_000, 'the new project');
	}

	async closeDialog() {
		await this.page.js(`(document.getElementById('dialog').open && document.getElementById('dialog').close(), true)`);
		await sleep(300);
		// The page with the tiles is the first one.
		await this.page.click(`document.querySelector('#nav button')`);
	}

	async settings() {
		await this.page.click(`document.querySelector('[data-key="nav-Settings"]')`);
		await sleep(400);
	}

	/** @returns {Promise<string>} */
	text() {
		return this.page.js(`document.body.innerText`);
	}
}
