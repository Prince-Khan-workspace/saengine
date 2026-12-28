/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/
// @ts-check

/** One page of a running Electron program over the Chrome DevTools Protocol, without npm packages. */

import { writeFileSync } from 'node:fs';

/** @param {number} ms */
export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Asks `condition` until it answers with something true; its answer. Errors count as "not yet",
 * and the last one is part of the message when the time is up.
 * @template T
 * @param {() => T | Promise<T>} condition
 * @param {number} ms
 * @param {string} what
 * @param {number} [every]
 * @returns {Promise<NonNullable<T>>}
 */
export async function until(condition, ms, what, every = 250) {
	const end = Date.now() + ms;
	let last = '';
	do {
		try {
			const answer = await condition();
			if (answer) {
				return answer;
			}
			last = '';
		} catch (error) {
			last = `: ${error instanceof Error ? error.message : error}`;
		}
		await sleep(every);
	} while (Date.now() < end);
	throw new Error(`waited ${ms / 1000} s for ${what}${last}`);
}

/** @param {number} port */
export async function targets(port) {
	const answer = await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(5000) });
	return /** @type {any[]} */ (await answer.json());
}

const KEYS = /** @type {Record<string, [string, number, string?]>} */ ({
	Enter: ['Enter', 13, '\r'], Escape: ['Escape', 27], Tab: ['Tab', 9], F1: ['F1', 112], F2: ['F2', 113], Delete: ['Delete', 46],
	s: ['KeyS', 83], a: ['KeyA', 65],
});

/** An expression that finds the last shown element whose text is exactly `text`. */
export const byText = (/** @type {string} */ text, selector = 'a,button,[role=button],[role=radio],[role=tab],.monaco-button') =>
	`[...document.querySelectorAll(${JSON.stringify(selector)})].filter(e => e.offsetParent && e.textContent.trim() === ${JSON.stringify(text)}).at(-1)`;

export class Page {

	#id = 0;
	#waiting = new Map();
	/** Warnings and errors of the console, newest last. */
	console = /** @type {string[]} */ ([]);
	closed = false;

	/** @param {WebSocket} socket */
	constructor(socket) {
		this.socket = socket;
		socket.onmessage = event => {
			const message = JSON.parse(String(event.data));
			if (message.id) {
				this.#waiting.get(message.id)?.(message);
				this.#waiting.delete(message.id);
			} else if (message.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(message.params.type)) {
				this.console.push(`${message.params.type} ${message.params.args.map((/** @type {any} */ a) => a.value ?? a.description ?? '').join(' ').slice(0, 500)}`);
			} else if (message.method === 'Runtime.exceptionThrown') {
				this.console.push(`exception ${message.params.exceptionDetails.exception?.description?.slice(0, 500)}`);
			}
		};
		socket.onclose = () => {
			this.closed = true;
			for (const answer of this.#waiting.values()) {
				answer({ error: { message: 'the window has closed' } });
			}
			this.#waiting.clear();
		};
	}

	/**
	 * Waits for a page of the program on `port` whose address matches, and connects to it.
	 * @param {number} port
	 * @param {RegExp} url
	 * @param {number} [ms]
	 * @param {(page: Page) => Promise<unknown>} [accept] tells which of several windows is meant
	 */
	static async open(port, url, ms = 90_000, accept) {
		return until(async () => {
			for (const target of (await targets(port)).filter(t => t.type === 'page' && url.test(t.url))) {
				const socket = new WebSocket(target.webSocketDebuggerUrl);
				await new Promise((resolve, reject) => {
					socket.onopen = resolve;
					socket.onerror = () => reject(new Error('the window does not answer'));
				});
				const page = new Page(socket);
				await page.send('Runtime.enable');
				if (!accept || await accept(page).catch(() => false)) {
					return page;
				}
				page.close();
			}
			return undefined;
		}, ms, `a window at port ${port}`, 100);
	}

	/** @param {string} method @param {object} [params] @returns {Promise<any>} */
	async send(method, params = {}) {
		if (this.closed) {
			throw new Error('the window has closed');
		}
		const message = await new Promise((resolve, reject) => {
			const id = ++this.#id;
			const timer = setTimeout(() => reject(new Error(`${method} was not answered in 240 s`)), 240_000);
			this.#waiting.set(id, (/** @type {any} */ m) => {
				clearTimeout(timer);
				resolve(m);
			});
			this.socket.send(JSON.stringify({ id, method, params }));
		});
		if (message.error) {
			throw new Error(message.error.message);
		}
		return message.result;
	}

	/** The value of a JavaScript expression in the page. @param {string} expression @returns {Promise<any>} */
	async js(expression) {
		const { result, exceptionDetails } = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
		if (exceptionDetails) {
			throw new Error((exceptionDetails.exception?.description ?? exceptionDetails.text).split('\n')[0]);
		}
		return result.value;
	}

	/** @param {string} expression @param {number} ms @param {string} what */
	until(expression, ms, what) {
		return until(() => this.js(expression), ms, what);
	}

	/**
	 * Clicks the middle of the element that `find` (an expression) gives, as a mouse would: once it
	 * has stopped moving and nothing lies over it.
	 * @param {string} find @param {number} [count] @param {number} [ms]
	 */
	async click(find, count = 1, ms = 15_000) {
		let last = '';
		const [x, y] = await until(async () => {
			const at = await this.js(`(() => {
				const e = ${find};
				if (!e) { return; }
				e.scrollIntoView({ block: 'nearest', inline: 'nearest' });
				const r = e.getBoundingClientRect();
				const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
				const top = document.elementFromPoint(x, y);
				return r.width && r.height && top && (e.contains(top) || top.contains(e)) ? [x, y] : undefined;
			})()`);
			const still = at && String(at) === last;
			last = String(at);
			return still ? at : undefined;
		}, ms, `something to click: ${find}`, 120);
		for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
			await this.send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : count });
		}
		await sleep(200);
	}

	/** @param {string} key a name of KEYS @param {{ ctrl?: boolean }} [modifiers] */
	async key(key, { ctrl = false } = {}) {
		const [code, windowsVirtualKeyCode, text] = KEYS[key];
		const event = { key, code, windowsVirtualKeyCode, modifiers: ctrl ? 2 : 0 };
		await this.send('Input.dispatchKeyEvent', { type: 'keyDown', ...event, ...(text && !ctrl && { text }) });
		await this.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
		await sleep(100);
	}

	/** Types into what has the keyboard focus. @param {string} text */
	type(text) {
		return this.send('Input.insertText', { text });
	}

	/** @param {string} file */
	async shot(file) {
		const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
		writeFileSync(file, Buffer.from(data, 'base64'));
	}

	close() {
		this.socket.close();
	}
}
