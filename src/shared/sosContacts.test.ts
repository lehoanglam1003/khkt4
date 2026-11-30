import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSmsHref,
  buildZaloChatUrl,
  collectCallableSosOptions,
  isLikelyCallableTrustedPhone,
  resolveSelectedSosOption,
} from './sosContacts';
import type { TrustedContact } from '../types/safeai';

const SAMPLE_CONTACTS: TrustedContact[] = [
  {
    id: 'c-1',
    label: 'Con trai Minh',
    identifier: '0912 345 678',
    kind: 'trusted',
    createdAt: '2026-11-01T00:00:00.000Z',
  },
  {
    id: 'c-2',
    label: 'Con gái Lan',
    identifier: '+84 903 222 111',
    kind: 'trusted',
    createdAt: '2026-11-01T00:00:00.000Z',
  },
  {
    id: 'c-3',
    label: 'Số lừa đảo bị chặn',
    identifier: '0999888777',
    kind: 'blocked',
    createdAt: '2026-11-01T00:00:00.000Z',
  },
  {
    id: 'c-4',
    label: 'Vietcombank chính thức',
    identifier: 'https://vcbdigibank.vietcombank.com.vn',
    kind: 'trusted',
    createdAt: '2026-11-01T00:00:00.000Z',
  },
];

test('isLikelyCallableTrustedPhone accepts Vietnamese mobile/landline numbers and rejects URLs or short codes', () => {
  assert.equal(isLikelyCallableTrustedPhone('0912 345 678'), true);
  assert.equal(isLikelyCallableTrustedPhone('+84 903-222-111'), true);
  assert.equal(isLikelyCallableTrustedPhone('https://vietcombank.com.vn'), false);
  assert.equal(isLikelyCallableTrustedPhone('user@example.com'), false);
  assert.equal(isLikelyCallableTrustedPhone('12345'), false);
});

test('collectCallableSosOptions merges SOS slots and trusted phones, enriches matching names, and ignores blocked/URLs', () => {
  const options = collectCallableSosOptions(['0912.345.678', '0987654321'], SAMPLE_CONTACTS);
  assert.equal(options.length, 3);
  assert.deepEqual(options[0], {
    id: 'sos1-0912345678',
    label: 'Người thân 1 · Con trai Minh',
    phone: '0912345678',
    source: 'sos1',
  });
  assert.deepEqual(options[1], {
    id: 'sos2-0987654321',
    label: 'Người thân 2',
    phone: '0987654321',
    source: 'sos2',
  });
  assert.deepEqual(options[2], {
    id: 'trusted-c-2',
    label: 'Con gái Lan',
    phone: '0903222111',
    source: 'trusted',
  });
});

test('resolveSelectedSosOption matches preferred phone or falls back to first available', () => {
  const options = collectCallableSosOptions(['0912345678', '0987654321'], []);
  assert.equal(resolveSelectedSosOption(options, '0987 654 321')?.phone, '0987654321');
  assert.equal(resolveSelectedSosOption(options, '0900000000')?.phone, '0912345678');
  assert.equal(resolveSelectedSosOption([], '0987654321'), null);
});

test('buildZaloChatUrl and buildSmsHref normalize domestic Vietnamese phone numbers cleanly', () => {
  assert.equal(buildZaloChatUrl('+84 987 654 321'), 'https://zalo.me/0987654321');
  assert.equal(buildZaloChatUrl('113'), 'https://zalo.me');
  assert.equal(buildZaloChatUrl(''), 'https://zalo.me');
  assert.equal(
    buildSmsHref('+84 912 345 678', 'Cảnh báo khẩn'),
    'sms:0912345678?body=C%E1%BA%A3nh%20b%C3%A1o%20kh%E1%BA%A9n'
  );
});
