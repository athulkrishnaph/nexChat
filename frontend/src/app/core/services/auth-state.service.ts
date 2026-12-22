import { Injectable, computed, signal } from '@angular/core';
import { User } from '../models/user.model';

const TOKEN_STORAGE_KEY = 'nexchat_token';
const USER_STORAGE_KEY = 'nexchat_user';

/**
 * Manages shared authentication state using Angular Signals.
 */
@Injectable({
  providedIn: 'root'
})
export class AuthStateService {
  private readonly tokenSignal = signal<string | null>(this.readStoredToken());
  private readonly currentUserSignal = signal<User | null>(this.readStoredUser());
  private readonly loadingSignal = signal<boolean>(false);
  private readonly errorSignal = signal<string | null>(null);
  private readonly initializedSignal = signal<boolean>(false);

  readonly token = this.tokenSignal.asReadonly();
  readonly currentUser = this.currentUserSignal.asReadonly();
  readonly loading = this.loadingSignal.asReadonly();
  readonly error = this.errorSignal.asReadonly();
  readonly initialized = this.initializedSignal.asReadonly();

  readonly isAuthenticated = computed(
    () => Boolean(this.tokenSignal() && this.currentUserSignal())
  );

  readonly currentUserId = computed(() => this.currentUserSignal()?.id ?? '');

  setAuth(user: User, token: string): void {
    this.tokenSignal.set(token);
    this.currentUserSignal.set(user);
    this.errorSignal.set(null);
    this.initializedSignal.set(true);
    this.persistAuth(user, token);
  }

  updateCurrentUser(user: User): void {
    this.currentUserSignal.set(user);
    const token = this.tokenSignal();
    if (token) {
      this.persistAuth(user, token);
    }
  }

  clearAuth(): void {
    this.tokenSignal.set(null);
    this.currentUserSignal.set(null);
    this.errorSignal.set(null);
    this.loadingSignal.set(false);
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(USER_STORAGE_KEY);
  }

  setLoading(loading: boolean): void {
    this.loadingSignal.set(loading);
  }

  setError(error: string | null): void {
    this.errorSignal.set(error);
  }

  setInitialized(initialized: boolean): void {
    this.initializedSignal.set(initialized);
  }

  private persistAuth(user: User, token: string): void {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
    localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
  }

  private readStoredToken(): string | null {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  }

  private readStoredUser(): User | null {
    const raw = localStorage.getItem(USER_STORAGE_KEY);
    if (!raw) {
      return null;
    }

    try {
      return JSON.parse(raw) as User;
    } catch {
      localStorage.removeItem(USER_STORAGE_KEY);
      return null;
    }
  }
}
