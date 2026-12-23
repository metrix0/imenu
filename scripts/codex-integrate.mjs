// Local-first iMenu integration. Never pushes unless the user explicitly requests publish.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { changedRoutes, checkRoutes } from './codex-routes.mjs';
import { queueAcceptedWorktree } from './codex-cleanup.mjs';

const [action = 'status', input, reviewedInput] = process.argv.slice(2);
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
const publishQueue = path.join(common, 'codex-publish-requests');
const publishRequest = path.join(publishQueue, `${process.pid}-${Date.now()}.pending`);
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
function pendingPublish() {
    if (!fs.existsSync(publishQueue)) return [];
    return fs.readdirSync(publishQueue).flatMap(name => {
        if (!/^\d+-\d+\.pending$/.test(name)) return [];
        const pid = Number(name.split('-')[0]);
        // This is a scheduling request, not the Git lease. A dead publisher must
        // not block later integration, even if Windows eventually reuses its PID.
        try { if (Date.now() - fs.statSync(path.join(publishQueue, name)).mtimeMs > 120000) return []; }
        catch (error) { if (error.code === 'ENOENT') return []; throw error; }
        try { process.kill(pid, 0); return [pid]; }
        catch (error) { return error.code === 'ESRCH' ? [] : [pid]; }
    });
}
function tryOperation() {
    try { fs.mkdirSync(operationLock); return true; }
    catch (error) { if (error.code === 'EEXIST') return false; throw error; }
}
async function waitForOperation(publishing) {
    let waiting = false;
    for (;;) {
        if (!fs.existsSync(lock) && (publishing || !pendingPublish().length) && tryOperation()) {
            if (!fs.existsSync(lock) && (publishing || !pendingPublish().length)) return;
            fs.rmdirSync(operationLock);
        }
        if (!waiting) {
            console.log(publishing ? 'Publish queued; waiting for the current integration to finish.' : 'Waiting for integration or queued publication. QA can continue in separate slots.');
            waiting = true;
        }
        if (publishing) fs.utimesSync(publishRequest, new Date(), new Date());
        await new Promise(resolve => setTimeout(resolve, 500));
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
function equivalentRemoteAncestor(remote, trackedBeforeFetch, local) {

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

    return previous;
}

function reconcilePublishedSnapshot(remote, trackedBeforeFetch) {
    const local = head();
    if (ancestor(remote, local)) return;
    const previous = equivalentRemoteAncestor(remote, trackedBeforeFetch, local);
    const tree = revision => git(primary, 'rev-parse', revision + '^{tree}');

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
// Publish exactly the accepted snapshot selected before local checks began.
function frozenPublication(target, remote, trackedBeforeFetch) {
    const local = head();
    if (!ancestor(target, local)) fail('Tested revision is no longer in accepted local preview.');
    if (ancestor(remote, target)) return target;
    if (ancestor(target, remote)) fail('Remote preview already contains newer commits. No older revision was published.');
    const previous = equivalentRemoteAncestor(remote, trackedBeforeFetch, target);
    const tree = revision => git(primary, 'rev-parse', revision + '^{tree}');
    const published = git(primary, 'commit-tree', tree(target), '-p', target, '-p', remote,
        '-m', 'Reconcile remote preview snapshot with accepted local commits');
    console.log('Reconciling tested snapshot with remote preview (same tree as previously published ' + previous + ').');

    // Keep newer local commits and their file tree intact while connecting the
    // reconciled snapshot. The push below still names only the checked commit.
    const merge = attempt(primary, 'merge', ...(local === target ? ['--ff-only'] :
        ['--no-ff', '-s', 'ours', '-m', 'Reconcile remote preview snapshot with accepted local commits']), published);
    if (merge.code !== 0) {
        if (attempt(primary, 'rev-parse', '--verify', 'MERGE_HEAD').code === 0 &&
            attempt(primary, 'merge', '--abort').code !== 0)
            fail('Snapshot reconciliation could not be aborted safely; inspect before retrying.');
        fail('Snapshot reconciliation failed: ' + (merge.err || merge.out));
    }
    assertClean();
    if (!ancestor(local, head()) || !ancestor(published, head()) ||
        tree(local) !== tree(head()) || tree(target) !== tree(published))
        fail('Cannot verify preservation of local and tested file trees; no push.');
    console.log('RECONCILED ' + published + '; newer accepted local files are unchanged.');
    return published;
}

function assertOwnedCandidate(source) {
    const state = readState();
    if (state.phase !== 'integrated' || state.source !== source) fail('Candidate does not own an integrated lease.');
    if (!samePath(caller, state.sourceWorktree) && !samePath(caller, primary)) fail('Finish the lease from its owning task or original integration checkout.');
    assertClean();
    if (head() !== state.integrated) fail('Integration HEAD changed unexpectedly. Preserve work and inspect the lease; do not reset.');
    return state;
}
function queueAcceptance(state) {
    try {
        queueAcceptedWorktree(common, state);
        console.log('Accepted worktree queued for delayed safe cleanup.');
    } catch (error) {
        console.warn('Local acceptance succeeded, but worktree cleanup was not queued: ' + error.message);
    }
    accepted = state.integrated;
}
function assertReviewedChanges(parent, source, base) {
    if (sha(reviewedInput) !== base) fail('Local preview changed since review. Compare against current accepted preview, revalidate affected behavior outside the lock and retry submit.');
    const files = (from, to) => git(primary, 'diff', '--name-only', '-z', '--no-renames', from, to).split('\0').filter(Boolean);
    const key = file => process.platform === 'win32' ? file.toLowerCase() : file;
    const incoming = new Set(files(parent, source).map(key));
    const overlap = files(parent, base).filter(file => incoming.has(key(file)));
    if (overlap.length) fail('Concurrent changes overlap the candidate: ' + overlap.join(', ') + '. Reconcile and revalidate in the isolated task before submitting.');
}

let accepted;
let verify;
let operationClaimed = false;
let publishQueued = false;
try {
    if (action === 'publish') {
        if (!samePath(caller, primary)) fail('Publish from the original integration checkout.');
        fs.mkdirSync(publishQueue, { recursive: true });
        fs.writeFileSync(publishRequest, '', { flag: 'wx' });
        publishQueued = true;
        await waitForOperation(true);
        operationClaimed = true;
    } else if (action === 'submit') {
        sha(input);
        sha(reviewedInput);
        await waitForOperation(false);
        operationClaimed = true;
    } else if (action !== 'status' && action !== 'check-routes') {
        operationClaimed = tryOperation();
        if (!operationClaimed) fail('Another integration command is running; wait. An abandoned operation lock requires manual inspection.');
        if (action === 'begin' && pendingPublish().length) fail('Publication is queued; wait for it to finish.');
    }
    if (action === 'check-routes') {
        assertPreview();
        verify = sha(input);
        if (!ancestor(verify, head())) fail('Revision is not in local preview.');
    } else if (action === 'status') {
        console.log(JSON.stringify({ primary, branch: branch(), head: head(), lease: fs.existsSync(lock) ? readState() : null, pendingPublish: pendingPublish() }, null, 2));
    } else if (action === 'begin' || action === 'submit') {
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
            if (action === 'submit') assertReviewedChanges(parents[1], source, base);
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
            const state = { phase: 'integrated', source, sourceWorktree: caller, base, integrated, startedAt: new Date().toISOString() };
            writeState(state);
            if (action === 'submit') {
                // The task already completed the required QA on its isolated candidate.
                // The reviewed preview SHA and path overlap guard prevent unreviewed integration.
                release();
                queueAcceptance(state);
            } else {
                console.log('INTEGRATED ' + integrated + '\nValidate this legacy lease and use accept or reject with ' + source + '.');
            }
        } catch (error) {
            // If we cannot prove that the integration checkout is unchanged, keep the lease.
            if (!mutated) release();
            throw error;
        }
    } else if (action === 'accept') {
        const source = sha(input);
        if (!fs.existsSync(lock)) fail('No integration lease exists.');
        const state = assertOwnedCandidate(source);
        // Required QA must have passed before this command; automation cannot certify visual quality.
        release();
        queueAcceptance(state);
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
        claim();
        try {
            assertClean();
            writeState({ phase: 'publishing', base: head(), startedAt: new Date().toISOString() });
            const trackedBeforeFetch = attempt(primary, 'rev-parse', '--verify', 'refs/remotes/origin/preview').out;
            git(primary, 'fetch', '--no-tags', 'origin', '+refs/heads/preview:refs/remotes/origin/preview');
            assertClean();
            const remote = git(primary, 'rev-parse', 'refs/remotes/origin/preview');
            let published;
            if (input) {
                published = frozenPublication(sha(input), remote, trackedBeforeFetch);
            } else {
                reconcilePublishedSnapshot(remote, trackedBeforeFetch);
                published = head();
            }
            git(primary, 'push', 'origin', published + ':refs/heads/preview');
            console.log('PUBLISHED ' + published + ' to origin/preview.');
            if (published !== head()) console.log('Newer local changes remain unpublished.');
        } finally {
            release();
        }
    } else {
        fail('Usage: node scripts/codex-integrate.mjs status|check-routes <integrated-sha>|submit <candidate-sha> <reviewed-preview-sha>|publish [tested-sha]|begin <sha>|accept <sha>|reject <sha>');
    }
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
} finally {
    try { if (operationClaimed) fs.rmdirSync(operationLock); }
    finally { if (publishQueued) fs.rmSync(publishRequest, { force: true }); }
}

// Never hold the Git operation lock while waiting for hot reload.
if (!process.exitCode && (accepted || verify)) {
    const revision = accepted || verify;
    try {
        const diff = git(primary, 'diff', '--name-status', '--no-renames', '-z', revision + '^', revision, '--', 'app');
        const routes = changedRoutes(diff.split('\0').filter(Boolean));
        await checkRoutes(routes);
        if (routes.length) console.log('Verified ' + routes.length + ' affected route(s) on localhost:3000.');
        if (accepted) console.log('ACCEPTED LOCALLY ' + revision + '; no remote push.');
    } catch (error) {
        console.error('Local route verification failed for ' + revision + ':\n' + error.message);
        console.error('Commit already integrated. Do not resubmit. Diagnose localhost:3000 and retry with node scripts/codex-integrate.mjs check-routes ' + revision);
        process.exitCode = 1;
    }
}
