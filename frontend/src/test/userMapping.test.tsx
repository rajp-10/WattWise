import { describe, it, expect } from 'vitest';
import { mapUserProfile } from '@/hooks/useAuth';

describe('mapUserProfile', () => {
  it('maps backend /users/me payload (userId, fullName, email) into AdminUser', () => {
    const mapped = mapUserProfile({
      userId: 'abc-123',
      fullName: 'Mahika Dadheech',
      email: 'mahika@wattwise.test',
    });

    expect(mapped).toEqual({
      id: 'abc-123',
      name: 'Mahika Dadheech',
      fullName: 'Mahika Dadheech',
      email: 'mahika@wattwise.test',
      role: 'viewer',
    });
  });

  it('falls back to email local-part and User when fullName and name are missing', () => {
    expect(mapUserProfile({ userId: 'u-1', email: 'alice@wattwise.test' })).toEqual({
      id: 'u-1',
      name: 'alice',
      fullName: 'alice',
      email: 'alice@wattwise.test',
      role: 'viewer',
    });

    expect(mapUserProfile({})).toEqual({
      id: '',
      name: 'User',
      fullName: 'User',
      email: '',
      role: 'viewer',
    });
  });
});
