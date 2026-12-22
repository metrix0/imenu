// Cleanup is driven only by successfully accepted local integrations.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const norm = p => path.resolve(p).toLowerCase();
const inside = (child, parent) => norm(child).startsWith(norm(parent) + path.sep);
const validSha = s => /^[a-f0-9]{40}$/i.test(s || '');
const run = (cwd, ...args) => {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024 });
    if (result.error) throw result.error;
    return { code: result.status, out: result.stdout || '', err: result.stderr || '' };
};
const git = (cwd, ...args) => {
    const r = run(cwd, ...args);
    if (r.code !== 0) throw new Error('git ' + args[0] + ': ' + r.err.trim());
    return r.out.trim();
};
const queueDir = common => path.join(common, 'codex-cleanup-queue');

export function queueAcceptedWorktree(common, state, { acceptedAt = Date.now(), archiveOnly = false } = {}) {
    if (!validSha(state.source) || !validSha(state.integrated) || !path.isAbsolute(state.sourceWorktree)) {
        throw new Error('Invalid accepted worktree state');
    }
    const dir = queueDir(common);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, state.source + '.json');
    const temp = file + '.' + process.pid + '.tmp';
    fs.writeFileSync(temp, JSON.stringify({
        source: state.source, integrated: state.integrated,
        worktree: path.resolve(state.sourceWorktree), acceptedAt, archiveOnly
    }) + '\n', { flag: 'wx' });
    fs.renameSync(temp, file);
}

function registered(primary) {
    return git(primary, '-c', 'core.quotePath=false', 'worktree', 'list', '--porcelain').split(/\r?\n\r?\n/).map(record => {
        const fields = record.split(/\r?\n/);
        const root = fields.find(f => f.startsWith('worktree '));
        return root ? { path: root.slice(9), locked: fields.some(f => f === 'locked' || f.startsWith('locked ')) } : null;
    }).filter(Boolean);
}
function status(worktree) {
    const result = run(worktree, 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignored=matching');
    if (result.code !== 0) throw new Error('Cannot inspect worktree status');
    return result.out.split('\0').filter(Boolean);
}
function isInUse(worktree) {
    if (process.platform !== 'win32') return false;
    const ps = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
        '$p=$env:CODEX_CLEANUP_CHECK_PATH; $q=$p.Replace("\\","/"); $hit=Get-CimInstance Win32_Process | Where-Object {$_.ProcessId -ne $PID -and $_.CommandLine -and ($_.CommandLine.IndexOf($p,[StringComparison]::OrdinalIgnoreCase) -ge 0 -or $_.CommandLine.IndexOf($q,[StringComparison]::OrdinalIgnoreCase) -ge 0)} | Select-Object -First 1; if($hit){exit 1}; exit 0'
    ], { env: { ...process.env, CODEX_CLEANUP_CHECK_PATH: path.resolve(worktree) }, windowsHide: true, timeout: 15000 });
    return ps.status !== 0;
}
function sharedDependency(roots, target) {
    return roots.some(root => {
        if (norm(root.path) === norm(target)) return false;
        const modules = path.join(root.path, 'node_modules');
        try {
            if (!fs.lstatSync(modules).isSymbolicLink()) return false;
            const resolved = fs.realpathSync(modules);
            return inside(resolved, target) || norm(resolved) === norm(target);
        } catch { return false; }
    });
}
const generated = new Set(['node_modules', '.next']);
function isGeneratedNextEnv(worktree) {
    try {
        const file = path.join(worktree, 'next-env.d.ts');
        const stat = fs.lstatSync(file);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 2048) return false;
        const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').trimEnd();
        return /^\/\/\/ <reference types="next" \/>\n\/\/\/ <reference types="next\/image-types\/global" \/>\n(?:import "\.\/\.next\/(?:dev\/)?types\/routes\.d\.ts";\n)?\n\/\/ NOTE: This file should not be edited\n\/\/ see https:\/\/nextjs\.org\/docs\/app\/api-reference\/config\/typescript for more information\.$/.test(text);
    } catch { return false; }
}
function generatedOnly(entries, worktree) {
    return entries.every(entry => {
        if (!entry.startsWith('!! ')) return false;
        const name = entry.slice(3).replace(/\/$/, '');
        return generated.has(name) || (name === 'next-env.d.ts' && isGeneratedNextEnv(worktree));
    });
}

// Old integration helpers did not write acceptance records. Reconcile bounded batches
// using Git evidence, but archive (never delete) inferred legacy completions.
export function reconcileUnqueuedWorktrees({ primary, common, workspaceRoot,
    now = Date.now(), staleMs = 60 * 60 * 1000, limit = 5, inUse = isInUse } = {}) {
    const messages = [];
    const lease = path.join(common, 'codex-integration-lease');
    const operation = path.join(common, 'codex-integration-operation');
    if (!fs.existsSync(workspaceRoot) || fs.existsSync(lease) || fs.existsSync(operation)
        || git(primary, 'branch', '--show-current') !== 'preview') return messages;
    const tip = git(primary, 'rev-parse', 'refs/heads/preview');
    const dir = queueDir(common);
    const queued = new Set();
    if (fs.existsSync(dir)) {
        for (const name of fs.readdirSync(dir).filter(n => /^[a-f0-9]{40}\.json$/i.test(n))) {
            try {
                const record = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
                queued.add(norm(record.worktree));
            } catch { /* Invalid records are left to the regular cleanup guard. */ }
        }
    }
    const roots = registered(primary);
    const stale = roots.filter(root => {
        if (root.locked || norm(path.dirname(root.path)) !== norm(workspaceRoot)
            || norm(root.path) === norm(primary) || queued.has(norm(root.path))) return false;
        try {
            const stat = fs.statSync(root.path);
            return now - Math.max(stat.birthtimeMs, stat.mtimeMs) >= staleMs
                && fs.statSync(path.join(root.path, '.git')).isFile();
        } catch { return false; }
    }).sort((a, b) => a.path.localeCompare(b.path));
    if (!stale.length) return messages;
    // Rotate through candidates, including unaccepted ones, so no fixed prefix monopolizes scans.
    const start = (Math.floor(now / (5 * 60 * 1000)) * limit) % stale.length;
    const selected = Array.from({ length: Math.min(limit, stale.length) },
        (_, index) => stale[(start + index) % stale.length]);
    let cherryPicked;
    for (const root of selected) {
        try {
            if (fs.existsSync(lease) || fs.existsSync(operation)) break;
            const source = git(root.path, 'rev-parse', 'HEAD');
            if (!validSha(source) || fs.existsSync(path.join(dir, source + '.json'))) continue;
            const commit = git(root.path, 'rev-list', '--parents', '-n', '1', source).split(/\s+/);
            if (commit.length !== 2) continue;
            const metadata = git(root.path, 'rev-parse', '--path-format=absolute', '--git-dir');
            const lastIndexChange = fs.existsSync(path.join(metadata, 'index'))
                ? fs.statSync(path.join(metadata, 'index')).mtimeMs : 0;
            const created = fs.statSync(root.path).birthtimeMs;
            const commitTime = Number(git(root.path, 'show', '-s', '--format=%ct', source)) * 1000;
            // A newly created idle worktree on an existing preview commit is not an accepted task.
            if (!Number.isFinite(commitTime) || commitTime < Math.floor(created / 1000) * 1000
                || now - Math.max(lastIndexChange, commitTime) < staleMs) continue;
            const ancestor = run(primary, 'merge-base', '--is-ancestor', source, tip).code;
            let integrated;
            if (ancestor === 0) {
                if (commitTime <= Math.floor(created / 1000) * 1000) continue;
                // Exact commit in preview is insufficient by itself: prove a cherry-pick from the reflog.
                cherryPicked ||= new Set(git(primary, 'reflog', 'show', '-n', '200',
                    '--format=%H%x09%gs', 'refs/heads/preview').split(/\r?\n/)
                    .filter(line => line.includes('\tcherry-pick: ')).map(line => line.split('\t')[0]));
                if (!cherryPicked.has(source)) continue;
                integrated = source;
            } else if (ancestor === 1) {
                // Limit the patch-equivalence check to the worktree's single candidate commit.
                const cherry = run(primary, 'cherry', tip, source, commit[1]);
                if (cherry.code !== 0 || cherry.out.trim() !== '- ' + source) continue;
                integrated = tip;
            } else continue;
            if (inUse(root.path) || status(root.path).some(entry => !entry.startsWith('!! '))) continue;
            // Serialize only the final record write with integration. A recovered worktree retains
            // everything in its archive because the historical QA acceptance cannot be proven.
            try { fs.mkdirSync(operation); } catch (error) { if (error.code === 'EEXIST') break; throw error; }
            try {
                if (fs.existsSync(lease) || git(primary, 'rev-parse', 'refs/heads/preview') !== tip
                    || git(root.path, 'rev-parse', 'HEAD') !== source
                    || fs.existsSync(path.join(dir, source + '.json'))) continue;
                queueAcceptedWorktree(common, { source, integrated, sourceWorktree: root.path },
                    { acceptedAt: now - 30 * 60 * 1000, archiveOnly: true });
                messages.push('Reconciled legacy worktree ' + path.basename(root.path) + ' (archive only)');
            } finally { fs.rmdirSync(operation); }
        } catch (error) {
            messages.push('Legacy reconciliation deferred ' + path.basename(root.path) + ': ' + error.message);
        }
    }
    return messages;
}

export function cleanupAcceptedWorktrees({ primary, common, archiveRoot, now = Date.now(),
    graceMs = 30 * 60 * 1000, inUse = isInUse, maxItems = 5 } = {}) {
    const dir = queueDir(common);
    if (!fs.existsSync(dir)) return [];
    const results = [];
    const lease = path.join(common, 'codex-integration-lease');
    const operation = path.join(common, 'codex-integration-operation');
    if (fs.existsSync(lease) || fs.existsSync(operation)) return ['Integration busy: cleanup deferred.'];
    if (git(primary, 'branch', '--show-current') !== 'preview') return ['Primary checkout not on preview: cleanup deferred.'];
    let count = 0;
    for (const name of fs.readdirSync(dir).filter(n => /^[a-f0-9]{40}\.json$/i.test(n))) {
        if (count >= maxItems || fs.existsSync(lease) || fs.existsSync(operation)) break;
        const file = path.join(dir, name);
        try {
            const item = JSON.parse(fs.readFileSync(file, 'utf8'));
            if (!validSha(item.source) || name !== item.source + '.json' || !validSha(item.integrated)
                || !path.isAbsolute(item.worktree) || !Number.isFinite(item.acceptedAt) || norm(item.worktree) === norm(primary)) {
                throw new Error('Invalid cleanup record; preserved');
            }
            if (now - item.acceptedAt < graceMs) continue;
            const dest = path.join(archiveRoot, path.basename(item.worktree) + '-' + item.source.slice(0, 12));
            if (norm(dest) === norm(item.worktree) || inside(dest, item.worktree)) throw new Error('Invalid archive destination');
            let roots = registered(primary);
            const original = roots.find(root => norm(root.path) === norm(item.worktree));
            const archived = roots.find(root => norm(root.path) === norm(dest));
            if (!original && !archived) {
                if (!fs.existsSync(item.worktree) && !fs.existsSync(dest)) fs.unlinkSync(file);
                continue;
            }
            if (original && archived) throw new Error('Both source and archive exist; preserved');
            let current = original || archived;
            if (current.locked || !fs.existsSync(current.path) || inUse(current.path) || sharedDependency(roots, current.path)) continue;
            if (run(primary, 'merge-base', '--is-ancestor', item.integrated, 'refs/heads/preview').code !== 0) continue;
            if (git(current.path, 'rev-parse', 'HEAD') !== item.source) continue;
            let entries = status(current.path);
            if (entries.some(entry => !entry.startsWith('!! '))) continue;
            count++;
            // Keep the accepted source commit recoverable even for detached worktrees.
            git(primary, 'update-ref', 'refs/codex/accepted/' + item.source, item.source);
            if (original) {
                // Move before deleting any generated files. Git updates its worktree metadata.
                // Serialize the short relocation against the integration helper.
                try { fs.mkdirSync(operation); } catch (error) { if (error.code === 'EEXIST') continue; throw error; }
                try {
                    if (fs.existsSync(lease) || fs.existsSync(dest) || git(current.path, 'rev-parse', 'HEAD') !== item.source
                        || status(current.path).some(entry => !entry.startsWith('!! '))) continue;
                    fs.mkdirSync(archiveRoot, { recursive: true });
                    git(primary, 'worktree', 'move', current.path, dest);
                } finally { fs.rmdirSync(operation); }
                current = { path: dest, locked: false };
                results.push('Archived accepted worktree ' + path.basename(item.worktree));
            }
            entries = status(current.path);
            if (entries.some(entry => !entry.startsWith('!! '))) continue;
            // Legacy reconciliation has Git history evidence, not an explicit acceptance record.
            // Preserve its entire worktree; only explicit acceptance permits permanent cleanup.
            if (item.archiveOnly === true) {
                fs.unlinkSync(file);
                results.push('Preserved reconciled legacy worktree in ' + current.path);
                continue;
            }
            // Unknown ignored material may be valuable. Preserve the entire archive.
            if (!generatedOnly(entries, current.path)) {
                fs.unlinkSync(file);
                results.push('Preserved ignored files in ' + current.path);
                continue;
            }
            if (inUse(current.path) || sharedDependency(registered(primary), current.path)) continue;
            // Delete only explicitly ignored, untracked generated directories in the relocated worktree.
            for (const entry of entries) {
                const relative = entry.slice(3).replace(/\/$/, '');
                if (git(current.path, 'ls-files', '--', relative)) throw new Error('Generated path has tracked files; preserved');
                const target = path.join(current.path, relative);
                const stat = fs.lstatSync(target);
                if (relative === 'next-env.d.ts') {
                    // Re-check the exact generated template immediately before removal.
                    if (!isGeneratedNextEnv(current.path)) throw new Error('Non-generated next-env.d.ts; preserved');
                    fs.unlinkSync(target);
                } else if (stat.isSymbolicLink()) {
                    // On Windows a junction must be removed without traversing it.
                    if (process.platform === 'win32') fs.rmdirSync(target);
                    else fs.unlinkSync(target);
                } else if (stat.isDirectory()) {
                    fs.rmSync(target, { recursive: true, force: false, maxRetries: 2, retryDelay: 100 });
                } else {
                    throw new Error('Unexpected generated path type; preserved');
                }
            }
            if (status(current.path).length !== 0 || git(current.path, 'rev-parse', 'HEAD') !== item.source) continue;
            git(primary, 'worktree', 'remove', current.path); // never force
            fs.unlinkSync(file);
            results.push('Removed clean accepted worktree ' + path.basename(item.worktree));
        } catch (error) {
            results.push('Deferred ' + name + ': ' + error.message);
        }
    }
    return results;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    try {
        const primary = git(process.cwd(), 'rev-parse', '--show-toplevel');
        const common = git(primary, 'rev-parse', '--path-format=absolute', '--git-common-dir');
        const archiveRoot = path.join(os.homedir(), 'Documents', 'iMenu-Codex-Archive', 'accepted');
        for (const message of cleanupAcceptedWorktrees({ primary, common, archiveRoot })) console.log(message);
        const workspaceRoot = path.join(os.homedir(), 'Documents', 'ChatGPT', 'iM');
        for (const message of reconcileUnqueuedWorktrees({ primary, common, workspaceRoot })) console.log(message);
    } catch (error) { console.error(error.message); process.exitCode = 1; }
}
