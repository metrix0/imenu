// Local-first iMenu integration. Never pushes unless the user explicitly requests publish.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const [action = 'status', input] = process.argv.slice(2);
const fail = message => { throw new Error(message); };
function run(cwd, args, { allowFailure = false } = {}) {
    const r = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024 });
    if (r.error) throw r.error;
    const result = { code: r.status, out: r.stdout?.trim() || '', err: r.stderr?.trim() || '' };
    if (!allowFailure && result.code !== 0) fail('git ' + args[0] + ' failed: ' + (result.err || result.out || result.code));
    return result;
}
const git = (cwd, ...args) => run(cwd, args).out;
const attempt = (cwd, ...args) => run(cwd, args, { allowFailure: true });
const caller = git(process.cwd(), 'rev-parse', '--show-toplevel');
const common = git(caller, 'rev-parse', '--path-format=absolute', '--git-common-dir');
const primaryEntry = git(caller, 'worktree', 'list', '--porcelain').split(/\r?\n/)[0];
if (!primaryEntry.startsWith('worktree ')) fail('Could not locate the original checkout.');
const primary = path.resolve(primaryEntry.slice('worktree '.length));
const lock = path.join(common, 'codex-integration-lease');
const operationLock = path.join(common, 'codex-integration-operation');
const stateFile = path.join(lock, 'state.json');
const branch = () => git(primary, 'branch', '--show-current');
const head = () => git(primary, 'rev-parse', 'HEAD');
const pendingOperation = () => ['CHERRY_PICK_HEAD', 'MERGE_HEAD', 'REVERT_HEAD', 'rebase-apply', 'rebase-merge', 'sequencer'].some(name => {
    const location = git(primary, 'rev-parse', '--path-format=absolute', '--git-path', name);
    return fs.existsSync(location);
});
const assertPreview = () => {
    if (branch() !== 'preview') fail('Original checkout must remain on local preview.');
};
const assertClean = () => {
    assertPreview();
    if (pendingOperation()) fail('Original checkout has an unfinished Git operation; inspect it without overwriting work.');
    if (git(primary, 'status', '--porcelain=v1', '--untracked-files=all')) fail('Original checkout has local changes/untracked files. Preserve and resolve them first.');
};
const samePath = (a, b) => process.platform === 'win32'
    ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()
    : path.resolve(a) === path.resolve(b);
const writeState = state => {
    // State is private local Git metadata, not a tracked repo file. Update atomically.
    const temporary = stateFile + '.next';
    fs.writeFileSync(temporary, JSON.stringify(state, null, 2) + '\n', { encoding: 'utf8' });
    fs.renameSync(temporary, stateFile);
};
const readState = () => {
    try { return JSON.parse(fs.readFileSync(stateFile, 'utf8')); }
    catch { fail('Integration lease has no readable state; inspect lock manually, never steal an active lease.'); }
};
function claim() {
    try { fs.mkdirSync(lock); }
    catch (error) {
        if (error.code === 'EEXIST') fail('Integration is busy. Run status, then wait for the owning task.');
        throw error;
    }
}
function release() {
    // Remove only files created by this helper, never recursively remove unrelated state.
    fs.rmSync(stateFile, { force: true });
    fs.rmSync(stateFile + '.next', { force: true });
    fs.rmdirSync(lock);
}
function sha(value) {
    if (!/^[a-f0-9]{40}$/i.test(value || '')) fail('Provide the exact 40-character candidate commit SHA.');
    return git(caller, 'rev-parse', '--verify', value + '^{commit}');
}
function ancestor(a, b) {
    const result = attempt(primary, 'merge-base', '--is-ancestor', a, b);
    if (result.code !== 0 && result.code !== 1) fail('Unable to verify Git ancestry.');
    return result.code === 0;
}
function reconcilePublishedSnapshot(remote, trackedBeforeFetch) {
    const local = head();
    if (ancestor(remote, local)) return;

    // A squash merge to main replaces preview's commit IDs. Only reconcile
    // automatically when the new remote tree is identical to the last known
    // published preview that is already in our local history.
    const remoteRef = 'refs/remotes/origin/preview';
    const history = git(primary, 'reflog', 'show', '--format=%H', remoteRef).split(/\r?\n/);
    const previous = [...new Set([trackedBeforeFetch, ...history])]
        .find(revision => revision && revision !== remote && ancestor(revision, local));
    const tree = revision => git(primary, 'rev-parse', revision + '^{tree}');
    if (!previous || ancestor(previous, remote) || tree(previous) !== tree(remote)) {
        fail('Remote preview has different or unverified contents. Reconcile manually; never force-push.');
    }

    // Both histories are preserved, so tasks based on the old local commits
    // can still integrate. The existing, accepted local file tree stays exact.
    const localTree = tree(local);
    console.log('Reconciling resynchronized preview ' + remote + ' (same tree as previously published ' + previous + ').');
    const merge = attempt(primary, 'merge', '--no-ff', '-s', 'ours', '-m', 'Reconcile remote preview snapshot with accepted local commits', remote);
    if (merge.code !== 0) {
        if (attempt(primary, 'rev-parse', '--verify', 'MERGE_HEAD').code === 0) {
            const abort = attempt(primary, 'merge', '--abort');
            if (abort.code !== 0) fail('Snapshot reconciliation could not be aborted safely; inspect the checkout before retrying.');
        }
        fail('Snapshot reconciliation failed: ' + (merge.err || merge.out));
    }
    assertClean();
    const integrated = head();
    if (!ancestor(local, integrated) || !ancestor(remote, integrated) || tree(integrated) !== localTree) {
        fail('Snapshot reconciliation could not verify preservation of both histories and the local tree; inspect before publishing.');
    }
    console.log('RECONCILED ' + integrated + '; accepted local files are unchanged.');
}
function assertOwnedCandidate(source) {
    const state = readState();
    if (state.phase !== 'integrated' || state.source !== source) fail('Candidate does not own an integrated lease.');
    if (!samePath(caller, state.sourceWorktree) && !samePath(caller, primary)) fail('Finish the lease from its owning task or original integration checkout.');
    assertClean();
    if (head() !== state.integrated) fail('Integration HEAD changed unexpectedly. Preserve work and inspect the lease; do not reset.');
    return state;
}

function affectsMenuEditor(base, integrated) {
    const files = git(primary, 'diff', '--name-only', base, integrated).split(/\r?\n/);
    const paths = [
        'components/restaurant-owner/cardapio/', 'components/ui/', 'components/common/PanelNavigation.',
        'app/painel/cardapio/', 'app/painel/layout.', 'app/painel/PanelLayoutBase.', 'app/painel/essencial.css',
        'app/globals.css', 'lib/menu/', 'lib/stores/restaurant-owner/creationStore.', 'tailwind.config.',
        'package.json', 'package-lock.json', 'tests/e2e/menu-editor-layout.cjs', 'scripts/codex-integrate.mjs',
    ];
    return files.some(file => paths.some(prefix => file.startsWith(prefix)));
}

function checkMenuEditorLayout() {
    console.log('Running mandatory menu editor layout regression on local preview.');
    const check = spawnSync(process.execPath, [path.join(primary, 'tests/e2e/menu-editor-layout.cjs')], {
        cwd: primary, stdio: 'inherit', windowsHide: true, timeout: 240000,
    });
    if (check.error) fail('Menu editor layout regression could not run: ' + check.error.message);
    if (check.status !== 0) fail('Menu editor layout regression failed; acceptance/publication blocked. Resolve the failure and retry.');
}

let operationClaimed = false;
try {
    if (action !== 'status') {
        try {
            fs.mkdirSync(operationLock);
            operationClaimed = true;
        } catch (error) {
            if (error.code === 'EEXIST') fail('Another integration command is running; wait. An abandoned operation lock requires manual inspection.');
            throw error;
        }
    }
    if (action === 'status') {
        console.log(JSON.stringify({ primary, branch: branch(), head: head(), lease: fs.existsSync(lock) ? readState() : null }, null, 2));
    } else if (action === 'begin') {
        const source = sha(input);
        if (samePath(caller, primary)) fail('Begin from the isolated task worktree, not the integration checkout.');
        if (git(caller, 'rev-parse', 'HEAD') !== source) fail('Candidate must be the current task worktree commit.');
        if (git(caller, 'status', '--porcelain=v1', '--untracked-files=all')) fail('Task worktree is not clean. Commit only the requested files, and preserve other changes.');
        const parents = git(caller, 'rev-list', '--parents', '-n', '1', source).split(/\s+/);
        if (parents.length !== 2) fail('Candidate must be one non-merge task commit.');
        claim();
        let base;
        let mutated = false;
        try {
            assertClean();
            base = head();
            if (ancestor(source, base)) fail('Candidate is already in local preview.');
            if (!ancestor(parents[1], base)) fail('Task base no longer belongs to local preview. Reconcile against current local preview first.');
            writeState({ phase: 'preparing', source, sourceWorktree: caller, base, startedAt: new Date().toISOString() });
            mutated = true;
            const pick = attempt(primary, 'cherry-pick', source);
            if (pick.code !== 0) {
                if (attempt(primary, 'rev-parse', '--verify', 'CHERRY_PICK_HEAD').code === 0) {
                    const abort = attempt(primary, 'cherry-pick', '--abort');
                    if (abort.code !== 0) fail('Cherry-pick could not be aborted safely; lease retained for manual recovery.');
                }
                if (head() === base && !pendingOperation() && !git(primary, 'status', '--porcelain=v1', '--untracked-files=all')) mutated = false;
                fail('Integration failed; reconcile in task worktree: ' + (pick.err || pick.out));
            }
            assertClean();
            const integrated = head();
            writeState({ phase: 'integrated', source, sourceWorktree: caller, base, integrated, startedAt: new Date().toISOString() });
            console.log('INTEGRATED ' + integrated + '\nValidate on http://localhost:3000 while holding the lease. Use accept or reject with ' + source + '.');
        } catch (error) {
            // If we cannot prove that the integration checkout is unchanged, keep the lease.
            if (!mutated) release();
            throw error;
        }
    } else if (action === 'accept') {
        const source = sha(input);
        if (!fs.existsSync(lock)) fail('No integration lease exists.');
        const state = assertOwnedCandidate(source);
        if (affectsMenuEditor(state.base, state.integrated)) {
            checkMenuEditorLayout();
            assertOwnedCandidate(source);
        }
        // Required QA must have passed before this command; automation cannot certify visual quality.
        release();
        console.log('ACCEPTED LOCALLY ' + state.integrated + '; no remote push.');
    } else if (action === 'reject') {
        const source = sha(input);
        if (!fs.existsSync(lock)) fail('No integration lease exists.');
        const state = assertOwnedCandidate(source);
        // Only remove the exact unaccepted local integration commit. The task worktree retains it.
        git(primary, 'reset', '--keep', state.base);
        assertClean();
        if (head() !== state.base) fail('Rollback could not be verified; lease retained.');
        release();
        console.log('REJECTED candidate ' + source + '; previous preview restored locally.');
    } else if (action === 'publish') {
        if (!samePath(caller, primary)) fail('Publish from the original integration checkout.');
        claim();
        try {
            assertClean();
            writeState({ phase: 'publishing', base: head(), startedAt: new Date().toISOString() });
            const trackedBeforeFetch = attempt(primary, 'rev-parse', '--verify', 'refs/remotes/origin/preview').out;
            git(primary, 'fetch', '--no-tags', 'origin', '+refs/heads/preview:refs/remotes/origin/preview');
            assertClean();
            const remote = git(primary, 'rev-parse', 'refs/remotes/origin/preview');
            reconcilePublishedSnapshot(remote, trackedBeforeFetch);
            const publishingHead = head();
            if (remote !== publishingHead) {
                checkMenuEditorLayout();
                assertClean();
                if (head() !== publishingHead) fail('Preview HEAD changed during the menu editor check; retry publication.');
            }
            git(primary, 'push', 'origin', 'HEAD:refs/heads/preview');
            console.log('PUBLISHED ' + head() + ' to origin/preview.');
        } finally {
            release();
        }
    } else {
        fail('Usage: node scripts/codex-integrate.mjs status|begin <sha>|accept <sha>|reject <sha>|publish');
    }
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
} finally {
    if (operationClaimed) fs.rmdirSync(operationLock);
}
