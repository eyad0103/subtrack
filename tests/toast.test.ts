import test from 'node:test';
import assert from 'node:assert/strict';
import { enqueueToast, toastDurationMs, type ToastItem, type ToastTone } from '../src/lib/toastPolicy.ts';

const t = (id: string, tone: ToastTone = 'success'): ToastItem => ({ id, message: `Message ${id}`, tone });

test('toastDurationMs scales with length and keeps errors visible longer', () => {
  assert.equal(toastDurationMs('Short', 'success'), 3200);
  assert.equal(toastDurationMs('Short', 'info'), 3200);
  assert.equal(toastDurationMs('Short', 'error'), 6000);
  const long = 'A'.repeat(120);
  assert.equal(toastDurationMs(long, 'success'), 3200 + 2400);
  assert.equal(toastDurationMs(long, 'error'), 6000 + 3600);
  assert.equal(toastDurationMs('A'.repeat(500), 'error'), 10000);
  assert.equal(toastDurationMs('A'.repeat(500), 'success'), 6200);
  assert.ok(toastDurationMs('A'.repeat(200), 'error') > toastDurationMs('A'.repeat(200), 'success'));
});

test('enqueueToast queues without discarding and prioritizes errors', () => {
  assert.deepEqual(enqueueToast([], t('a')), [t('a')]);
  assert.deepEqual(enqueueToast([t('a')], t('b')), [t('a'), t('b')]);
  const mixed = enqueueToast([t('a', 'success'), t('b', 'info')], t('err', 'error'));
  assert.deepEqual(mixed.map((x) => x.id), ['err', 'a', 'b']);
  const errorsFirst = enqueueToast([t('err1', 'error'), t('a', 'success'), t('b', 'info')], t('err2', 'error'));
  assert.deepEqual(errorsFirst.map((x) => x.id), ['err1', 'err2', 'a', 'b']);
});
