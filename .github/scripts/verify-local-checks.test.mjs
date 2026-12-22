import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { verifyMerge, verifyNote } from './verify-local-checks.mjs';

const repo = {full_name: 'metrix0/imenu'};
const head = 'a'.repeat(40), base = 'b'.repeat(40), merge = 'c'.repeat(40), tree = 'd'.repeat(40);
const pr = {head: {repo, sha: head, ref: 'merge-snapshot-' + head}, base: {repo, sha: base, ref: 'main'}};
const {privateKey, publicKey} = generateKeyPairSync('ec', {namedCurve: 'prime256v1'});
const {x, y} = publicKey.export({format: 'jwk'});
const point = Buffer.concat([Buffer.from(x, 'base64url'), Buffer.from(y, 'base64url')]);
const now = 1800000000;
function signed(stamp = now) {
    const data = ['imenu-checks-v1', repo.full_name, 'preview', 'main', head, tree, stamp, '4/4'].join('|');
    const signature = sign('sha256', Buffer.from(data), {key: privateKey, dsaEncoding: 'ieee-p1363'});
    return stamp + ' ' + signature.toString('base64');
}
test('proof requires the pinned signer, exact revision and tree, and a recent timestamp', () => {
    const note = signed();
    assert.equal(verifyNote(note, head, tree, now, point), true);
    assert.equal(verifyNote(note, head, tree, now), false);
    assert.equal(verifyNote(note, base, tree, now, point), false);
    assert.equal(verifyNote(note, head, merge, now, point), false);
    for (const bad of [null, '', 'ok', note + ' extra', note.replace(String(now), String(now-1)),
        signed(now - 86401), signed(now + 61)]) {
        assert.equal(verifyNote(bad, head, tree, now, point), false);
    }
});
test('a different merge tree, parent or checkout never reaches the signed note', () => {
    const values = new Map([
        ['rev-parse HEAD', merge], ['show -s --format=%P ' + merge, base + ' ' + head],
        ['rev-parse ' + head + '^{tree}', tree], ['rev-parse ' + merge + '^{tree}', tree],
    ]);
    for (const field of values.keys()) {
        const run = (...args) => {
            const name = args.join(' ');
            assert.ok(values.has(name), name);
            return field === name ? 'e'.repeat(40) : values.get(name);
        };
        assert.equal(verifyMerge(pr, merge, run), false);
    }
});
test('exclude forks, unrelated branches, other targets and mismatched snapshot names', () => {
    for (const change of [{repo: {full_name: 'other/imenu'}}, {ref:'feature'}, {ref:'merge-snapshot-' + base}]) {
        assert.equal(verifyMerge({...pr, head: {...pr.head, ...change}}, merge, assert.fail), false);
    }
    assert.equal(verifyMerge({...pr, base: {...pr.base, ref:'preview'}}, merge, assert.fail), false);
});
