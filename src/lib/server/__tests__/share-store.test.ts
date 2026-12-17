import { describe, expect, it } from 'vitest';
import { toLegacyShareVerdict } from '../share-store';

describe('legacy share verdict compatibility', () => {
  it('maps all current result families to the existing Prisma enum', () => {
    expect(toLegacyShareVerdict('alert_match')).toBe('alert');
    expect(toLegacyShareVerdict('safety_alert')).toBe('alert');
    expect(toLegacyShareVerdict('registration_discrepancy')).toBe('number_problem');
    expect(toLegacyShareVerdict('suspicious_discrepancy')).toBe('number_problem');
    expect(toLegacyShareVerdict('could_not_verify')).toBe('could_not_confirm');
    expect(toLegacyShareVerdict('service_unavailable')).toBe('could_not_confirm');
    expect(toLegacyShareVerdict('registration_verified')).toBe('registered_matches');
    expect(toLegacyShareVerdict('registry_match')).toBe('registered_matches');
    expect(toLegacyShareVerdict('authentication_confirmed')).toBe('could_not_confirm');
  });
});