/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/
// @ts-check

/**
 * A stand-in for installed programs, to try the steps on a developer's computer where no setup may
 * run: unpacked builds in a folder that takes the place of the user's own.
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { sleep } from './cdp.mjs';

/** @param {string} home a folder with AppData/Local/Programs/<program> */
export function localEnvironment(home) {
	for (const folder of ['AppData/Local', 'AppData/Roaming', 'Documents', 'Temp']) {
		mkdirSync(path.join(home, folder), { recursive: true });
	}
	return {
		...process.env,
		USERPROFILE: home,
		LOCALAPPDATA: path.join(home, 'AppData', 'Local'),
		APPDATA: path.join(home, 'AppData', 'Roaming'),
		TEMP: path.join(home, 'Temp'),
		TMP: path.join(home, 'Temp'),
	};
}

/**
 * Code - OSS writes its link protocol to the registry and its recent projects to the taskbar at
 * every start. In a stand-in copy those calls are turned into harmless ones: they would replace
 * those of the copy the developer uses.
 * @param {string} folder
 */
export function keepOutOfWindows(folder) {
	const out = path.join(folder, 'resources', 'app', 'out');
	// The main process is in mainImpl.js, in older builds in main.js.
	const file = ['mainImpl.js', 'main.js'].map(name => path.join(out, name)).find(existsSync) ?? out;
	if (file === out) {
		throw new Error(`${out} has no main.js: is this an unpacked build?`);
	}
	const code = readFileSync(file, 'utf8');
	const changed = code.replace(/\.(setAsDefaultProtocolClient|setJumpList|addRecentDocument|clearRecentDocuments)\(/g, '.getName(');
	if (/setAsDefaultProtocolClient\(/.test(changed) || changed === code && !code.includes('.getName(')) {
		throw new Error(`${file} could not be changed`);
	}
	if (changed !== code) {
		writeFileSync(file, changed);
	}
}

/**
 * Takes the place of the setups: "installing" moves an unpacked build from <home>/stock into place,
 * and "uninstalling" moves it back, which Windows refuses while a process runs from the folder.
 * Like the real ones it first ends the python.exe processes of the program.
 */
export class LocalSetups {

	real = false;
	/** There is no log without a setup. */
	said = '';

	/** @param {string} home */
	constructor(home) {
		this.stock = path.join(home, 'stock');
		mkdirSync(this.stock, { recursive: true });
	}

	/** @param {import('./windows.mjs').Program} program */
	async #stopPython(program) {
		for (const p of (await program.processes()).filter(p => p.name.toLowerCase() === 'python.exe')) {
			try {
				process.kill(p.pid);
			} catch {
				// Ended meanwhile.
			}
		}
		await sleep(1000);
	}

	/** @param {import('./windows.mjs').Program} program */
	async install(program) {
		const started = Date.now();
		if (!program.installed) {
			const from = path.join(this.stock, program.name);
			if (!existsSync(from)) {
				throw new Error(`there is no unpacked ${program.name} in ${this.stock}`);
			}
			mkdirSync(path.dirname(program.folder), { recursive: true });
			renameSync(from, program.folder);
			// What the test changes is put back at the start, as an earlier run may not have ended.
			const original = `${program.productFile}.before-gate`;
			if (existsSync(original)) {
				copyFileSync(original, program.productFile);
			} else {
				copyFileSync(program.productFile, original);
			}
		}
		if (program.id !== 'hub') {
			keepOutOfWindows(program.folder);
		}
		return (Date.now() - started) / 1000;
	}

	/** Only the version stamp changes. @param {import('./windows.mjs').Program} program @param {string} _file @param {string} version */
	async update(program, _file, version) {
		const started = Date.now();
		await this.#stopPython(program);
		const product = program.product;
		product['saengineVersion' in product ? 'saengineVersion' : 'version'] = version;
		writeFileSync(program.productFile, JSON.stringify(product, undefined, '\t'));
		return (Date.now() - started) / 1000;
	}

	/** @param {import('./windows.mjs').Program} program */
	async uninstall(program) {
		const started = Date.now();
		await this.#stopPython(program);
		renameSync(program.folder, path.join(this.stock, program.name));
		return (Date.now() - started) / 1000;
	}
}
