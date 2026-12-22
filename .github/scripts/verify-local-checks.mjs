// Run the verifier from the PR base, without installing any project packages.
import { createPublicKey, verify } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const publicPoint = Buffer.from('URZuqtLTyfVJ3LwiAqUYLPJ/9Pt+payvTqlYfRT8Za3R3SkI5sSps2arZBqscmQ8NY5ggCIja5aMdErpRXfquA==', 'base64');
const repo = 'metrix0/imenu';
const sha = /^[a-f0-9]{40}$/;
const git = (...args) => execFileSync('git', args, {
    encoding: 'utf8', timeout: 15000, maxBuffer: 4096, stdio: ['ignore', 'pipe', 'pipe']
}).trim();

export function verifyNote(note, head, tree, now = Math.floor(Date.now() / 1000), point = publicPoint) {
    if (!sha.test(head) || !sha.test(tree) || typeof note !== 'string') return false;
    const parts = note.split(' ');
    if (parts.length !== 2 || !/^\d{10}$/.test(parts[0]) ||
        !/^[A-Za-z0-9+/]{86}==$/.test(parts[1])) return false;
    const age = now - Number(parts[0]);
    if (age < -60 || age > 86400) return false;
    const key = createPublicKey({format: 'jwk', key: {
        kty: 'EC', crv: 'P-256',
        x: point.subarray(0, 32).toString('base64url'),
        y: point.subarray(32).toString('base64url')
    }});
    const message = ['imenu-checks-v1', repo, 'preview', 'main', head, tree, parts[0], '4/4'].join('|');
    const signature = Buffer.from(parts[1], 'base64');
    return signature.toString('base64') === parts[1] &&
        verify('sha256', Buffer.from(message), {key, dsaEncoding: 'ieee-p1363'}, signature);
}

export function verifyMerge(pr, merge, run = git) {
    const head = pr?.head?.sha, base = pr?.base?.sha;
    if (pr?.head?.repo?.full_name !== repo || pr?.base?.repo?.full_name !== repo ||
        pr.base.ref !== 'main' || !['preview', 'merge-snapshot-' + head].includes(pr.head.ref) ||
        ![head, base, merge].every(value => sha.test(value))) return false;
    if (run('rev-parse', 'HEAD') !== merge ||
        run('show', '-s', '--format=%P', merge) !== base + ' ' + head) return false;
    const tree = run('rev-parse', head + '^{tree}');
    if (tree !== run('rev-parse', merge + '^{tree}')) return false;
    const note = run('notes', '--ref=refs/notes/imenu-local-checks', 'show', head);
    return verifyNote(note, head, tree);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    let verified = false;
    try {
        const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
        verified = process.env.GITHUB_EVENT_NAME === 'pull_request' &&
            process.env.GITHUB_REPOSITORY === repo && verifyMerge(event.pull_request, process.env.GITHUB_SHA);
    } catch {
        // Missing or malformed proof must run the normal validation.
    }
    console.log(verified ? 'Verified signed local checks for the exact merge tree.' :
        'No matching signed result. Running full validation.');
    appendFileSync(process.env.GITHUB_OUTPUT, 'verified=' + verified + '\n');
}
