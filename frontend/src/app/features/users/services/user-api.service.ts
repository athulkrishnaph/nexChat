import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable, catchError, finalize, map, tap, throwError } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { ApiErrorResponse } from '../../../core/models/api.model';
import { UpdateProfilePayload, User } from '../../../core/models/user.model';
import { AuthStateService } from '../../../core/services/auth-state.service';
import { ToastService } from '../../../core/services/toast.service';
import { UserStateService } from '../stores/user-state.service';

/**
 * Handles user directory, profile, and self-account deletion HTTP requests.
 */
@Injectable({
  providedIn: 'root'
})
export class UserApiService {
  private readonly apiBase = `${environment.apiUrl}/users`;

  constructor(
    private readonly http: HttpClient,
    private readonly userState: UserStateService,
    private readonly authState: AuthStateService,
    private readonly toast: ToastService
  ) {}

  getUsers(search = ''): Observable<User[]> {
    this.userState.setLoading(true);
    this.userState.setError(null);

    let params = new HttpParams();
    if (search.trim()) {
      params = params.set('search', search.trim());
    }

    return this.http.get<{ users: User[] }>(this.apiBase, { params }).pipe(
      map((response) => response.users),
      tap((users) => {
        this.userState.setUsers(users);
      }),
      catchError((err: unknown) => {
        const message = this.extractError(err, 'Failed to load users.');
        this.userState.setError(message);
        return throwError(() => new Error(message));
      }),
      finalize(() => this.userState.setLoading(false))
    );
  }

  getUserById(userId: string): Observable<User> {
    this.userState.setError(null);

    return this.http.get<{ user: User }>(`${this.apiBase}/${userId}`).pipe(
      map((response) => response.user),
      tap((user) => {
        this.userState.setSelectedUser(user);
        this.userState.upsertUser(user);
      }),
      catchError((err: unknown) => {
        const message = this.extractError(err, 'Failed to load user profile.');
        this.userState.setError(message);
        return throwError(() => new Error(message));
      })
    );
  }

  updateProfile(payload: UpdateProfilePayload): Observable<User> {
    this.userState.setSavingProfile(true);
    this.userState.setError(null);

    return this.http.put<{ user: User }>(`${this.apiBase}/profile`, payload).pipe(
      map((response) => response.user),
      tap((updatedUser) => {
        this.authState.updateCurrentUser(updatedUser);
        this.userState.upsertUser(updatedUser);
        this.toast.success('Your profile has been updated.');
      }),
      catchError((err: unknown) => {
        const message = this.extractError(err, 'Failed to update profile.');
        this.userState.setError(message);
        this.toast.error(message);
        return throwError(() => new Error(message));
      }),
      finalize(() => this.userState.setSavingProfile(false))
    );
  }

  uploadAvatar(file: File): Observable<User> {
    this.userState.setUploadingAvatar(true);
    this.userState.setError(null);

    const formData = new FormData();
    formData.append('avatar', file);

    return this.http.post<{ user: User }>(`${this.apiBase}/profile/avatar`, formData).pipe(
      map((response) => response.user),
      tap((updatedUser) => {
        this.authState.updateCurrentUser(updatedUser);
        this.userState.upsertUser(updatedUser);
        this.toast.success('Profile picture uploaded.');
      }),
      catchError((err: unknown) => {
        const message = this.extractError(err, 'Failed to upload profile picture.');
        this.userState.setError(message);
        this.toast.error(message);
        return throwError(() => new Error(message));
      }),
      finalize(() => this.userState.setUploadingAvatar(false))
    );
  }

  deleteOwnAccount(): Observable<void> {
    const currentId = this.authState.currentUserId();
    this.userState.setDeletingUserId(currentId || 'self');
    this.userState.setError(null);

    return this.http.delete<{ message: string; userId: string }>(`${this.apiBase}/profile`).pipe(
      tap(() => {
        this.toast.success('Your account has been deleted.');
      }),
      map(() => void 0),
      catchError((err: unknown) => {
        const message = this.extractError(err, 'Failed to delete your account.');
        this.userState.setError(message);
        this.toast.error(message);
        return throwError(() => new Error(message));
      }),
      finalize(() => this.userState.setDeletingUserId(null))
    );
  }

  private extractError(err: unknown, fallback: string): string {
    if (err instanceof HttpErrorResponse) {
      const body = err.error as ApiErrorResponse | null;
      if (body?.message) {
        return body.message;
      }
      if (err.status === 0) {
        return 'Unable to reach server.';
      }
    }
    return fallback;
  }
}
