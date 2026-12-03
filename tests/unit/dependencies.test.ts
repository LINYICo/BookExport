import assert from 'node:assert/strict';
import { test } from 'bun:test';
import { isAllowedVersion } from '../../scripts/dependencies.ts';

test('dependency policy accepts stable releases and requires modern official TypeScript', () => {
    assert.equal(isAllowedVersion('oxlint', '1.2.3'), true);
    assert.equal(isAllowedVersion('oxlint-tsgolint', '7.0.2007'), true);
    assert.equal(isAllowedVersion('typescript', '7.0.2'), true);
    assert.equal(isAllowedVersion('typescript', '8.0.0'), true);
    assert.equal(isAllowedVersion('typescript', '6.0.3'), false);
    for (const version of ['7.1.0-beta', '7.1.0-alpha', '7.1.0-dev.1', '7.1.0-rc.1']) {
        assert.equal(isAllowedVersion('typescript', version), false);
        assert.equal(isAllowedVersion('oxlint-tsgolint', version), false);
    }
});
