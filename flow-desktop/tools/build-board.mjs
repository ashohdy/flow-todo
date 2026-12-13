// Builds app/Flow.html (the board) from board/head.html + board/body.html with the quick-add parser
// (board/parse.html), the team UI (board/team.js) and the profile (board/profile.js) inlined, and app/parse.js (the same parser, for the pin's quick-add box).
// Then checks that every script in them parses.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const at = p => fileURLToPath(new URL(`../${p}`, import.meta.url));
const read = p => readFileSync(at(p), 'utf8').replace(/\r\n/g, '\n');

const parseBlock = read('board/parse.html').trim();
const body = read('board/body.html');
for (const m of ['<!--FLOW-PARSE-->', '/*FLOW-TEAM*/', '/*FLOW-PROFILE*/']) if (!body.includes(m)) throw new Error(`board/body.html lost its ${m} marker`);
const html = read('board/head.html') + body.replace('<!--FLOW-PARSE-->', () => parseBlock).replace('/*FLOW-TEAM*/', () => read('board/team.js').trimEnd())
  .replace('/*FLOW-PROFILE*/', () => read('board/profile.js').trimEnd());
writeFileSync(at('app/Flow.html'), html, { encoding: 'utf8' });

const src = parseBlock.slice(parseBlock.indexOf('/*PARSE-START*/'), parseBlock.indexOf('/*PARSE-END*/') + 13);
writeFileSync(at('app/parse.js'), `// Generated from board/parse.html by tools/build-board.mjs. Do not edit.\n${src}\nwindow.FlowParse = FlowParse;\n`);

let n = 0;
for (const [, code] of html.matchAll(/<script(?: id="flow-parse")?>([\s\S]*?)<\/script>/g)) { new vm.Script(code); n++; }
new vm.Script(read('app/parse.js'));
console.log(`app/Flow.html (${(html.length / 1024).toFixed(0)} KB, ${n} scripts) and app/parse.js built, syntax OK`);
