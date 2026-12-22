import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable, catchError, finalize, map, of, tap, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiErrorResponse } from '../models/api.model';
import { AuthResponse, LoginPayload, RegisterPayload } from '../models/auth.model';
import { User } from '../models/user.model';
import { AuthStateService } from './auth-state.service';
import { ToastService } from './toast.service';

/**
 * Handles authentication HTTP API requests and coordinates AuthStateService updates.
 */
@Injectable({
  providedIn: 'root'
})
export class AuthService {
  private readonly apiBase = `${environment.apiUrl}/auth`;

  constructor(
    private readonly http: HttpClient,
    private readonly authState: AuthStateService,
    private readonly toast: ToastService
  ) {}

  login(payload: LoginPayload): Observable<AuthResponse> {
    this.authState.setLoading(true);
    this.authState.setError(null);

    return this.http.post<AuthResponse>(`${this.apiBase}/login`, payload).pipe(
      tap((response) => {
        this.authState.setAuth(response.user, response.token);
        this.toast.success(`Welcome back, ${response.user.name}!`);
      }),
      catchError((err: unknown) => {
        const message = this.extractErrorMessage(err, 'Unable to sign in. Please verify your credentials.');
        this.authState.setError(message);
        return throwError(() => new Error(message));
      }),
      finalize(() => this.authState.setLoading(false))
    );
  }

  register(payload: RegisterPayload): Observable<AuthResponse> {
    this.authState.setLoading(true);
    this.authState.setError(null);

    return this.http.post<AuthResponse>(`${this.apiBase}/register`, payload).pipe(
      tap((response) => {
        this.authState.setAuth(response.user, response.token);
        this.toast.success('Account created successfully!');
      }),
      catchError((err: unknown) => {
        const message = this.extractErrorMessage(err, 'Registration failed. Please try again.');
        this.authState.setError(message);
        return throwError(() => new Error(message));
      }),
      finalize(() => this.authState.setLoading(false))
    );
  }

  fetchCurrentUser(): Observable<User | null> {
    if (!this.authState.token()) {
      this.authState.setInitialized(true);
      return of(null);
    }

    this.authState.setLoading(true);
    return this.http.get<{ user: User }>(`${this.apiBase}/me`).pipe(
      map((response) => response.user),
      tap((user) => {
        this.authState.updateCurrentUser(user);
        this.authState.setInitialized(true);
      }),
      catchError((err: unknown) => {
        this.authState.setInitialized(true);
        const message = this.extractErrorMessage(err, 'Could not verify session.');
        this.authState.setError(message);
        return of(null);
      }),
      finalize(() => this.authState.setLoading(false))
    );
  }

  logout(): Observable<void> {
    return this.http.post<void>(`${this.apiBase}/logout`, {}).pipe(
      catchError(() => of(void 0)),
      tap(() => {
        this.authState.clearAuth();
        this.toast.info('You have been signed out.');
      })
    );
  }

  private extractErrorMessage(err: unknown, fallback: string): string {
    if (err instanceof HttpErrorResponse) {
      const body = err.error as ApiErrorResponse | null;
      if (body?.message) {
        return body.message;
      }
      if (body?.errors?.length) {
        return body.errors.map((e) => e.message).join(', ');
      }
      if (err.status === 0) {
        return 'Cannot reach the server. Please make sure the backend API is running.';
      }
    }
    return fallback;
  }
}
