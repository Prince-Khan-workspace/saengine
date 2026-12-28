/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/
// @ts-check

/**
 * The programs under test on this computer: their folders, processes, setups and entries in
 * Windows' list of installed programs.
 */

import { execFile, spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { sleep, until } from './cdp.mjs';

/**
 * Setups run only on a throw-away machine of GitHub: they change the installed programs, the
 * registry and the user's folders. There is no switch that lets them run anywhere else.
 */
export const mayInstall = process.env.GITHUB_ACTIONS === 'true' && process.env.RUNNER_ENVIRONMENT === 'github-hosted';

/** @param {string} script @returns {Promise<any>} what the script writes, read as JSON */
export function powershell(script, ms = 120_000) {
	const command = `$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; ${script}`;
	return new Promise((resolve, reject) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { timeout: ms, windowsHide: true, maxBuffer: 1 << 26 }, (error, stdout, stderr) => {
		if (error) {
			return reject(new Error(`powershell: ${stderr.trim() || error.message}`));
		}
		resolve(stdout.trim() ? JSON.parse(stdout) : undefined);
	}));
}

const quoted = (/** @type {string} */ text) => `'${text.replaceAll('\'', '\'\'')}'`;

/**
 * The running processes whose program file is inside `folder`.
 * @param {string} folder
 * @returns {Promise<{ pid: number, parent: number, name: string, exe: string, command: string, workingSet: number, privateBytes: number }[]>}
 */
export async function processesOf(folder) {
	const found = await powershell(`$f=${quoted(path.resolve(folder) + '\\')}; $r=@(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($f,[StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { [ordered]@{ pid=$_.ProcessId; parent=$_.ParentProcessId; name=$_.Name; exe=$_.ExecutablePath; command="$($_.CommandLine)"; workingSet=[long]$_.WorkingSetSize; privateBytes=[long]$_.PrivatePageCount } }); ConvertTo-Json -Compress -Depth 3 -InputObject $r`);
	return found ?? [];
}

/** Whether a process of an Electron program is its main one: helpers have --type, servers of extensions a script. */
const isMain = (/** @type {{ name: string, command: string }} */ p, /** @type {string} */ exe) => p.name === exe && !/ --type=|\\resources\\app\\/.test(p.command);

/** One program of the suite as it lies on this computer. */
export class Program {

	/**
	 * @param {{ id: string, name: string, folder: string, uninstallKey: string, port: number, page: RegExp, args?: string[], env?: NodeJS.ProcessEnv, log?: string }} options
	 */
	constructor(options) {
		Object.assign(this, options);
		this.id = options.id;
		this.name = options.name;
		this.folder = options.folder;
		this.uninstallKey = options.uninstallKey;
		this.port = options.port;
		this.page = options.page;
		this.args = options.args ?? [];
		this.env = options.env ?? process.env;
	}

	get exeName() {
		return `${this.name}.exe`;
	}

	get exe() {
		return path.join(this.folder, this.exeName);
	}

	get installed() {
		return existsSync(this.exe);
	}

	processes() {
		return processesOf(this.folder);
	}

	async mainProcesses() {
		return (await this.processes()).filter(p => isMain(p, this.exeName));
	}

	/** Starts the program with its debug port. @param {string[]} args */
	start(args = []) {
		// What this script was started with must not reach the program: a runner sets some of these.
		const env = Object.fromEntries(Object.entries(this.env).filter(([k]) => !/^(ELECTRON_|VSCODE_|PYTHON|NODE_OPTIONS$)/i.test(k)));
		const child = spawn(this.exe, [`--remote-debugging-port=${this.port}`, ...this.args, ...args], { env, detached: true, stdio: 'ignore', cwd: this.folder });
		child.unref();
		child.on('error', () => { });
		return child;
	}

	/** Closes its windows as their close button does, and waits until the program has ended. */
	async close(ms = 60_000) {
		await until(async () => {
			const main = await this.mainProcesses();
			for (const { pid } of main) {
				// One window at a time is asked: another may have come back with unsaved work.
				await run('taskkill.exe', ['/PID', String(pid)]).catch(() => { });
			}
			return !main.length;
		}, ms, `${this.name} to close`, 2000);
	}

	/** Ends every process of the program at once, helpers and engine included. */
	async kill() {
		for (const { pid } of await this.processes()) {
			try {
				process.kill(pid);
			} catch {
				// Ended with its parent.
			}
		}
		await sleep(500);
	}

	/** @returns {any} */
	get product() {
		return JSON.parse(readFileSync(this.productFile, 'utf8'));
	}

	/** The file with the address of the release list. */
	get productFile() {
		const app = path.join(this.folder, 'resources', 'app');
		return path.join(app, existsSync(path.join(app, 'product.json')) ? 'product.json' : 'package.json');
	}

	get version() {
		const product = this.product;
		return String(product.saengineVersion ?? product.version);
	}

	/** Points the installed program at another release list. @param {string} url */
	setReleases(url) {
		const product = this.product;
		product.saengineUpdate.releasesUrl = url;
		writeFileSync(this.productFile, JSON.stringify(product, undefined, '\t'));
	}

	get python() {
		return [['resources', 'python'], ['resources', 'engine', 'python']].map(p => path.join(this.folder, ...p, 'python.exe')).find(existsSync) ?? '';
	}
}

/** Runs a program to its end; its output. @param {string} file @param {string[]} args @param {import('child_process').ExecFileOptions} [options] @returns {Promise<string>} */
export function run(file, args, options = {}) {
	return new Promise((resolve, reject) => execFile(file, args, { windowsHide: true, maxBuffer: 1 << 26, encoding: 'utf8', ...options }, (error, stdout, stderr) => error
		? reject(new Error(`${path.basename(file)} ended with ${error.code ?? error.signal}: ${String(stderr || stdout).trim().slice(-1500)}`))
		: resolve(String(stdout))));
}

/**
 * Runs a setup or an uninstaller silently and returns how long it took in seconds.
 * @param {string} file @param {string} log @param {string[]} [extra]
 */
export async function silently(file, log, extra = []) {
	if (!mayInstall) {
		throw new Error('setups and uninstallers run only on a GitHub-hosted runner');
	}
	const started = Date.now();
	// The value of /LOG= is quoted by hand: Inno Setup reads its own command line.
	const args = ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', `/LOG="${log}"`, ...extra];
	await new Promise((resolve, reject) => {
		const child = spawn(file, args, { argv0: `"${file}"`, windowsVerbatimArguments: true, windowsHide: true, stdio: 'ignore' });
		const timer = setTimeout(() => {
			child.kill();
			reject(new Error(`${path.basename(file)} did not end in 15 minutes; see ${log}`));
		}, 15 * 60_000);
		child.on('error', reject);
		child.on('exit', code => {
			clearTimeout(timer);
			code ? reject(new Error(`${path.basename(file)} ended with code ${code}; see ${log}`)) : resolve(undefined);
		});
	});
	return (Date.now() - started) / 1000;
}

/** Installs, updates and removes programs with their real setups. */
export class RealSetups {

	real = true;
	#logs;
	#number = 0;
	#last = '';

	/** @param {string} logs the folder for the logs of the setups */
	constructor(logs) {
		this.#logs = logs;
	}

	/** @param {string} what */
	#log(what) {
		return this.#last = path.join(this.#logs, `setup-${String(++this.#number).padStart(2, '0')}-${what}.log`);
	}

	/** What the setup or uninstaller that ran last wrote into its log. */
	get said() {
		return readFileSync(this.#last, 'utf8');
	}

	/** Runs the setup `file`, also over an installed version. @param {Program} program @param {string} file @param {string} what */
	async install(program, file, what = 'install') {
		if (!file) {
			throw new Error(`there is no setup of ${program.name}`);
		}
		const tasks = program.id === 'hub' ? [] : ['/MERGETASKS="!runcode,!addtopath,!associatewithfiles,!desktopicon"'];
		const seconds = await silently(file, this.#log(`${program.id}-${what}`), tasks);
		if (!program.installed) {
			throw new Error(`the setup ended, but ${program.exe} is missing`);
		}
		return seconds;
	}

	/** @param {Program} program @param {string} file */
	update(program, file) {
		return this.install(program, file, 'update');
	}

	/** @param {Program} program */
	async uninstall(program) {
		const seconds = await silently(path.join(program.folder, 'unins000.exe'), this.#log(`${program.id}-uninstall`));
		// It ends in a copy of itself, which deletes the last files and then the entry.
		await until(() => !existsSync(program.folder), 90_000, `${program.folder} to be gone`, 1000).catch(error => {
			const left = readdirSync(program.folder, { recursive: true }).map(String);
			throw new Error(`${error.message}; ${left.length} left, for example ${left.slice(0, 5).join(', ')}`);
		});
		await until(async () => !(await installedPrograms()).some(e => e.key.toLowerCase() === program.uninstallKey.toLowerCase()), 30_000, `the entry of ${program.name} in Windows' list to go`, 1000);
		return seconds;
	}
}

/** What Windows lists as installed for this user, by key. @returns {Promise<{ key: string, name: string, version: string, folder: string, uninstall: string }[]>} */
export async function installedPrograms() {
	return await powershell(`$k='HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall'; $r=@(); if (Test-Path $k) { $r=@(Get-ChildItem $k | ForEach-Object { $p=Get-ItemProperty -LiteralPath $_.PSPath; [ordered]@{ key=$_.PSChildName; name="$($p.PSObject.Properties['DisplayName'].Value)"; version="$($p.PSObject.Properties['DisplayVersion'].Value)"; folder="$($p.PSObject.Properties['InstallLocation'].Value)"; uninstall="$($p.PSObject.Properties['UninstallString'].Value)" } }) }; ConvertTo-Json -Compress -InputObject $r`) ?? [];
}

/** Size of a folder in bytes and its number of files. @param {string} folder */
export function folderSize(folder) {
	let bytes = 0;
	let files = 0;
	for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
		if (entry.isFile()) {
			bytes += statSync(path.join(entry.parentPath, entry.name)).size;
			files++;
		}
	}
	return { bytes, files };
}
