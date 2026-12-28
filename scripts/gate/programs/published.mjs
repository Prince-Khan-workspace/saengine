/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/
// @ts-check

/**
 * Downloads the newest published setup of today's SAEngine, as anyone can without an account, and
 * checks its SHA-256.
 *   node published.mjs <folder> [<list of releases>] [<name of the setup>]
 */

import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { sha256 } from './lib/updates.mjs';

const [folder, list = 'https://api.github.com/repos/The-Studio-of-Sadiq/SAEngine/releases?per_page=20', setupName = 'SAEngine'] = process.argv.slice(2);
if (!folder) {
	console.error('node published.mjs <folder> [<list of releases>] [<name of the setup>]');
	process.exit(2);
}

/** @param {string} url @param {Record<string, string>} [headers] */
async function get(url, headers) {
	const response = await fetch(url, { headers, signal: AbortSignal.timeout(10 * 60_000) });
	if (!response.ok || !response.body) {
		throw new Error(`${url} answered ${response.status}`);
	}
	return response;
}

// The token only lifts the limit that all runners behind one address share. The files need none.
const token = list.startsWith('https://api.github.com/') && process.env.GITHUB_TOKEN;
const releases = await (await get(list, token ? { authorization: `Bearer ${token}` } : undefined)).json();
/** @type {any} */
let setup;
/** @type {any} */
let hash;
for (const release of releases.filter((/** @type {any} */ r) => !r.draft)) {
	setup = release.assets.find((/** @type {any} */ a) => a.name.startsWith(`${setupName}-x64-user-setup-`) && a.name.endsWith('.exe'));
	hash = setup && release.assets.find((/** @type {any} */ a) => a.name === `${setup.name}.sha256`);
	if (hash) {
		break;
	}
}
if (!setup || !hash) {
	throw new Error('no published release has a setup with a SHA-256 file');
}
const text = await (await get(hash.browser_download_url)).text();
await mkdir(folder, { recursive: true });
const file = path.join(folder, setup.name);
const part = `${file}.part`;
await pipeline(Readable.fromWeb(/** @type {any} */ ((await get(setup.browser_download_url)).body)), createWriteStream(part));
const actual = await sha256(part);
if (actual !== text.trim().split(/\s/)[0].toLowerCase()) {
	await rm(part);
	throw new Error(`${setup.name} does not match its SHA-256 (${actual})`);
}
await rename(part, file);
await writeFile(`${file}.sha256`, text);
console.log(`${file}, SHA-256 ${actual}`);
