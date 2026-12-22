import { TestBed } from '@angular/core/testing';
import { AuthStateService } from './auth-state.service';
import { User } from '../models/user.model';

describe('AuthStateService', () => {
  let service: AuthStateService;

  const mockUser: User = {
    id: 'u1',
    name: 'Alice',
    email: 'alice@example.com',
    status: 'online'
  };

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
    service = TestBed.inject(AuthStateService);
  });

  it('starts unauthenticated when storage is empty', () => {
    expect(service.isAuthenticated()).toBe(false);
    expect(service.currentUser()).toBeNull();
    expect(service.token()).toBeNull();
  });

  it('stores user and token on setAuth and clears on clearAuth', () => {
    service.setAuth(mockUser, 'jwt-token-123');

    expect(service.isAuthenticated()).toBe(true);
    expect(service.currentUserId()).toBe('u1');
    expect(localStorage.getItem('nexchat_token')).toBe('jwt-token-123');

    service.clearAuth();

    expect(service.isAuthenticated()).toBe(false);
    expect(service.currentUser()).toBeNull();
    expect(localStorage.getItem('nexchat_token')).toBeNull();
  });
});
