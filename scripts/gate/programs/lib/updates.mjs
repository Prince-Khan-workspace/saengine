/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/
// @ts-check

/** A release list on this computer, in the form of GitHub's, for the update check of an installed program. */

import { createHash } from 'node:crypto';
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

/** @param {string} file @returns {Promise<string>} */
export async function sha256(file) {
	const hash = createHash('sha256');
	await pipeline(createReadStream(file), hash);
	return hash.digest('hex');
}

export class ReleaseServer {

	/** What was asked for, oldest first. */
	requests = /** @type {string[]} */ ([]);
	/** While true every .sha256 file holds the hash of something else. */
	wrongHash = false;
	url = '';
	server = /** @type {import('node:http').Server | undefined} */ (undefined);
	#releases = new Map();
	#files = new Map();

	/** @returns {Promise<ReleaseServer>} */
	static async start() {
		const releases = new ReleaseServer();
		releases.server = createServer((request, response) => void releases.#answer(request, response));
		await new Promise(resolve => releases.server?.listen(0, '127.0.0.1', () => resolve(undefined)));
		const address = releases.server?.address();
		releases.url = `http://127.0.0.1:${typeof address === 'object' ? address?.port : 0}`;
		return releases;
	}

	/**
	 * Offers `setup` as version `version` of the program whose setups are called `setupName`,
	 * beside a newer draft, a newer setup of another program and one without a hash: none of
	 * those may be offered. Returns the address of the list.
	 * @param {string} id @param {string} setupName @param {string} version @param {string} setup
	 */
	async offer(id, setupName, version, setup) {
		const name = `${setupName}-x64-user-setup-${version}.exe`;
		this.#files.set(name, { file: setup, hash: await sha256(setup) });
		const asset = (/** @type {string} */ n, size = 100) => ({ name: n, size, browser_download_url: `${this.url}/files/${n}` });
		const release = (/** @type {string} */ v, /** @type {object[]} */ assets, draft = false) => ({
			tag_name: `v${v}`, name: `Test release ${v}`, body: 'Made by the gate test.', draft, prerelease: true, html_url: `${this.url}/release`, assets,
		});
		const other = `SAEngine-Other-x64-user-setup-9.0.0.exe`;
		const draft = `${setupName}-x64-user-setup-9.1.0.exe`;
		const bare = `${setupName}-x64-user-setup-9.2.0.exe`;
		this.#releases.set(id, [
			release('9.2.0', [asset(bare)]),
			release('9.1.0', [asset(draft), asset(`${draft}.sha256`)], true),
			release('9.0.0', [asset(other), asset(`${other}.sha256`)]),
			release(version, [asset(name, statSync(setup).size), asset(`${name}.sha256`)]),
		]);
		return `${this.url}/${id}/releases`;
	}

	/** @param {import('node:http').IncomingMessage} request @param {import('node:http').ServerResponse} response */
	async #answer({ method, url = '' }, response) {
		this.requests.push(`${method} ${url}`);
		const name = decodeURIComponent(url.split('/').at(-1) ?? '');
		const list = this.#releases.get(url.split('/')[1]);
		const file = this.#files.get(name.replace(/\.sha256$/, ''));
		if (list && name === 'releases') {
			// As api.github.com, which a page of any site may read. The files of a release allow it
			// no more than GitHub's do.
			const allowed = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Accept, X-GitHub-Api-Version' };
			if (method === 'OPTIONS') {
				response.writeHead(204, allowed).end();
				return;
			}
			response.writeHead(200, { ...allowed, 'Content-Type': 'application/json' }).end(JSON.stringify(list));
		} else if (file && name.endsWith('.sha256')) {
			const hash = this.wrongHash ? createHash('sha256').update('something else').digest('hex') : file.hash;
			response.writeHead(200).end(`${hash} *${path.basename(name, '.sha256')}\r\n`);
		} else if (file) {
			response.writeHead(200, { 'Content-Length': statSync(file.file).size, 'Content-Type': 'application/octet-stream' });
			await pipeline(createReadStream(file.file), response).catch(() => { });
		} else {
			response.writeHead(404).end();
		}
	}

	stop() {
		this.server?.closeAllConnections();
		this.server?.close();
	}
}
