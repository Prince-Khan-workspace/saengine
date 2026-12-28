// The soil results of a project as one engine works them out, for the gate to compare with.
//   node answers.mjs <python.exe> <project folder> <out.json>
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { soilAnswers } from './lib/engine.mjs';

const [python, project, out] = process.argv.slice(2);
if (!out) {
	console.error('usage: node answers.mjs <python.exe> <project folder> <out.json>');
	process.exit(2);
}
const answers = await soilAnswers(path.resolve(python), path.resolve(project));
writeFileSync(out, JSON.stringify(answers, undefined, '\t'));
console.log(`${out}: ${Object.keys(answers).join(', ')}`);
