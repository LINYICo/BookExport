import assert from 'node:assert/strict';
import { test } from 'bun:test';
import { createTransferBudget } from '../../src/safari/budget.ts';
import { transferOverhead } from '../../src/safari/transfer.ts';

test('transfer reservations share byte and session limits and release only once', () => {
    const budget = createTransferBudget(transferOverhead + 20, 1);
    const release = budget.reserve(10);
    assert.ok(release);
    assert.equal(budget.reserve(1), undefined);
    release();
    release();
    const next = budget.reserve(10);
    assert.ok(next);
    assert.equal(budget.reserve(1), undefined);
    next();
    assert.equal(budget.reserve(11), undefined);
});
