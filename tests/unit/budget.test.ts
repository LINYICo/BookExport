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

test('transfer budget rejects invalid reservations', () => {
    const budget = createTransferBudget();
    assert.equal(budget.reserve(-1), undefined);
    assert.equal(budget.reserve(Number.NaN), undefined);
    assert.equal(budget.reserve(0), undefined);
    assert.throws(() => createTransferBudget(-1), RangeError);
    assert.throws(() => createTransferBudget(1024, 0), RangeError);
});

test('waiting reservations resume in arrival order without exceeding the budget', async () => {
    const budget = createTransferBudget(transferOverhead + 20, 2);
    const signal = new AbortController().signal;
    const release = await budget.acquire(10, signal);
    assert.ok(release);
    const first = budget.acquire(10, signal);
    const second = budget.acquire(1, signal);
    assert.equal(budget.reserve(1), undefined);
    release();
    const next = await first;
    assert.ok(next);
    assert.equal(budget.reserve(1), undefined);
    next();
    const last = await second;
    assert.ok(last);
    last();
    assert.equal(await budget.acquire(11, signal), undefined);
});

test('cancelling a blocked reservation allows the next request to proceed', async () => {
    const budget = createTransferBudget(2 * transferOverhead + 20, 2);
    const signal = new AbortController().signal;
    const release = await budget.acquire(8, signal);
    assert.ok(release);
    const controller = new AbortController();
    const blocked = budget.acquire(10, controller.signal);
    const next = budget.acquire(2, signal);
    assert.equal(await budget.acquire(1, signal), undefined);
    controller.abort();
    await assert.rejects(blocked, { name: 'AbortError' });
    const last = await next;
    assert.ok(last);
    last();
    release();
});
