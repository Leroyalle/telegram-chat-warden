import { describe, expect, it } from 'vitest';
import { signInitData, validateInitData } from '../src/infrastructure/http/telegram-init-data.js';

const TOKEN = '123456:TEST-TOKEN';
const NOW = 1_800_000_000_000;
const user = JSON.stringify({ id: 42, first_name: 'Ann', username: 'ann' });

describe('validateInitData', () => {
  it('accepts correctly signed, fresh data', () => {
    const raw = signInitData({ auth_date: String(NOW / 1000 - 10), user, start_param: '-1001' }, TOKEN);
    const data = validateInitData(raw, TOKEN, 3600, NOW);
    expect(data.user.id).toBe(42);
    expect(data.startParam).toBe('-1001');
  });

  it('rejects tampered data', () => {
    const raw = signInitData({ auth_date: String(NOW / 1000), user }, TOKEN).replace('Ann', 'Bob');
    expect(() => validateInitData(raw, TOKEN, 3600, NOW)).toThrow(/signature/);
  });

  it('rejects data signed with another token', () => {
    const raw = signInitData({ auth_date: String(NOW / 1000), user }, '999:OTHER');
    expect(() => validateInitData(raw, TOKEN, 3600, NOW)).toThrow(/signature/);
  });

  it('rejects expired data and missing hash', () => {
    const raw = signInitData({ auth_date: String(NOW / 1000 - 7200), user }, TOKEN);
    expect(() => validateInitData(raw, TOKEN, 3600, NOW)).toThrow(/expired/);
    expect(() => validateInitData(`auth_date=1&user=${encodeURIComponent(user)}`, TOKEN, 3600, NOW)).toThrow();
  });
});
