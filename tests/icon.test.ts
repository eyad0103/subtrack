import test from 'node:test';
import assert from 'node:assert/strict';
import { ICON_MAX_BYTES, detectImageType, fileToIconDataUrl } from '../src/lib/icon.ts';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);

test('detectImageType recognizes PNG, JPEG and WebP signatures', () => {
  assert.equal(detectImageType(PNG), 'image/png');
  assert.equal(detectImageType(JPEG), 'image/jpeg');
  assert.equal(detectImageType(WEBP), 'image/webp');
});

test('detectImageType rejects unsupported or ambiguous content', () => {
  assert.equal(detectImageType(new Uint8Array()), null);
  assert.equal(detectImageType(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
  assert.equal(detectImageType(new TextEncoder().encode('GIF89a................')), null);
  assert.equal(detectImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), null);
});

test('fileToIconDataUrl rejects wrong MIME types before reading pixels', async () => {
  const file = new File([PNG], 'icon.svg', { type: 'image/svg+xml' });
  await assert.rejects(() => fileToIconDataUrl(file), /Unsupported image type/);
});

test('fileToIconDataUrl rejects files whose bytes do not match the declared type', async () => {
  const file = new File([JPEG], 'fake.png', { type: 'image/png' });
  await assert.rejects(() => fileToIconDataUrl(file), /does not match/);
  const junk = new File([new TextEncoder().encode('not an image at all')], 'junk.png', { type: 'image/png' });
  await assert.rejects(() => fileToIconDataUrl(junk), /Unsupported image type/);
});

test('fileToIconDataUrl enforces the size limit', async () => {
  const big = new Uint8Array(ICON_MAX_BYTES + 1);
  big.set(PNG);
  const file = new File([big], 'big.png', { type: 'image/png' });
  await assert.rejects(() => fileToIconDataUrl(file), /too large/);
});
