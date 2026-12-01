import assert from 'node:assert/strict';
import { test } from 'bun:test';
import { isAllowedVersion } from '../../scripts/dependencies.ts';

test('dependency policy accepts stable releases and official tsrs betas only', () => {
    for (const version of ['1.2.3', '1.2.3+build.1']) {
        assert.equal(isAllowedVersion('oxlint', version), true);
        assert.equal(isAllowedVersion('tsrs', version), true);
    }
    for (const version of ['7.1.0-beta', '7.1.0-beta.1', '7.1.0-beta.tsrs7']) {
        assert.equal(isAllowedVersion('tsrs', version), true);
        assert.equal(isAllowedVersion('oxlint', version), false);
    }
    for (const version of ['7.1.0-alpha', '7.1.0-dev.1', '7.1.0-beta.nightly', '7.1.0-rc.1']) {
        assert.equal(isAllowedVersion('tsrs', version), false);
    }
});
