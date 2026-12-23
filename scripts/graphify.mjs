import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = resolve(root, 'graphify-out');
const graph = resolve(output, 'graph.json');
const artifacts = [graph, resolve(output, 'GRAPH_REPORT.md'), resolve(output, 'graph.html')];
const stamp = resolve(output, '.barivara-source-sha256');
const [command, ...args] = process.argv.slice(2);

function run(program, arguments_, options = {}) {
  const result = spawnSync(program, arguments_, { cwd: root, stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function sourceHash() {
  const result = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', 'apps/', '.gitignore'], {
    cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
  });
  if (result.status !== 0) throw new Error('Unable to list application sources');
  const files = [...new Set(result.stdout.split('\0').filter(Boolean))].sort();
  const hash = createHash('sha256');
  for (const file of files) {
    const graphInput = /\.(?:ts|tsx|js|jsx|mjs|cjs|prisma|sql|css|json|md)$/.test(file);
    const ignoreConfig = file.endsWith('.gitignore') || file.endsWith('.graphifyignore');
    if ((!graphInput && !ignoreConfig) || !existsSync(resolve(root, file))) continue;
    hash.update(file).update('\0').update(readFileSync(resolve(root, file))).update('\0');
  }
  return hash.digest('hex');
}

function fresh() {
  return artifacts.every(existsSync) && existsSync(stamp) && readFileSync(stamp, 'utf8').trim() === sourceHash();
}

try {
  if (command === 'refresh') {
    const before = sourceHash();
    run('graphify', ['update', resolve(root, 'apps'), ...args], {
      env: { ...process.env, GRAPHIFY_OUT: output, GRAPHIFY_NO_TIPS: '1' },
    });
    if (!artifacts.every(existsSync) || sourceHash() !== before) throw new Error('Application sources changed during graph generation; rerun refresh.');
    writeFileSync(stamp, `${before}\n`);
  } else if (command === 'status') {
    if (!fresh()) {
      console.log('Graph missing or stale. Run npm run graph:refresh.');
      process.exitCode = 1;
    } else {
      console.log('Graph matches the current application sources.');
    }
  } else if (command === 'query') {
    if (!fresh()) console.warn('Graph missing or stale. Refresh before relying on results.');
    if (!existsSync(graph)) throw new Error('Run npm run graph:refresh first.');
    if (!args.length) throw new Error('Provide a Graphify question after --.');
    run('graphify', ['query', ...args, '--graph', graph]);
  } else {
    throw new Error('Use graph:refresh, graph:status, or graph:query.');
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
