import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { changedRoutes, checkRoutes } from './codex-routes.mjs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test } from 'node:test';

const helper = fileURLToPath(new URL('./codex-integrate.mjs', import.meta.url));

function git(cwd, ...args) {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr || result.error?.message);
    return result.stdout.trim();
}

function integrate(cwd, ...args) {
    const result = spawnSync(process.execPath, [helper, ...args], { cwd, encoding: 'utf8' });
    return { status: result.status, output: result.stdout + result.stderr };
}

function fixture(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-preview-test-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const repo = path.join(root, 'local');
    const remote = path.join(root, 'remote.git');
    git(root, 'init', '--bare', remote);
    git(root, 'init', '-b', 'preview', repo);
    git(repo, 'config', 'user.name', 'Preview test');
    git(repo, 'config', 'user.email', 'preview-test@example.invalid');
    git(repo, 'config', 'core.logAllRefUpdates', 'true');
    git(repo, 'remote', 'add', 'origin', remote);
    fs.mkdirSync(path.join(repo, 'tests', 'e2e'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'tests', 'e2e', 'menu-editor-layout.cjs'),
        "console.log('Fixture QA ran'); process.exit(1);\n");

    function commit(contents, message) {
        fs.writeFileSync(path.join(repo, 'app.txt'), contents);
        git(repo, 'add', '.');
        git(repo, 'commit', '-m', message);
        return git(repo, 'rev-parse', 'HEAD');
    }
    const base = commit('base\n', 'Base');
    const published = commit('published\n', 'Published change');
    git(repo, 'push', 'origin', 'preview');
    const local = commit('accepted local work\n', 'Accepted local change');

    function replaceRemote(revision) {
        // The fixture models GitHub's reset using only its temporary bare repo.
        git(repo, 'push', '--force-with-lease=refs/heads/preview:' + published, remote, revision + ':refs/heads/preview');
    }
    function snapshot(parent = base) {
        const tree = git(repo, 'rev-parse', published + '^{tree}');
        const revision = git(repo, 'commit-tree', tree, '-p', parent, '-m', 'Preview squash');
        replaceRemote(revision);
        return revision;
    }
    function publish() {
        return integrate(repo, 'publish');
    }
    function assertCleanAndUnlocked() {
        assert.equal(git(repo, 'status', '--porcelain'), '');
        for (const lock of ['codex-integration-lease', 'codex-integration-operation']) {
            assert.equal(fs.existsSync(path.join(repo, '.git', lock)), false);
        }
    }
    return { repo, remote, base, published, local, commit, snapshot, replaceRemote, publish, assertCleanAndUnlocked };
}

test('publishes after a squash reset, preserving the accepted tree and both histories', t => {
    const f = fixture(t);
    const remoteSnapshot = f.snapshot();
    // Also model a previous failed publication that already fetched the reset.
    git(f.repo, 'fetch', 'origin');
    const result = f.publish();
    assert.equal(result.status, 0, result.output);
    assert.match(result.output, /RECONCILED/);
    assert.doesNotMatch(result.output, /Fixture QA ran/);
    const head = git(f.repo, 'rev-parse', 'HEAD');
    assert.equal(git(f.repo, 'show', '-s', '--format=%P', head), `${f.local} ${remoteSnapshot}`);
    assert.equal(git(f.repo, 'rev-parse', 'HEAD^{tree}'), git(f.repo, 'rev-parse', f.local + '^{tree}'));
    assert.equal(git(f.remote, 'rev-parse', 'refs/heads/preview'), head);
    f.assertCleanAndUnlocked();
});

test('blocks an unverified remote tree without changing either branch', t => {
    const f = fixture(t);
    git(f.repo, 'switch', '-c', 'remote-change', f.base);
    const unexpected = f.commit('different remote content\n', 'Remote change');
    git(f.repo, 'switch', 'preview');
    f.replaceRemote(unexpected);
    const result = f.publish();
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /different or unverified contents/);
    assert.equal(git(f.repo, 'rev-parse', 'HEAD'), f.local);
    assert.equal(git(f.remote, 'rev-parse', 'refs/heads/preview'), unexpected);
    f.assertCleanAndUnlocked();
});

test('blocks ordinary remote advancement even when its tree is unchanged', t => {
    const f = fixture(t);
    const remoteHead = f.snapshot(f.published);
    const result = f.publish();
    assert.equal(result.status, 1, result.output);
    assert.equal(git(f.repo, 'rev-parse', 'HEAD'), f.local);
    assert.equal(git(f.remote, 'rev-parse', 'refs/heads/preview'), remoteHead);
    f.assertCleanAndUnlocked();
});

test('publishes ordinary local changes without running the menu editor regression', t => {
    const f = fixture(t);
    const result = f.publish();
    assert.equal(result.status, 0, result.output);
    assert.doesNotMatch(result.output, /Fixture QA ran|RECONCILED/);
    assert.equal(git(f.remote, 'rev-parse', 'refs/heads/preview'), f.local);
    f.assertCleanAndUnlocked();
});

test('accepts menu-related changes locally without running the menu editor regression', t => {
    const f = fixture(t);
    const task = path.join(path.dirname(f.repo), 'task');
    git(f.repo, 'worktree', 'add', '--detach', task, f.local);
    fs.writeFileSync(path.join(task, 'package.json'), '{}\n');
    git(task, 'add', 'package.json');
    git(task, 'commit', '-m', 'Menu-related change');
    const source = git(task, 'rev-parse', 'HEAD');
    const begun = integrate(task, 'begin', source);
    assert.equal(begun.status, 0, begun.output);
    const integrated = git(f.repo, 'rev-parse', 'HEAD');
    const accepted = integrate(task, 'accept', source);
    assert.equal(accepted.status, 0, accepted.output);
    assert.doesNotMatch(accepted.output, /Fixture QA ran/);
    assert.equal(git(f.repo, 'rev-parse', 'HEAD'), integrated);
    assert.equal(git(f.remote, 'rev-parse', 'refs/heads/preview'), f.published);
    f.assertCleanAndUnlocked();
});

test('checks only changed entries, including both sides of renames and dynamic handlers', async () => {
    const routes = changedRoutes([
        'M', 'app/painel/clientes/page.tsx', 'M', 'components/Widget.tsx',
        'D', 'app/api/old/route.ts', 'A', 'app/api/(extra)/orders/[id]/route.ts',
        'M', 'app/api/orders/route.test.ts', 'A', 'app/(new)/page.tsx', 'D', 'app/(old)/page.tsx',
    ]);
    const calls = [];
    await checkRoutes(routes, async (url, { method, redirect }) => {
        calls.push([method, url, redirect]);
        if (url.endsWith('/old')) return new Response(null, { status: 400 });
        return method === 'OPTIONS'
            ? new Response(null, { status: 204, headers: { Allow: 'POST, OPTIONS' } })
            : new Response(null);
    }, async () => {});
    assert.deepEqual(calls, [
        ['HEAD', 'http://localhost:3000/painel/clientes', 'manual'],
        ['OPTIONS', 'http://localhost:3000/api/old', 'manual'],
        ['OPTIONS', 'http://localhost:3000/api/orders/00000000-0000-4000-8000-000000000000', 'manual'],
        ['HEAD', 'http://localhost:3000/', 'manual'],
    ]);
});

test('retries stale HTML and connection errors, then stops immediately on registration', async () => {
    const waits = [];
    let calls = 0;
    await checkRoutes(changedRoutes(['A', 'app/api/customers/blocks/route.ts']), async () => {
        if (++calls === 1) throw new Error('offline');
        if (calls === 2) return new Response('missing', { status: 404 });
        return new Response(null, { status: 204, headers: { Allow: 'GET, OPTIONS' } });
    }, async ms => waits.push(ms));
    assert.deepEqual(waits, [300, 900]);
});

test('diagnoses stale routes after unlocking, preserving the integrated commit for a safe recheck', t => {
    const f = fixture(t);
    const task = path.join(path.dirname(f.repo), 'route-task');
    git(f.repo, 'worktree', 'add', '--detach', task, f.local);
    fs.mkdirSync(path.join(task, 'app/api/customers/blocks'), { recursive: true });
    fs.writeFileSync(path.join(task, 'app/api/customers/blocks/route.ts'), 'export function GET() {}');
    git(task, 'add', '.');
    git(task, 'commit', '-m', 'Customer blocks');
    const mock = path.join(path.dirname(f.repo), 'fetch.mjs');
    fs.writeFileSync(mock, `
        import fs from 'node:fs';
        globalThis.fetch = async () => {
            if (fs.existsSync(${JSON.stringify(path.join(f.repo, '.git/codex-integration-operation'))})) throw Error('locked');
            return process.argv[2] === 'submit' ? new Response('html', {status:404, headers:{'content-type':'text/html'}})
                : new Response(null, {status:204, headers:{Allow:'OPTIONS, GET'}});
        };`);
    const invoke = (...args) => spawnSync(process.execPath, ['--import', pathToFileURL(mock).href, helper, ...args], { cwd: task, encoding: 'utf8' });
    const result = invoke('submit', git(task, 'rev-parse', 'HEAD'), f.local);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /customers\/blocks.*404 text\/html/);
    assert.doesNotMatch(result.stdout, /ACCEPTED LOCALLY/);
    f.assertCleanAndUnlocked();
    const integrated = git(f.repo, 'rev-parse', 'HEAD');
    assert.notEqual(integrated, f.local);
    const retry = invoke('check-routes', integrated);
    assert.equal(retry.status, 0, retry.stderr);
    assert.match(retry.stdout, /Verified 1/);
    assert.equal(git(f.repo, 'rev-parse', 'HEAD'), integrated);
});

function candidate(f, name, file = name + '.txt') {
    const task = path.join(path.dirname(f.repo), name);
    git(f.repo, 'worktree', 'add', '--detach', task, f.local);
    fs.writeFileSync(path.join(task, file), name);
    git(task, 'add', file);
    git(task, 'commit', '-m', name);
    return { task, source: git(task, 'rev-parse', 'HEAD') };
}

test('submits independently tested candidates without keeping a QA lease', t => {
    const f = fixture(t);
    const first = candidate(f, 'first');
    const second = candidate(f, 'second');
    const accepted = integrate(first.task, 'submit', first.source, f.local);
    assert.equal(accepted.status, 0, accepted.output);
    f.assertCleanAndUnlocked();
    const updated = git(f.repo, 'rev-parse', 'HEAD');
    const stale = integrate(second.task, 'submit', second.source, f.local);
    assert.equal(stale.status, 1, stale.output);
    assert.match(stale.output, /changed since review/);
    f.assertCleanAndUnlocked();
    const reviewed = integrate(second.task, 'submit', second.source, updated);
    assert.equal(reviewed.status, 0, reviewed.output);
    assert.equal(fs.readFileSync(path.join(f.repo, 'first.txt'), 'utf8'), 'first');
    assert.equal(fs.readFileSync(path.join(f.repo, 'second.txt'), 'utf8'), 'second');
    assert.equal(git(f.remote, 'rev-parse', 'refs/heads/preview'), f.published);
    f.assertCleanAndUnlocked();
});

test('requires isolated reconciliation for concurrent overlapping changes', t => {
    const f = fixture(t);
    const first = candidate(f, 'first', 'app.txt');
    const second = candidate(f, 'second', 'app.txt');
    assert.equal(integrate(first.task, 'submit', first.source, f.local).status, 0);
    const updated = git(f.repo, 'rev-parse', 'HEAD');
    const result = integrate(second.task, 'submit', second.source, updated);
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /Concurrent changes overlap/);
    assert.equal(git(f.repo, 'rev-parse', 'HEAD'), updated);
    f.assertCleanAndUnlocked();
});

test('explicit publish waits for a legacy lease and takes priority over a ready candidate', async t => {
    const f = fixture(t);
    const first = candidate(f, 'first');
    const next = candidate(f, 'next');
    assert.equal(integrate(first.task, 'begin', first.source).status, 0);
    const integrated = git(f.repo, 'rev-parse', 'HEAD');
    function start(cwd, ...args) {
        const child = spawn(process.execPath, [helper, ...args], { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
        let output = '';
        child.stdout.on('data', data => { output += data; });
        child.stderr.on('data', data => { output += data; });
        const done = new Promise((resolve, reject) => {
            child.on('error', reject);
            child.on('close', code => resolve({ code, output }));
        });
        t.after(() => { if (child.exitCode === null) child.kill(); });
        return { done, child, output: () => output };
    }
    async function waitFor(check) {
        for (let attempts = 0; attempts < 100; attempts++) {
            if (check()) return;
            await new Promise(resolve => setTimeout(resolve, 100));
        }
        assert.fail('Queued integration did not become ready');
    }
    const publishing = start(f.repo, 'publish');
    await waitFor(() => publishing.output().includes('Publish queued'));
    const submission = start(next.task, 'submit', next.source, integrated);
    await waitFor(() => submission.output().includes('Waiting for integration'));
    assert.equal(git(f.remote, 'rev-parse', 'refs/heads/preview'), f.published);
    assert.equal(integrate(first.task, 'accept', first.source).status, 0);
    const published = await publishing.done;
    assert.equal(published.code, 0, published.output);
    const submitted = await submission.done;
    assert.equal(submitted.code, 0, submitted.output);
    assert.equal(git(f.remote, 'rev-parse', 'refs/heads/preview'), integrated);
    assert.notEqual(git(f.repo, 'rev-parse', 'HEAD'), integrated);
    f.assertCleanAndUnlocked();
});

import { cleanupAcceptedWorktrees } from './codex-cleanup.mjs';

function acceptedWorktree(f, name) {
    const task = path.join(path.dirname(f.repo), name);
    git(f.repo, 'worktree', 'add', '--detach', task, 'preview');
    fs.writeFileSync(path.join(task, name + '.txt'), 'candidate\n');
    git(task, 'add', name + '.txt');
    git(task, 'commit', '-m', name);
    const source = git(task, 'rev-parse', 'HEAD');
    const begun = integrate(task, 'begin', source);
    assert.equal(begun.status, 0, begun.output);
    const accepted = integrate(task, 'accept', source);
    assert.equal(accepted.status, 0, accepted.output);
    assert.match(accepted.output, /queued for delayed safe cleanup/);
    return { task, source };
}

function cleanupFixture(f, extra = {}) {
    return cleanupAcceptedWorktrees({
        primary: f.repo, common: path.join(f.repo, '.git'),
        archiveRoot: path.join(path.dirname(f.repo), 'archive'),
        graceMs: 0, inUse: () => false, ...extra
    });
}

test('accepted worktree is cleaned only after grace period and commit is recoverable', t => {
    const f = fixture(t);
    const {task, source} = acceptedWorktree(f, 'cleanup-task');
    assert.deepEqual(cleanupFixture(f, { graceMs: 30 * 60 * 1000 }), []);
    assert.equal(fs.existsSync(task), true);
    const results = cleanupFixture(f);
    assert.match(results.join(' '), /Removed clean accepted worktree/);
    assert.equal(fs.existsSync(task), false);
    assert.equal(git(f.repo, 'rev-parse', 'refs/codex/accepted/' + source), source);
    f.assertCleanAndUnlocked();
});

test('cleanup preserves dirty worktrees and defers active or changed tasks', t => {
    const f = fixture(t);
    const {task} = acceptedWorktree(f, 'cleanup-dirty');
    assert.deepEqual(cleanupFixture(f, { inUse: () => true }), []);
    fs.writeFileSync(path.join(task, 'uncommitted.txt'), 'preserve me');
    assert.deepEqual(cleanupFixture(f), []);
    assert.equal(fs.readFileSync(path.join(task, 'uncommitted.txt'), 'utf8'), 'preserve me');
    git(task, 'add', 'uncommitted.txt');
    git(task, 'commit', '-m', 'new work after acceptance');
    assert.deepEqual(cleanupFixture(f), []);
    assert.equal(fs.existsSync(task), true);
});

test('cleanup removes an ignored dependency junction without touching its target', t => {
    const f = fixture(t);
    fs.appendFileSync(path.join(f.repo, '.git', 'info', 'exclude'), '\nnode_modules\n.next\n');
    const shared = path.join(path.dirname(f.repo), 'shared-dependencies');
    fs.mkdirSync(shared);
    fs.writeFileSync(path.join(shared, 'sentinel.txt'), 'preserve me');
    const {task} = acceptedWorktree(f, 'cleanup-junction');
    fs.symlinkSync(shared, path.join(task, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
    fs.mkdirSync(path.join(task, '.next'));
    fs.writeFileSync(path.join(task, '.next', 'cache'), 'generated');
    const results = cleanupFixture(f);
    assert.match(results.join(' '), /Removed clean accepted worktree/);
    assert.equal(fs.existsSync(task), false);
    assert.equal(fs.readFileSync(path.join(shared, 'sentinel.txt'), 'utf8'), 'preserve me');
});

test('cleanup archives unknown ignored material instead of deleting it', t => {
    const f = fixture(t);
    fs.appendFileSync(path.join(f.repo, '.git', 'info', 'exclude'), '\nprivate.local\n');
    const {task, source} = acceptedWorktree(f, 'cleanup-ignored');
    fs.writeFileSync(path.join(task, 'private.local'), 'preserve me');
    const results = cleanupFixture(f);
    assert.match(results.join(' '), /Preserved ignored files/);
    assert.equal(fs.existsSync(task), false);
    assert.equal(fs.readFileSync(path.join(path.dirname(f.repo), 'archive', 'cleanup-ignored-' + source.slice(0, 12), 'private.local'), 'utf8'), 'preserve me');
});

test('rejected worktrees are never queued', t => {
    const f = fixture(t);
    const task = path.join(path.dirname(f.repo), 'rejected-task');
    git(f.repo, 'worktree', 'add', '--detach', task, 'preview');
    fs.writeFileSync(path.join(task, 'reject.txt'), 'candidate');
    git(task, 'add', 'reject.txt');
    git(task, 'commit', '-m', 'rejected');
    const source = git(task, 'rev-parse', 'HEAD');
    assert.equal(integrate(task, 'begin', source).status, 0);
    assert.equal(integrate(task, 'reject', source).status, 0);
    assert.deepEqual(cleanupFixture(f), []);
    assert.equal(fs.existsSync(task), true);
});

import { reconcileUnqueuedWorktrees } from './codex-cleanup.mjs';

test('legacy reconciliation archives only patch-equivalent tasks and preserves unaccepted work', t => {
    const f = fixture(t);
    const workspaceRoot = path.dirname(f.repo);
    const task = path.join(workspaceRoot, 'legacy-accepted');
    git(f.repo, 'worktree', 'add', '--detach', task, 'preview');
    fs.writeFileSync(path.join(task, 'legacy.txt'), 'accepted legacy change');
    git(task, 'add', 'legacy.txt');
    git(task, 'commit', '-m', 'legacy candidate');
    const source = git(task, 'rev-parse', 'HEAD');
    // Advance preview independently so acceptance cherry-picks to a different commit SHA.
    fs.writeFileSync(path.join(f.repo, 'parallel.txt'), 'parallel');
    git(f.repo, 'add', 'parallel.txt');
    git(f.repo, 'commit', '-m', 'parallel accepted task');
    assert.equal(integrate(task, 'begin', source).status, 0);
    assert.equal(integrate(task, 'accept', source).status, 0);
    const common = path.join(f.repo, '.git');
    fs.unlinkSync(path.join(common, 'codex-cleanup-queue', source + '.json'));
    const unfinished = path.join(workspaceRoot, 'legacy-unfinished');
    git(f.repo, 'worktree', 'add', '--detach', unfinished, 'preview');
    fs.writeFileSync(path.join(unfinished, 'unfinished.txt'), 'not accepted');
    git(unfinished, 'add', 'unfinished.txt');
    git(unfinished, 'commit', '-m', 'unfinished candidate');
    const idle = path.join(workspaceRoot, 'idle');
    git(f.repo, 'worktree', 'add', '--detach', idle, 'preview');
    const archiveRoot = path.join(workspaceRoot, 'archive');
    const now = Date.now() + 2 * 60 * 60 * 1000;
    const options = { primary: f.repo, common, workspaceRoot, now, inUse: () => false };
    assert.match(reconcileUnqueuedWorktrees(options).join(' '), /Reconciled legacy worktree legacy-accepted/);
    const pending = fs.readdirSync(path.join(common, 'codex-cleanup-queue')).filter(x => x.endsWith('.json'));
    assert.deepEqual(pending, [source + '.json']);
    const result = cleanupAcceptedWorktrees({ primary: f.repo, common, archiveRoot, now, inUse: () => false });
    assert.match(result.join(' '), /Preserved reconciled legacy worktree/);
    assert.equal(fs.existsSync(task), false);
    assert.equal(fs.readFileSync(path.join(archiveRoot, 'legacy-accepted-' + source.slice(0, 12), 'legacy.txt'), 'utf8'), 'accepted legacy change');
    assert.equal(fs.existsSync(unfinished), true);
    assert.equal(fs.existsSync(idle), true);
    assert.equal(git(f.repo, 'rev-parse', 'refs/codex/accepted/' + source), source);
});

test('cleanup removes standard ignored Next.js type stub but preserves customized stub', t => {
    const f = fixture(t);
    fs.appendFileSync(path.join(f.repo, '.git', 'info', 'exclude'), '\nnext-env.d.ts\n');
    const standard = '/// <reference types="next" />\n/// <reference types="next/image-types/global" />\nimport "./.next/types/routes.d.ts";\n\n// NOTE: This file should not be edited\n// see https://nextjs.org/docs/app/api-reference/config/typescript for more information.\n';
    const first = acceptedWorktree(f, 'next-env-generated');
    fs.writeFileSync(path.join(first.task, 'next-env.d.ts'), standard);
    assert.match(cleanupFixture(f).join(' '), /Removed clean accepted worktree/);
    assert.equal(fs.existsSync(first.task), false);
    const second = acceptedWorktree(f, 'next-env-custom');
    fs.writeFileSync(path.join(second.task, 'next-env.d.ts'), standard + 'declare const important: string;\n');
    assert.match(cleanupFixture(f).join(' '), /Preserved ignored files/);
    assert.equal(fs.readFileSync(path.join(path.dirname(f.repo), 'archive', 'next-env-custom-' + second.source.slice(0, 12), 'next-env.d.ts'), 'utf8'), standard + 'declare const important: string;\n');
});

test('checked publish sends the frozen revision and keeps newer accepted changes', t => {
    const f = fixture(t);
    const newer = f.commit('new untested changes\n', 'New work');
    const result = integrate(f.repo, 'publish', f.local);
    assert.equal(result.status, 0, result.output);
    assert.equal(git(f.remote, 'rev-parse', 'refs/heads/preview'), f.local);
    assert.equal(git(f.repo, 'rev-parse', 'HEAD'), newer);
    assert.match(result.output, /Newer local changes remain unpublished/);
    f.assertCleanAndUnlocked();
});

test('checked publish reconciles a preview squash without publishing newer local files', t => {
    const f = fixture(t);
    const newer = f.commit('new untested changes\n', 'New work');
    const remote = f.snapshot();
    const result = integrate(f.repo, 'publish', f.local);
    assert.equal(result.status, 0, result.output);
    const published = git(f.remote, 'rev-parse', 'refs/heads/preview');
    assert.equal(git(f.repo, 'show', '-s', '--format=%P', published), f.local + ' ' + remote);
    assert.equal(git(f.repo, 'rev-parse', published + '^{tree}'), git(f.repo, 'rev-parse', f.local + '^{tree}'));
    assert.equal(git(f.repo, 'rev-parse', 'HEAD^{tree}'), git(f.repo, 'rev-parse', newer + '^{tree}'));
    git(f.repo, 'merge-base', '--is-ancestor', published, 'HEAD');
    // Next ordinary publication still works.
    assert.equal(f.publish().status, 0);
    f.assertCleanAndUnlocked();
});

test('checked publish refuses to roll back a newer remote revision', t => {
    const f = fixture(t);
    const newer = f.commit('new changes\n', 'New work');
    assert.equal(f.publish().status, 0);
    const result = integrate(f.repo, 'publish', f.local);
    assert.equal(result.status, 1, result.output);
    assert.equal(git(f.remote, 'rev-parse', 'refs/heads/preview'), newer);
    assert.equal(git(f.repo, 'rev-parse', 'HEAD'), newer);
    f.assertCleanAndUnlocked();
});
