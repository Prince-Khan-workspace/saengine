/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/
// @ts-check

/** Talks to an engine as the window does: JSON-RPC over the input and output of `python -m saengine.rpc`. */

import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

export class Engine {

	#id = 0;
	#waiting = new Map();
	#read = Buffer.alloc(0);
	errors = '';

	/** @param {string} python @param {NodeJS.ProcessEnv} [env] */
	constructor(python, env = process.env) {
		this.process = spawn(python, ['-u', '-m', 'saengine.rpc'], { env, windowsHide: true, cwd: path.dirname(python) });
		this.process.stderr.on('data', data => this.errors = (this.errors + data).slice(-8000));
		this.process.stdout.on('data', data => this.#receive(data));
		this.process.on('error', error => this.#ended(error.message));
		this.process.on('exit', code => this.#ended(`the engine ended with code ${code}`));
		this.process.stdin.on('error', () => { });
	}

	/** @param {Buffer} data */
	#receive(data) {
		this.#read = Buffer.concat([this.#read, data]);
		for (; ;) {
			const head = this.#read.indexOf('\r\n\r\n');
			const length = head < 0 ? undefined : /Content-Length: *(\d+)/i.exec(this.#read.toString('latin1', 0, head))?.[1];
			if (length === undefined || this.#read.length < head + 4 + Number(length)) {
				return;
			}
			const message = JSON.parse(this.#read.toString('utf8', head + 4, head + 4 + Number(length)));
			this.#read = this.#read.subarray(head + 4 + Number(length));
			this.#waiting.get(message.id)?.(message);
			this.#waiting.delete(message.id);
		}
	}

	/** @param {string} why */
	#ended(why) {
		for (const answer of this.#waiting.values()) {
			answer({ error: { message: `${why}. ${this.errors.trim().split('\n').at(-1) ?? ''}` } });
		}
		this.#waiting.clear();
		this.gone = why;
	}

	/** @param {string} method @param {object} params @param {number} [ms] @returns {Promise<any>} */
	async ask(method, params, ms = 300_000) {
		if (this.gone) {
			throw new Error(this.gone);
		}
		const message = await new Promise((resolve, reject) => {
			const id = ++this.#id;
			const timer = setTimeout(() => reject(new Error(`${method} was not answered in ${ms / 1000} s`)), ms);
			this.#waiting.set(id, (/** @type {any} */ m) => {
				clearTimeout(timer);
				resolve(m);
			});
			const body = Buffer.from(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
			this.process.stdin.write(`Content-Length: ${body.length}\r\n\r\n`);
			this.process.stdin.write(body);
		});
		if (message.error) {
			throw Object.assign(new Error(message.error.message), { data: message.error.data });
		}
		return message.result;
	}

	stop() {
		this.process.kill();
	}
}

/**
 * What an engine works out from the soil report of a project: the page's results, the same
 * questions for one footing, and the panels' analysis. The project's own path is left out.
 * @param {string} python @param {string} root @param {NodeJS.ProcessEnv} [env]
 */
export async function soilAnswers(python, root, env) {
	const read = (/** @type {string[]} */ ...name) => readFileSync(path.join(root, ...name), 'utf8');
	const soilText = read('01 Soil Report', 'soil-report.json');
	const project = { soilText, settingsText: read('02 Project Settings', 'project-settings.json'), projectRoot: root };
	const borehole = JSON.parse(soilText).boreholes[0].id;
	const engine = new Engine(python, env);
	try {
		/** @type {Record<string, any>} */
		const answers = {};
		for (const [method, params] of /** @type {[string, object][]} */ ([
			['soil/report', project],
			['soil/allowableBearing', { ...project, x: 0, y: 0, foundingLevel: -2000, b: 2000, l: 2000 }],
			['soil/settlement', { soilText, borehole, b: 2000, l: 2000, df: 2000, q: 150 }],
			['soil/siteResponse', { ...project, syntheticCount: 2 }],
			['soil/location', project],
			['soil/analysis', { projectRoot: root }],
			['soil/plotPlanning', { projectRoot: root }],
		])) {
			const text = JSON.stringify(await engine.ask(method, params));
			answers[method] = JSON.parse(text.replaceAll(JSON.stringify(root).slice(1, -1), '<project>'));
		}
		return answers;
	} finally {
		engine.stop();
	}
}

/**
 * Where two answers differ. Numbers may differ in the last digits: two processors round some
 * matrix products differently.
 * @param {any} a @param {any} b @param {string} [at] @param {string[]} [found] @returns {string[]}
 */
export function differences(a, b, at = '', found = []) {
	if (typeof a === 'number' && typeof b === 'number') {
		if (Math.abs(a - b) > 1e-9 * Math.max(Math.abs(a), Math.abs(b), 1e-6)) {
			found.push(`${at}: ${a} and ${b}`);
		}
	} else if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
		for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
			differences(a[key], b[key], `${at}/${key}`, found);
		}
	} else if (a !== b) {
		found.push(`${at}: ${JSON.stringify(a)?.slice(0, 120)} and ${JSON.stringify(b)?.slice(0, 120)}`);
	}
	return found;
}
