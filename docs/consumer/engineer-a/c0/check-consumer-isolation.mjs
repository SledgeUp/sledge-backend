#!/usr/bin/env node
// Consumer dependency exclusion check (Engineer A, C0 proposal for B to wire into consumer CI).
// Fails if any consumer package reaches a legacy hackathon integration through:
//   1. a declared dependency, followed transitively through @vertigo/* workspace packages;
//   2. an import specifier in its source files;
//   3. the installed dependency tree (pnpm list);
//   4. an environment template naming a legacy integration variable.
// Usage: node docs/consumer/engineer-a/c0/check-consumer-isolation.mjs
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(import.meta.url), '../../../../..');
const CONSUMER = ['consumer-web', 'consumer-api', 'consumer-contracts', 'prediction-core', 'consumer-chain', 'server'];
// Third-party SDKs of the four hackathon integrations, and every legacy workspace package.
const DENY = /^(@1inch\/|@uniswap\/|@worldcoin\/|@ensdomains\/|permit2($|\/)|@vertigo\/(protocol-client|contracts|lopmm-core|ens|api|api-host|interfaces|web|admin|bots|cre)($|\/))/;
const ENV_DENY = /^(?:NEXT_PUBLIC_)?(?:WORLD|WLD|ENS|AQUA|SWAPVM|UNISWAP|PERMIT2|ROUTER|ONEINCH|LOPMM)[A-Z0-9_]*=/m;

const pkgDir = new Map();
for (const dir of readdirSync(join(root, 'packages'))) {
  const file = join(root, 'packages', dir, 'package.json');
  if (existsSync(file)) pkgDir.set(JSON.parse(readFileSync(file, 'utf8')).name, join(root, 'packages', dir));
}

const problems = [];
const seen = new Set();
function walkPackage(dir, via) {
  if (seen.has(dir)) return;
  seen.add(dir);
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  for (const dep of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies })) {
    if (DENY.test(dep)) problems.push(`${via} -> ${pkg.name} declares ${dep}`);
    if (dep.startsWith('@vertigo/') && pkgDir.has(dep)) walkPackage(pkgDir.get(dep), `${via} -> ${pkg.name}`);
  }
  for (const file of sourceFiles(join(dir, 'src'))) {
    const text = readFileSync(file, 'utf8');
    for (const [, spec] of text.matchAll(/(?:from\s*|import\s*\(\s*|require\s*\(\s*)['"]([^'"]+)['"]/g)) {
      if (DENY.test(spec)) problems.push(`${file.slice(root.length + 1)} imports ${spec}`);
    }
  }
  for (const env of ['.env.example', '.env.local.example']) {
    const file = join(dir, env);
    if (existsSync(file) && ENV_DENY.test(readFileSync(file, 'utf8'))) problems.push(`${file.slice(root.length + 1)} names a legacy integration variable`);
  }
}
function* sourceFiles(dir) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* sourceFiles(path);
    else if (/\.(c|m)?(t|j)sx?$/.test(name)) yield path;
  }
}

const present = CONSUMER.filter((name) => existsSync(join(root, 'packages', name, 'package.json')));
for (const name of present) walkPackage(join(root, 'packages', name), name);

// Installed tree: catches a third-party package that pulls a legacy SDK transitively.
let treeChecked = 0;
try {
  const filters = present.flatMap((name) => ['--filter', JSON.parse(readFileSync(join(root, 'packages', name, 'package.json'), 'utf8')).name]);
  const out = execFileSync('pnpm', [...filters, 'list', '--depth', 'Infinity', '--json'], { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20 });
  const visit = (deps, path) => {
    for (const [name, info] of Object.entries(deps ?? {})) {
      treeChecked++;
      if (DENY.test(name)) problems.push(`installed tree: ${[...path, name].join(' > ')}`);
      visit(info.dependencies, [...path, name]);
    }
  };
  for (const project of JSON.parse(out)) visit({ ...project.dependencies, ...project.devDependencies }, [project.name]);
} catch (error) {
  problems.push(`could not read the installed dependency tree: ${error.message.split('\n')[0]}`);
}

if (problems.length) {
  console.error(`Consumer isolation FAILED (${problems.length}):\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log(`Consumer isolation OK: ${present.join(', ')}; ${seen.size} workspace packages and ${treeChecked} installed dependency nodes checked.`);
