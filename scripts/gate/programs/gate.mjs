/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/
// @ts-check

/**
 * The gate test of the separate programs: SAEngine Soil and SAEngine Hub, each alone, together,
 * and beside today's SAEngine. See README.md. Needs Node.js 24 and nothing else.
 *
 *   node gate.mjs --out <new folder> --setups <folder>    installs, updates and uninstalls: only on
 *                                                         a GitHub-hosted runner
 *   node gate.mjs --out <new folder> --home <folder> --reference <file>
 *                                                         runs no setup: the unpacked programs in
 *                                                         <folder>/stock stand in for them
 *        [--reference <file>]        the full engine's answers (answers.mjs); default: reference.json
 *                                    among the setups
 *        [--sample <Sample Frame>] [--update-version 0.1.1]
 *        [--without-saengine]        with --setups: go on without today's SAEngine, whose setup is
 *                                    otherwise needed. The result is then "incomplete"
 *        [--only <text>]             only the steps with this text in their group or name, for
 *                                    work on the test itself, with --home
 *
 * Every step passes, fails or is skipped, and the next one runs in any case. Writes results.json,
 * summary.md, screenshots and logs into the --out folder. Ends with 1 when a step failed.
 */

import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { byText, sleep, until } from './lib/cdp.mjs';
import { differences, Engine, soilAnswers } from './lib/engine.mjs';
import { HubWindow } from './lib/hub.mjs';
import { localEnvironment, LocalSetups } from './lib/local.mjs';
import { summary } from './lib/report.mjs';
import { SETTINGS, Workbench } from './lib/soil.mjs';
import { ReleaseServer, sha256 } from './lib/updates.mjs';
import { folderSize, installedPrograms, mayInstall, powershell, Program, RealSetups, run } from './lib/windows.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repository = path.resolve(here, '..', '..', '..');
const text = { type: /** @type {const} */ ('string') };
const { values: options } = parseArgs({
	options: {
		out: text, setups: text, home: text, reference: text, sample: text, 'update-version': text, only: text,
		'without-saengine': { type: /** @type {const} */ ('boolean') },
	},
});
const reference = options.reference ?? (options.setups && path.join(options.setups, 'reference.json'));
if (!options.out || !reference || !options.home === !options.setups || options.setups && !mayInstall) {
	console.error('Give --out, and either --setups (only on a GitHub-hosted runner) or --home with --reference. See the head of this file.');
	process.exit(2);
}

const out = path.resolve(options.out);
const projects = path.join(out, 'projects');
const hubProjects = path.join(out, 'hub-projects');
const shots = path.join(out, 'screenshots');
const logs = path.join(out, 'logs');
if (existsSync(projects)) {
	console.error(`${out} holds an earlier run: give a new folder.`);
	process.exit(2);
}
for (const folder of [projects, hubProjects, shots, logs]) {
	mkdirSync(folder, { recursive: true });
}
const sample = path.resolve(options.sample ?? path.join(repository, 'workbench', 'resources', 'saengine', 'samples', 'Sample Frame'));
const newVersion = options['update-version'] ?? '0.1.1';
const home = options.home && path.resolve(options.home);
const environment = home ? localEnvironment(home) : process.env;
const setups = home ? new LocalSetups(home) : new RealSetups(logs);
const programs = path.join(environment.LOCALAPPDATA ?? '', 'Programs');
const roaming = environment.APPDATA ?? '';

// --- The programs --------------------------------------------------------------------------

const soilDefinition = JSON.parse(readFileSync(path.join(repository, 'programs', 'soil', 'program.json'), 'utf8')).product;
const saengineDefinition = JSON.parse(readFileSync(path.join(repository, 'workbench', 'product.json'), 'utf8'));
const HUB_ID = '15973A6A-7480-4AD6-B8A8-FE7F67D7BA1C';
const id = (/** @type {string} */ text) => text.replace(/[{}]/g, '');
const key = (/** @type {string} */ appId) => `{${id(appId)}}_is1`;
const flags = ['--skip-welcome', '--skip-release-notes', '--disable-workspace-trust'];

const soil = new Program({ id: 'soil', name: 'SAEngine Soil', folder: path.join(programs, 'SAEngine Soil'), uninstallKey: key(soilDefinition.win32x64UserAppId), port: 9441, page: /workbench/, args: flags, env: environment });
const saengine = new Program({ id: 'saengine', name: 'SAEngine', folder: path.join(programs, 'SAEngine'), uninstallKey: key(saengineDefinition.win32x64UserAppId), port: 9442, page: /workbench/, args: flags, env: environment });
const hubData = home ? path.join(home, 'hub-data') : path.join(roaming, 'SAEngine Hub');
const hub = new Program({ id: 'hub', name: 'SAEngine Hub', folder: path.join(programs, 'SAEngine Hub'), uninstallKey: key(HUB_ID), port: 9443, page: /index/, env: home ? { ...environment, SAENGINE_HUB_DATA: hubData } : environment });
const all = [soil, hub, saengine];

for (const program of [soil, saengine]) {
	const folder = path.join(roaming, program.name, 'User');
	if (home) {
		rmSync(path.join(roaming, program.name), { recursive: true, force: true }); // of an earlier run
	}
	mkdirSync(folder, { recursive: true });
	writeFileSync(path.join(folder, 'settings.json'), JSON.stringify(SETTINGS, undefined, '\t'));
}
if (home) {
	rmSync(hubData, { recursive: true, force: true }); // of an earlier run
}
mkdirSync(hubData, { recursive: true });
writeFileSync(path.join(hubData, 'hub.json'), JSON.stringify({ theme: 'light', projectsFolder: hubProjects, checkUpdates: false }));

/** The setups by program: the one to install, and the newer one. */
const found = Object.entries({ soil: 'SAEngine-Soil', hub: 'SAEngine-Hub', saengine: 'SAEngine' }).map(([program, name]) => {
	const start = `${name}-x64-user-setup-`;
	const names = options.setups && existsSync(options.setups) ? readdirSync(options.setups).filter(n => n.startsWith(start) && n.endsWith('.exe')) : [];
	const newer = `${start}${newVersion}.exe`;
	const file = (/** @type {string | undefined} */ n) => n && path.resolve(options.setups ?? '', n);
	return [program, { setup: file(names.find(n => n !== newer)), newer: file(names.find(n => n === newer)) }];
});
/** @type {Record<string, { setup?: string, newer?: string }>} */
const files = Object.fromEntries(found);
const withSaengine = !options['without-saengine'] && (home ? saengine.installed || existsSync(path.join(home, 'stock', 'SAEngine')) : !!files.saengine.setup);

// --- Steps ---------------------------------------------------------------------------------

/** @typedef {{ group: string, name: string, result: 'pass' | 'fail' | 'skip', seconds: number, detail: string }} Result */
/** @type {Result[]} */
const results = [];
/** @type {import('./lib/report.mjs').Figures} */
const figures = { setups: [], runs: [], notes: [] };
/** Open windows by program id. @type {Map<string, Workbench | HubWindow>} */
const windows = new Map();
const started = Date.now();

class Skip extends Error { }

/** @param {boolean} condition @param {string} message */
function check(condition, message) {
	if (!condition) {
		throw new Error(message);
	}
}

function save() {
	writeFileSync(path.join(out, 'results.json'), JSON.stringify({ real: setups.real, started: new Date(started).toISOString(), results, figures }, undefined, '\t'));
	writeFileSync(path.join(out, 'summary.md'), summary({ results, figures, real: setups.real, newVersion }));
}

/** Pictures of all open windows, and what their consoles said. @param {string} name */
async function pictures(name) {
	for (const [program, window] of windows) {
		await window.page.shot(path.join(shots, `${name}-${program}.png`)).catch(() => { });
	}
}

/** @param {string} group @param {string} name @param {() => Promise<string | void>} body */
async function step(group, name, body) {
	if (options.only && !`${group}: ${name}`.toLowerCase().includes(options.only.toLowerCase())) {
		return;
	}
	const at = Date.now();
	/** @type {Result} */
	const result = { group, name, result: 'pass', seconds: 0, detail: '' };
	try {
		result.detail = await body() ?? '';
	} catch (error) {
		result.result = error instanceof Skip ? 'skip' : 'fail';
		result.detail = error instanceof Error ? error.message : String(error);
	}
	result.seconds = Math.round((Date.now() - at) / 100) / 10;
	results.push(result);
	const file = `${String(results.length).padStart(2, '0')}-${name.replace(/[^a-z0-9]+/gi, '-').slice(0, 50)}`;
	await pictures(result.result === 'fail' ? `${file}-FAILED` : file);
	console.log(`${{ pass: 'ok     ', fail: 'FAILED ', skip: 'skipped' }[result.result]} ${group}: ${name} (${result.seconds} s)${result.detail ? `\n        ${result.detail}` : ''}`);
	save();
}

// --- Things many steps do ------------------------------------------------------------------

const soilFile = (/** @type {string} */ project) => path.join(project, '01 Soil Report', 'soil-report.json');
const report = (/** @type {string} */ project) => JSON.parse(readFileSync(soilFile(project), 'utf8'));

/** A copy of Sample Frame for the steps. @param {string} name */
function copyOfSample(name) {
	const project = path.join(projects, name);
	if (!existsSync(project)) {
		cpSync(sample, project, { recursive: true });
		// So that the map has a place to show; the figures of the soil do not depend on it.
		const file = soilFile(project);
		writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), site: { lat: 23.78, lon: 90.41 } }, undefined, '\t'));
	}
	return project;
}

/** @param {Program} program */
async function close(program) {
	const window = windows.get(program.id);
	if (window) {
		const said = window.page.console;
		if (said.length) {
			writeFileSync(path.join(logs, `console-${program.id}.txt`), `${said.join('\n')}\n`, { flag: 'a' });
		}
		window.page.close();
		windows.delete(program.id);
	}
	if (program.installed) {
		await program.close().catch(async error => {
			await program.kill();
			throw error;
		});
	}
}

/** The window of Soil or SAEngine with `project` open, or its start page. @param {Program} program @param {string} [project] */
async function workbench(program, project) {
	const name = project && path.basename(project);
	const open = windows.get(program.id);
	if (open instanceof Workbench && !open.page.closed && name && (await open.page.js('document.title').catch(() => '')).includes(name)) {
		return open;
	}
	await close(program);
	check(!project || existsSync(project), `there is no project ${project}: an earlier step failed`);
	program.start(project ? [project] : []);
	return attach(program, name);
}

/** @param {Program} program @param {string} [name] */
async function attach(program, name) {
	windows.get(program.id)?.page.close();
	const window = await Workbench.open(program.port, name);
	windows.set(program.id, window);
	await window.fixedSize();
	return window;
}

/** @param {string} [project] */
async function hubWindow(project) {
	const open = windows.get('hub');
	if (open instanceof HubWindow && !open.page.closed && !project) {
		return open;
	}
	await close(hub);
	check(!project || existsSync(project), `there is no project ${project}: an earlier step failed`);
	hub.start(project ? [project] : []);
	const window = await HubWindow.open(hub.port);
	windows.set('hub', window);
	return window;
}

/** Which program's Python runs the store service of the project. @param {string} project @returns {Promise<{ pid: number, exe: string } | undefined>} */
async function storeOf(project) {
	let holder;
	try {
		holder = JSON.parse(readFileSync(path.join(project, 'project-store.saengine-tmp'), 'utf8'));
	} catch {
		return undefined;
	}
	const exe = holder.pid && await powershell(`$p=Get-CimInstance Win32_Process -Filter 'ProcessId=${Number(holder.pid)}'; ConvertTo-Json -Compress -InputObject "$($p.ExecutablePath)"`);
	return exe ? { pid: holder.pid, exe } : undefined;
}

const inside = (/** @type {string} */ file, /** @type {Program} */ program) => file.toLowerCase().startsWith(`${program.folder.toLowerCase()}\\`);

/** @param {string} project @param {Program} program */
function storeFrom(project, program) {
	return until(async () => {
		const store = await storeOf(project);
		return store && inside(store.exe, program) ? store : undefined;
	}, 45_000, `the project's store service to run from ${program.name}`, 1000);
}

/** Changes the water table in the window and waits until the file holds it. @param {Workbench} window @param {string} project @param {number} metres */
async function saveWaterTable(window, project, metres) {
	await window.setWaterTable(metres);
	if (windows.get('saengine') === window) {
		await window.page.key('s', { ctrl: true }); // Soil saves by itself
	}
	await until(() => report(project).boreholes.some((/** @type {any} */ b) => b.waterTable === metres * 1000), 30_000, `the file to hold a water table of ${metres} m`);
	return Date.now();
}

/** @param {Program} program @param {string} file @param {string} what */
async function install(program, file, what) {
	const seconds = await setups.install(program, file, what);
	const size = folderSize(program.folder);
	const known = figures.setups.find(s => s.program === program.name);
	if (!known) {
		figures.setups.push({ program: program.name, version: program.version, setup: file ? statSync(file).size : undefined, installed: size.bytes, files: size.files, seconds: setups.real ? seconds : undefined });
	}
	return `${program.name} ${program.version} in ${program.folder}, ${Math.round(size.bytes / 1e6)} MB, ${seconds.toFixed(0)} s`;
}

/** The Hub's setup and uninstaller write into their log how the open Hub ended (scripts/hub.iss there). */
function closedWhenAsked() {
	check(!setups.real || setups.said.includes('SAEngine Hub closed when it was asked to.'), setups.said.includes('SAEngine Hub did not close and was ended.')
		? 'the open Hub did not close when it was asked to and was ended: a project it was writing would be cut off'
		: 'the log does not say that the open Hub was asked to close');
}

/** The entries of the three programs in Windows' list. */
async function entries() {
	const list = await installedPrograms();
	return all.flatMap(program => list.filter(e => e.key.toLowerCase() === program.uninstallKey.toLowerCase()).map(e => ({ ...e, program })));
}

function onRunnerOnly() {
	if (!setups.real) {
		throw new Skip('only with real setups, on the runner');
	}
}

// --- Soil alone ----------------------------------------------------------------------------

if (options.only && home) {
	// The groups that install the programs are left out.
	for (const program of all.filter(p => p !== saengine || withSaengine)) {
		await setups.install(program, '');
	}
}

const SOIL = 'Soil alone';
const frame = path.join(projects, 'Soil Frame');

await step(SOIL, 'nothing of the suite is installed', async () => {
	onRunnerOnly();
	const found = [...(await entries()).map(e => e.name), ...all.filter(p => existsSync(p.folder)).map(p => p.folder)];
	check(!found.length, `found ${found.join(', ')}`);
});

await step(SOIL, 'the setups match their SHA-256 files', async () => {
	onRunnerOnly();
	const list = Object.values(files).flatMap(f => [f.setup, f.newer]).filter(f => f !== undefined);
	for (const file of list) {
		const expected = readFileSync(`${file}.sha256`, 'utf8').trim().split(/\s/)[0].toLowerCase();
		check(await sha256(file) === expected, `${path.basename(file)} does not match`);
	}
	check([files.soil, files.hub].every(f => f.setup && f.newer), `a setup is missing: there are ${list.map(f => path.basename(f)).join(', ') || 'none'}`);
	return list.map(f => path.basename(f)).join(', ');
});

await step(SOIL, 'silent install', async () => {
	const text = await install(soil, files.soil.setup ?? '', 'install');
	for (const file of ['bin/saengine-soil.cmd', 'resources/python/python.exe', 'LICENSE.txt', 'THIRD_PARTY_NOTICES.txt']) {
		check(existsSync(path.join(soil.folder, file)), `${file} is missing`);
	}
	return text;
});

await step(SOIL, 'starts, and says that the Hub is not there', async () => {
	const window = await workbench(soil);
	await window.page.until(`!!(${byText('New Project...')})`, 60_000, 'the start page');
	check(!hub.installed && !saengine.installed, 'another program is installed');
	await window.page.click(`document.querySelector('.saengine-hub-button')`);
	const message = await window.notification(/SAEngine Hub is not installed/, 20_000);
	await window.page.click(`[...document.querySelectorAll('.notification-list-item .codicon-notifications-clear')].at(-1)`, 1, 5000).catch(() => { });
	return message;
});

await step(SOIL, 'plain New Project, only the Soil part is listed', async () => {
	const window = await workbench(soil);
	const codes = await window.newProject('Soil Only', projects);
	const project = path.join(projects, 'Soil Only');
	const opened = await attach(soil, 'Soil Only');
	await opened.soilEditor();
	const parts = await opened.parts();
	check(parts.join() === 'Overview,Soil Report', `the window lists ${parts.join(', ')}`);
	check(existsSync(path.join(project, 'Soil Only.saengine')), 'the project has no .saengine file');
	return `${codes} lines of design codes to choose from; parts: ${parts.join(', ')}`;
});

await step(SOIL, 'a borehole typed in, and its results', async () => {
	const project = path.join(projects, 'Soil Only');
	const window = await workbench(soil, project);
	await window.soilEditor();
	await window.answerQuestions();
	await window.addBorehole({ depth: 12, water: 3 });
	const borehole = await until(() => { const [b] = report(project).boreholes; return b?.spt.length === 3 && b.spt.every((/** @type {any} */ r) => r.N2) ? b : undefined; }, 20_000, 'the file to hold the three SPT records');
	check(borehole.depth === 12_000 && borehole.waterTable === 3000 && borehole.layers.length === 2 && borehole.layers[1].soilType === 'sand', `the file holds ${JSON.stringify(borehole)}`);
	const text = await window.results();
	const found = /Site class[^]*?\n(S[A-F]|S[12])\n/.exec(text)?.[1];
	check(!!found && /Allowable bearing pressure/.test(text) && /\nBH-1\t2\t1\.5\t\d/.test(text), 'the results lack the site class, the bearing table or the settlement');
	return `site class ${found}; ${/BH-1\t2\t1\.5\t.*/.exec(text)?.[0].replace(/\t/g, ' ')}`;
});

await step(SOIL, 'closes and opens again with the same borehole', async () => {
	const project = path.join(projects, 'Soil Only');
	await close(soil);
	const before = readFileSync(soilFile(project), 'utf8');
	await until(async () => !(await soil.processes()).length, 30_000, 'the engine and the store to end', 1000);
	const window = await workbench(soil, project);
	await window.soilEditor();
	await window.page.until(`document.body.innerText.includes('water table 3 m')`, 60_000, 'the borehole');
	check(readFileSync(soilFile(project), 'utf8') === before, 'opening the project changed its soil report');
	return 'no process was left after closing';
});

await step(SOIL, 'Sample Frame: the engine answers as the full engine', async () => {
	const project = path.join(projects, 'Answers');
	cpSync(sample, project, { recursive: true });
	const expected = JSON.parse(readFileSync(reference ?? '', 'utf8'));
	const answers = await soilAnswers(soil.python, project, environment);
	const found = differences(expected, answers);
	check(!found.length, `${found.length} differences, for example ${found.slice(0, 4).join('; ')}`);
	return `${Object.keys(answers).join(', ')}: equal`;
});

await step(SOIL, 'Sample Frame: the page shows the full engine\'s site class, bearing and settlement', async () => {
	const expected = JSON.parse(readFileSync(reference ?? '', 'utf8'))['soil/report'];
	const window = await workbench(soil, copyOfSample('Soil Frame'));
	await window.soilEditor();
	await window.answerQuestions();
	const text = await window.results();
	const lines = text.split('\n').map(l => l.replace(/\t/g, ' ').trim());
	/** The rows of the bearing table for these boreholes: the lowest value for each size of footing. */
	const bearingRows = (/** @type {any[]} */ boreholes) => {
		const cells = boreholes.flatMap(b => b.bearing.table);
		const sizes = (/** @type {'B' | 'Df'} */ name) => [...new Set(cells.map(c => c[name]))].sort((a, b) => a - b);
		return sizes('Df').map(Df => [number(Df / 1000, 2), ...sizes('B').map(B => {
			const values = cells.filter(c => c.B === B && c.Df === Df && typeof c.qa === 'number').map(c => c.qa);
			return values.length ? number(Math.min(...values), 0) : '\u2014';
		})].join(' '));
	};
	const compareBearing = async (/** @type {string} */ name, /** @type {any[]} */ boreholes) => {
		const [page, engine] = [await window.bearingRows(name), bearingRows(boreholes)];
		check(engine.length > 0 && page.join('\n') === engine.join('\n'), `the bearing table of ${name} is ${page.join(' | ')}, not ${engine.join(' | ')}`);
	};
	check(new RegExp(`Site class[^]*?\\n${expected.siteClass.class}\\n`).test(text), `the site class is not ${expected.siteClass.class}`);
	const number = (/** @type {number} */ v, digits = 1) => String(Number(v.toFixed(digits)));
	await compareBearing('Report', expected.boreholes); // first: the steps after this one need a borehole selected
	const shown = [];
	for (const borehole of expected.boreholes) {
		const { id: name, siteClass, settlement } = borehole;
		const classRow = [name, siteClass.class, number(siteClass.N), siteClass.byN];
		check(lines.some(l => l.startsWith(classRow.join(' '))), `no line "${classRow.join(' ')}" in the site class table`);
		check(!!settlement, `the full engine has no settlement for ${name}`);
		const row = [name, settlement.B / 1000, settlement.Df / 1000, Math.round(settlement.q), number(settlement.immediate), number(settlement.consolidation)].join(' ');
		check(lines.some(l => l.startsWith(row)), `no line "${row}" in the settlement table: ${lines.filter(l => l.startsWith(`${name} `)).join(' | ')}`);
		shown.push(row);
		await compareBearing(name, [borehole]);
	}
	return `${expected.siteClass.class}; settlement rows ${shown.join(' | ')}; bearing tables of ${expected.boreholes.length} boreholes and of the report, for example ${bearingRows(expected.boreholes).at(-1)}`;
});

await step(SOIL, 'the map without a network', async () => {
	const window = await workbench(soil, copyOfSample('Soil Frame'));
	await window.soilEditor();
	await window.answerQuestions();
	const before = window.page.console.length;
	await window.network(true);
	try {
		const map = await window.map();
		await until(async () => /^Offline/.test((await window.mapState()).note), 20_000, 'the page to say that it is offline');
		check(map.boreholes.length === 3, `the page lists ${map.boreholes.length} boreholes`);
		await saveWaterTable(window, frame, 5.5);
	} finally {
		await window.network(false);
	}
	const exceptions = window.page.console.slice(before).filter(l => l.startsWith('exception'));
	check(!exceptions.length, exceptions.join('; '));
	return 'the page says so, lists the 3 boreholes, and a change is saved';
});

await step(SOIL, 'uninstalled: folder and entry gone, projects kept', async () => {
	await close(soil);
	await setups.uninstall(soil);
	check(!existsSync(soil.folder), `${soil.folder} is still there`);
	check(!setups.real || !(await entries()).length, 'the entry in Windows\' list is still there');
	check(existsSync(soilFile(frame)), 'the project is gone');
});

// --- The Hub alone -------------------------------------------------------------------------

const HUB = 'Hub alone';
const building = path.join(hubProjects, 'Hub Building');

await step(HUB, 'silent install', () => install(hub, files.hub.setup ?? '', 'install'));

await step(HUB, 'starts with its own engine, and names what is not installed', async () => {
	check(!soil.installed && !saengine.installed, 'another program is installed');
	const window = await hubWindow();
	const state = await window.state();
	check(state.hasEngine && state.engineFrom === 'hub', `the engine is from ${state.engineFrom ?? 'nowhere'}`);
	check(state.hasSample, 'the sample project is missing');
	check(!setups.real || !state.hasSaengine, 'the Hub found a SAEngine');
	return `Hub ${state.version}`;
});

await step(HUB, 'New project with its own engine', async () => {
	const window = await hubWindow();
	const text = await window.newProject('Hub Building');
	check(!text.startsWith('error'), text);
	await window.closeDialog();
	for (const file of ['Hub Building.saengine', '05 Floor Plan/floor-plan.json', '09 Substructure/substructure.json']) {
		check(existsSync(path.join(building, file)), `the project has no ${file}`);
	}
	return text.split('\n').filter(Boolean).slice(0, 3).join(' ');
});

await step(HUB, 'the state of each part is on the tiles', async () => {
	const window = await hubWindow();
	check((await window.state()).active === building, 'the new project is not the current one');
	await window.statuses();
	const tiles = Object.fromEntries(await Promise.all(['soil', 'floorplan', 'fem', 'boq'].map(async n => [n, await window.tile(n)])));
	const found = JSON.stringify(tiles);
	check(Object.values(tiles).every(t => t?.text && t.mark), `tiles without a state: ${found}`);
	check(!Object.values(tiles).some(t => ['bad', 'warn'].includes(t.mark)), `a part of the new project fails, is out of date or cannot be read: ${found}`);
	check(tiles.soil.text === 'not started' && tiles.soil.mark === 'none', `the soil report of a new project is not "not started": ${found}`);
	check(/^[1-9]\d* members$/.test(tiles.floorplan.text), `the floor plan of the new building has no members: ${found}`);
	// On a developer's computer the Hub may find the SAEngine that is installed there.
	check(tiles.soil.kind === 'missing' || !setups.real, `the Soil tile is "${tiles.soil.kind}"`);
	return Object.entries(tiles).map(([n, t]) => `${n}: ${t.text.replace(/\s+/g, ' ')}`).join('; ');
});

// --- Together ------------------------------------------------------------------------------

const BOTH = 'Together';

await step(BOTH, 'Soil is installed beside the Hub', () => install(soil, files.soil.setup ?? '', 'again'));

await step(BOTH, 'today\'s SAEngine is installed beside them', async () => {
	if (!withSaengine) {
		// Without it nothing shows that the programs can live beside it, so the gate must not pass.
		check(!setups.real || !!options['without-saengine'], 'there is no setup of today\'s SAEngine: it could not be downloaded. The steps with it are skipped');
		throw new Skip('left out');
	}
	return install(saengine, files.saengine.setup ?? '', 'install');
});

await step(BOTH, 'own folders and entries', async () => {
	onRunnerOnly();
	const present = withSaengine ? all : [soil, hub];
	const list = await entries();
	for (const program of present) {
		const own = list.filter(e => e.program === program);
		check(own.length === 1, `${program.name} has ${own.length} entries`);
		check(path.resolve(own[0].folder).toLowerCase() === program.folder.toLowerCase(), `the entry of ${program.name} names ${own[0].folder}`);
	}
	check(new Set(present.map(p => p.folder)).size === present.length, 'two programs share a folder');
	return `${list.map(e => `${e.name} ${e.version}`).join('; ')}${withSaengine ? '' : '. Without today\'s SAEngine'}`;
});

await step(BOTH, 'the Hub knows the ids under which the programs are installed', async () => {
	const apps = readFileSync(path.join(hub.folder, 'resources', 'app', 'src', 'apps.js'), 'utf8').toUpperCase();
	for (const definition of [soilDefinition, saengineDefinition]) {
		for (const name of ['win32x64UserAppId', 'win32arm64UserAppId']) {
			check(apps.includes(id(definition[name]).toUpperCase()), `${definition.nameShort}: the Hub does not know ${definition[name]}`);
		}
	}
});

await step(BOTH, 'the Hub starts Soil on its project', async () => {
	await close(soil);
	const window = await hubWindow(building);
	await window.statuses();
	const tile = await window.tile('soil');
	check(tile.kind === 'own' && tile.tag === 'Installed', `the Soil tile is "${tile.kind}", "${tile.tag}"`);
	await window.clickTile('soil');
	const [main] = await until(async () => { const m = await soil.mainProcesses(); return m.length ? m : undefined; }, 30_000, 'Soil to start', 500);
	check(main.command.includes(building), `Soil was started with ${main.command}`);
	// The store service starts when a window has opened the project.
	const store = await storeFrom(building, soil);
	await close(soil);
	return `process ${main.pid} with the project folder; the store service is ${path.basename(store.exe)} from Soil's folder`;
});

await step(BOTH, 'the Hub opens its project in the Soil that is running', async () => {
	await workbench(soil);
	const window = await hubWindow();
	await window.clickTile('soil');
	const opened = await attach(soil, 'Hub Building');
	await opened.soilEditor();
	// The one that the Hub starts hands the project over and ends.
	await until(async () => (await soil.mainProcesses()).length === 1, 15_000, 'the second Soil to end', 500);
	return `title: ${await opened.page.js('document.title')}`;
});

await step(BOTH, 'a save in Soil changes the Hub\'s tile without a click', async () => {
	const window = await workbench(soil, building);
	const hubPage = await hubWindow();
	await window.soilEditor();
	await window.answerQuestions();
	const before = (await hubPage.tile('soil')).text;
	check(before === 'not started', `the tile says "${before}" before the first borehole`);
	await window.addBorehole({ depth: 15, water: 4 });
	const written = statSync(soilFile(building)).mtimeMs;
	let now = await hubPage.tile('soil');
	await until(async () => { now = await hubPage.tile('soil'); return now.text === '1 borehole' && now.mark === 'done'; }, 90_000, 'the tile to say "1 borehole"')
		.catch(error => { throw new Error(`${error.message}; it says "${now.text}" (${now.mark})`); });
	const model = path.join(building, '08 FEM', 'model.osmodel');
	check(!existsSync(model), 'Soil made a file of another program, 08 FEM/model.osmodel');
	return `"${before}" became "${now.text}", at most ${((Date.now() - written) / 1000).toFixed(1)} s after the last save`;
});

await step(BOTH, 'the Hub is killed, Soil still saves', async () => {
	const window = await workbench(soil, building);
	windows.get('hub')?.page.close();
	windows.delete('hub');
	await hub.kill();
	check(!(await hub.processes()).length, 'the Hub is still running');
	await saveWaterTable(window, building, 6);
	return 'a new water table is in the file';
});

await step(BOTH, 'one project open in Soil and in today\'s SAEngine', async () => {
	if (!withSaengine) {
		throw new Skip('there is no setup of today\'s SAEngine');
	}
	const project = copyOfSample('Shared Frame');
	const window = await workbench(soil, project);
	await window.soilEditor();
	await window.answerQuestions();
	const older = await workbench(saengine, project);
	await older.answerQuestions();
	await older.openPart('Soil Report');
	await older.soilEditor();
	await sleep(10_000); // it starts to watch the folder a little after the page is there
	await saveWaterTable(window, project, 7);
	await older.page.until(`document.body.innerText.includes('water table 7 m')`, 60_000, 'SAEngine to show the change made in Soil');
	await saveWaterTable(older, project, 8);
	await window.page.until(`document.body.innerText.includes('water table 8 m')`, 60_000, 'Soil to show the change made in SAEngine');
	await saveWaterTable(window, project, 9);
	return `SAEngine ${saengine.version}; each showed what the other saved, and Soil saved after it`;
});

// --- Two engines ---------------------------------------------------------------------------

/**
 * What Soil's engine said when another one was in its way: `plain` counts its own words for it, `raw`
 * has the errors of the library. `finished` has the engines beside which it saved every version.
 */
const refused = { plain: 0, raw: /** @type {string[]} */ ([]), finished: /** @type {string[]} */ ([]) };

/** @param {Program} other */
async function versionsAtOnce(other) {
	const rounds = 25; // the engine packs the history every 20 versions
	const project = path.join(projects, `Versions ${other.id}`);
	cpSync(sample, project, { recursive: true });
	const sides = [soil, other].map((program, i) => ({ program, engine: new Engine(program.python, environment), file: path.join(project, ...(i ? ['10 BOQ', 'boq.json'] : ['01 Soil Report', 'soil-report.json'])) }));
	try {
		const work = await Promise.all(sides.map(async ({ engine, file, program }, i) => {
			const saved = [];
			let again = 0;
			let nothing = 0;
			for (let n = 1; n <= rounds; n++) {
				writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), gateTest: n }, undefined, '\t'));
				for (let tries = 0; ; tries++) {
					const answer = await engine.ask('versions/save', { projectRoot: project, message: `Engine ${i + 1}, ${n}` })
						.catch((/** @type {Error} */ error) => ({ code: 'raw', message: error.message }));
					if (answer.version) {
						saved.push(answer.version.sha);
						break;
					}
					if (answer.code === 'nothingToSave') {
						nothing++; // a version of the other engine has this change
						break;
					}
					// Another process had the same file of the history open, or was making the history.
					const locked = answer.code === 'raw' && /FileLocked|PermissionError|FileExistsError/.test(answer.message);
					if (program === soil && locked) {
						refused.raw.push(answer.message);
					} else if (program === soil && answer.code === 'conflict' && /try again/.test(answer.message)) {
						refused.plain++;
					}
					check((locked || answer.code === 'conflict') && tries < 100, `engine ${i + 1} (${program.name}), version ${n}: ${answer.code} ${answer.message}`);
					again++;
					await sleep(50 + Math.random() * 100);
				}
			}
			return { saved, again, nothing };
		}));
		refused.finished.push(other.id);
		const wanted = work.flatMap(w => w.saved);
		let listed = 0;
		for (const { engine, program } of sides) {
			const { versions } = await engine.ask('versions/list', { projectRoot: project, limit: 1000 });
			const missing = wanted.filter(sha => !versions.some((/** @type {any} */ v) => v.sha === sha));
			check(!missing.length, `${program.name} does not list ${missing.length} of ${wanted.length} saved versions`);
			listed = versions.length;
			const status = await engine.ask('versions/status', { projectRoot: project });
			check(status.clean === true, `${program.name}: not clean after the last version: ${JSON.stringify(status).slice(0, 300)}`);
			const diff = await engine.ask('versions/diff', { projectRoot: project, fromVersion: versions.at(-1).id, toVersion: versions[0].id });
			check(Array.isArray(diff.parts), `${program.name} cannot compare the first and the last version: ${JSON.stringify(diff).slice(0, 300)}`);
		}
		const contents = sides.map(({ file }) => JSON.parse(readFileSync(file, 'utf8')).gateTest);
		check(contents.every(n => n === rounds), `the files hold change ${contents.join(' and ')}`);
		return `${wanted.length} versions saved by two engines, none lost (${listed} in the history); ${work.map(w => w.again).join(' + ')} times one had to try again, ${work.map(w => w.nothing).join(' + ')} changes were in the other's version`;
	} finally {
		sides.forEach(s => s.engine.stop());
	}
}

await step('Two engines', 'two Soil engines save versions of one project at once', async () => versionsAtOnce(soil));
await step('Two engines', 'Soil and today\'s SAEngine save versions of one project at once', async () => {
	if (!withSaengine) {
		throw new Skip('there is no setup of today\'s SAEngine');
	}
	return versionsAtOnce(saengine);
});
// After both: each of them adds to what Soil said.
await step('Two engines', 'a save in Soil that another engine was in the way of is refused in plain words', async () => {
	const { plain, raw, finished } = refused;
	check(!raw.length, `${raw.length} saves failed with an error of the library instead of "Another version was saved at the same time; try again.", for example ${raw[0]?.replaceAll(/\\+/g, '\\').slice(0, 260)}`);
	check(finished.includes('soil'), 'the two Soil engines did not save all their versions, so this is not proven');
	check(plain > 0, 'no save met one of the other engine, so the message was never seen');
	return `${plain} times, beside ${finished.join(' and ')}`;
});

// --- Figures -------------------------------------------------------------------------------

const READY = `document.querySelectorAll('.sa-nav-part').length > 1 && [...document.querySelectorAll('.editor-instance')].some(e => e.innerText.trim())`;

await step('Figures', 'start time and memory, three runs each', async () => {
	const project = copyOfSample('Figures');
	for (const program of all) {
		await close(program);
	}
	for (let n = 1; n <= 3; n++) {
		for (const program of all.filter(p => p.installed && (p !== saengine || withSaengine))) {
			const at = Date.now();
			program.start([project]);
			let seconds;
			if (program === hub) {
				const window = await HubWindow.open(program.port);
				windows.set('hub', window);
				await window.page.until(`!!document.querySelector('button.tile')`, 60_000, 'the tiles');
				seconds = (Date.now() - at) / 1000;
				await window.statuses();
			} else {
				const window = await Workbench.open(program.port, 'Figures');
				windows.set(program.id, window);
				await window.page.until(READY, 120_000, 'the project');
				seconds = (Date.now() - at) / 1000;
			}
			await sleep(30_000);
			const processes = await program.processes();
			const sum = (/** @type {'workingSet' | 'privateBytes'} */ name) => processes.reduce((total, p) => total + p[name], 0);
			figures.runs.push({ program: program.name, version: program.version, run: n, seconds, processes: processes.length, workingSet: sum('workingSet'), privateBytes: sum('privateBytes') });
			await close(program);
			await until(async () => !(await program.processes()).length, 30_000, `the processes of ${program.name} to end`, 1000);
		}
	}
	return `${figures.runs.length} runs`;
});

// --- Update --------------------------------------------------------------------------------

const UPDATE = 'Update';
const server = await ReleaseServer.start();
/** Without a real setup a file that is none is offered: it is downloaded and never run. */
function offered(/** @type {string} */ name) {
	const real = files[name].newer;
	if (real) {
		return real;
	}
	check(!setups.real, `there is no newer setup of ${name}`);
	const file = path.join(out, `stand-in-${name}.exe`);
	writeFileSync(file, Buffer.alloc(3_000_000, `not a setup: ${name} `));
	return file;
}

/** The setup that the program downloaded, or the built one when it could not. @param {string} file @param {string} name */
function downloaded(file, name) {
	return existsSync(file) ? [file, 'the setup it downloaded'] : [files[name].newer ?? '', 'the built setup, as it downloaded none'];
}

/** Ends the setup that a click started, with its windows. @param {string} setupName */
async function setupStarted(setupName) {
	const list = `@(Get-CimInstance Win32_Process | Where-Object { $_.Name -like '${setupName}-x64-user-setup-*' })`;
	const names = await until(async () => { const n = await powershell(`$r=${list}; ConvertTo-Json -Compress -InputObject @($r | ForEach-Object { $_.Name })`); return n?.length ? n : undefined; }, 60_000, 'the setup to start', 1000);
	await sleep(3000);
	await powershell(`${list} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; Start-Sleep 2; ConvertTo-Json 1`);
	return names.join(', ');
}

/** Soil's start page in a new window, which reads the test server. */
async function soilForUpdate() {
	await close(soil);
	const window = await workbench(soil);
	await window.page.until(`!!(${byText('New Project...')})`, 60_000, 'the start page');
	await window.allowTestServer();
	return window;
}

/** @param {Workbench} window @param {string} target */
async function downloadInSoil(window, target) {
	await window.command('Check for SAEngine Updates');
	const dialog = `document.querySelector('.monaco-dialog-box')?.innerText ?? ''`;
	const text = await until(async () => { const t = await window.page.js(dialog); return /is available/.test(t) ? t : undefined; }, 40_000, 'the offer of the new version');
	check(text.includes(`SAEngine ${newVersion} is available`), `offered: ${text.slice(0, 200)}`);
	await window.page.click(`[...document.querySelectorAll('.monaco-dialog-box .monaco-button')].find(e => /^Download/.test(e.textContent.trim()))`);
	await window.choosePath(target);
}

const soilDownload = path.join(out, 'downloads', `SAEngine-Soil-x64-user-setup-${newVersion}.exe`);

await step(UPDATE, 'Soil finds the newer version, and refuses a setup with a wrong SHA-256', async () => {
	mkdirSync(path.dirname(soilDownload), { recursive: true });
	const setup = offered('soil');
	await close(soil);
	soil.setReleases(await server.offer('soil', 'SAEngine-Soil', newVersion, setup));
	const window = await soilForUpdate();
	server.wrongHash = true;
	await downloadInSoil(window, soilDownload);
	const message = await window.notification(/could not be downloaded/, 180_000);
	check(/SHA-256/.test(message), message);
	check(!existsSync(soilDownload), 'the refused setup is still there');
	return message;
});

await step(UPDATE, 'Soil downloads and checks the right one, and starts it', async () => {
	server.wrongHash = false;
	const window = await soilForUpdate();
	await downloadInSoil(window, soilDownload);
	const message = await window.notification(/is downloaded and its SHA-256 checked|could not be downloaded/, 180_000);
	check(!/could not be/.test(message), message);
	check(await sha256(soilDownload) === await sha256(offered('soil')), 'the downloaded file differs');
	if (!setups.real) {
		return `${message} (stand-in file: not run)`;
	}
	await window.page.click(byText('Run Setup'));
	return `${message} Started by the click, and closed: ${await setupStarted('SAEngine-Soil')}`;
});

await step(UPDATE, 'the newer setup replaces the installed Soil', async () => {
	const project = copyOfSample('Soil Frame');
	const before = readFileSync(soilFile(project), 'utf8');
	const old = soil.version;
	await close(soil);
	const [setup, from] = downloaded(soilDownload, 'soil');
	const seconds = await setups.update(soil, setup, newVersion);
	check(soil.version === newVersion, `the version is ${soil.version}`);
	check(!setups.real || (await entries()).filter(e => e.program === soil).map(e => e.version).join() === newVersion, 'Windows\' list does not show one entry with the new version');
	const window = await workbench(soil, project);
	await window.soilEditor();
	check(readFileSync(soilFile(project), 'utf8') === before, 'the project was changed');
	await saveWaterTable(window, project, 6.5);
	return `${old} became ${newVersion} in ${seconds.toFixed(0)} s with ${from}; the project opens and saves`;
});

await step(UPDATE, 'the Hub finds the newer version, and refuses a setup with a wrong SHA-256', async () => {
	const setup = offered('hub');
	await close(hub);
	hub.setReleases(await server.offer('hub', 'SAEngine-Hub', newVersion, setup));
	const window = await hubWindow();
	server.wrongHash = true;
	await window.settings();
	await window.page.click(byText('Check for updates'));
	await window.page.until(`document.body.innerText.includes('${newVersion} is available')`, 40_000, 'the offer of the new version');
	await window.page.click(`[...document.querySelectorAll('button')].find(e => /^Download/.test(e.textContent.trim()))`);
	await window.page.until(`/does not match the checksum/.test(document.body.innerText)`, 180_000, 'the refusal');
	check(!existsSync(path.join(hubData, 'updates', `SAEngine-Hub-x64-user-setup-${newVersion}.exe`)), 'the refused setup is still there');
});

await step(UPDATE, 'the Hub downloads and checks the right one, and starts it', async () => {
	server.wrongHash = false;
	const window = await hubWindow();
	await window.settings();
	await window.page.click(`[...document.querySelectorAll('button')].find(e => /^(Download|Check for updates)/.test(e.textContent.trim()))`);
	const file = path.join(hubData, 'updates', `SAEngine-Hub-x64-user-setup-${newVersion}.exe`);
	await window.page.until(`document.body.innerText.includes('Downloaded, and its checksum is right.')`, 180_000, 'the download');
	check(await sha256(file) === await sha256(offered('hub')), 'the downloaded file differs');
	mkdirSync(path.join(out, 'downloads'), { recursive: true });
	cpSync(file, path.join(out, 'downloads', path.basename(file)));
	if (!setups.real) {
		return 'stand-in file: not run';
	}
	await window.page.click(byText('Install…'));
	await window.page.click(byText('Close the Hub and install'));
	const names = await setupStarted('SAEngine-Hub');
	windows.get('hub')?.page.close();
	windows.delete('hub');
	await until(async () => !(await hub.mainProcesses()).length, 30_000, 'the Hub to close', 500);
	return `the Hub closed itself. Started by the click, and closed: ${names}`;
});

await step(UPDATE, 'the newer setup replaces an open Hub', async () => {
	const window = await hubWindow(building);
	await window.statuses();
	const old = hub.version;
	if (!setups.real) {
		await close(hub); // the setup itself closes it
	}
	const [setup, from] = downloaded(path.join(out, 'downloads', `SAEngine-Hub-x64-user-setup-${newVersion}.exe`), 'hub');
	const seconds = await setups.update(hub, setup, newVersion);
	windows.get('hub')?.page.close();
	windows.delete('hub');
	closedWhenAsked();
	check(hub.version === newVersion, `the version is ${hub.version}`);
	const state = await (await hubWindow()).state();
	check(state.version === newVersion && state.projects.some((/** @type {any} */ p) => p.name === 'Hub Building'), `the Hub says ${state.version} and lists ${state.projects.length} projects`);
	return `${old} became ${newVersion} in ${seconds.toFixed(0)} s with ${from}; its projects are still listed`;
});
server.stop();

// --- The store outlives its program --------------------------------------------------------

const STORE = 'Store';

/** A second program with `project` open, which runs with the Hub's Python and saves twice a second. @param {string} project */
function secondProgram(project) {
	const child = spawn(hub.python, ['-I', path.join(here, 'store_client.py'), project, '10 BOQ/boq.json', '0.5'], { windowsHide: true, env: environment, cwd: hub.folder });
	/** @type {any[]} */
	const said = [];
	let rest = '';
	let errors = '';
	child.stdout.setEncoding('utf8').on('data', data => {
		const lines = (rest + data).split('\n');
		rest = lines.pop() ?? '';
		said.push(...lines.filter(l => l.trim()).map(l => JSON.parse(l)));
	});
	child.stderr.setEncoding('utf8').on('data', data => errors += data);
	const saves = () => said.filter(m => m.saved);
	return {
		said,
		/** Waits for `n` more saves. */
		async more(n = 4) {
			const now = saves().length;
			await until(() => {
				check(child.exitCode === null, `the second program ended: ${errors.slice(-600)}`);
				return saves().length >= now + n;
			}, 60_000, 'the second program to save again');
		},
		/** Ends it; how it went. */
		async end() {
			child.stdin.end();
			const done = await until(() => said.find(m => m.done), 30_000, 'the second program to end');
			writeFileSync(path.join(logs, `store-client-${path.basename(project)}-${Date.now()}.txt`), said.map(m => JSON.stringify(m)).join('\n'));
			const failed = said.filter(m => m.error);
			check(!failed.length, `${failed.length} saves failed: ${failed.slice(0, 2).map(m => m.error).join('; ')}`);
			check(done.saves === done.inFile, `${done.saves} saves, but the file holds number ${done.inFile}`);
			const times = saves().map(m => m.at);
			const gap = Math.max(...times.slice(1).map((t, i) => t - times[i]));
			return `the second program saved ${done.saves} times, none failed, the longest pause was ${gap.toFixed(1)} s`;
		},
		kill: () => child.kill(),
	};
}

/**
 * Soil starts the store of a project, the second program joins, Soil's window closes, and then
 * `change` replaces or removes Soil while the store still runs from its folder.
 * @param {string} name @param {() => Promise<unknown>} change
 */
async function whileStoreRuns(name, change) {
	await close(hub);
	const project = copyOfSample(name);
	await until(async () => !await storeOf(project), 20_000, 'an earlier store to end', 500);
	const window = await workbench(soil, project);
	await window.soilEditor();
	const store = await storeFrom(project, soil);
	const second = secondProgram(project);
	try {
		await second.more();
		await window.answerQuestions();
		await saveWaterTable(window, project, 6);
		await close(soil);
		await sleep(5000);
		check((await storeOf(project))?.pid === store.pid, 'the store did not stay for the second program');
		await change();
		await second.more();
		const after = await storeOf(project);
		check(!!after && !inside(after.exe, soil), `the store runs from ${after?.exe ?? 'nowhere'}`);
		return { project, second, text: `the store moved from Soil's Python to ${path.relative(programs, after?.exe ?? '')}` };
	} catch (error) {
		second.kill();
		throw error;
	}
}

await step(STORE, 'Soil is updated over itself while another program uses its store', async () => {
	const { project, second, text } = await whileStoreRuns('Store Update', () => setups.update(soil, files.soil.newer ?? '', newVersion));
	try {
		const window = await workbench(soil, project);
		await window.soilEditor();
		await saveWaterTable(window, project, 7.5);
		await second.more();
		await close(soil);
	} catch (error) {
		second.kill();
		throw error;
	}
	return `${text}; the updated Soil opened the project and saved beside it; ${await second.end()}`;
});

await step(STORE, 'Soil is uninstalled while another program uses its store', async () => {
	const { project, second, text } = await whileStoreRuns('Store Uninstall', () => setups.uninstall(soil));
	const summary = await second.end();
	check(!existsSync(soil.folder), `${soil.folder} is still there`);
	const left = await soil.processes();
	check(!left.length, `still running from Soil's folder: ${left.map(p => p.command).join('; ')}`);
	check(report(project).boreholes[0].waterTable !== undefined, 'the soil report is damaged');
	return `${text}; folder gone, no process left; ${summary}`;
});

// --- Clean end -----------------------------------------------------------------------------

await step('End', 'an open Hub is uninstalled; projects and SAEngine stay', async () => {
	await hubWindow(building);
	if (!setups.real) {
		await close(hub); // the uninstaller itself closes it
	}
	windows.get('hub')?.page.close();
	windows.delete('hub');
	await setups.uninstall(hub);
	closedWhenAsked();
	check(!existsSync(hub.folder), `${hub.folder} is still there`);
	check(!(await hub.processes()).length, 'a process of the Hub is still running');
	check(existsSync(path.join(building, 'Hub Building.saengine')) && existsSync(path.join(hubData, 'hub.json')), 'a project or the settings of the Hub are gone');
	if (withSaengine) {
		check(saengine.installed && (!setups.real || (await entries()).map(e => e.program.id).join() === 'saengine'), 'SAEngine was changed, or an entry of Soil or the Hub is left');
	}
});

for (const program of all) {
	await close(program).catch(() => { });
	await program.kill();
}
if (home) {
	for (const program of all.filter(p => p.installed)) {
		await setups.uninstall(program);
	}
}
save();
const failed = results.filter(r => r.result === 'fail');
console.log(`\n${results.filter(r => r.result === 'pass').length} passed, ${failed.length} failed, ${results.filter(r => r.result === 'skip').length} skipped. ${path.join(out, 'summary.md')}`);
process.exit(failed.length ? 1 : 0);
