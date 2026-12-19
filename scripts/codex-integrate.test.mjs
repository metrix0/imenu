import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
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
