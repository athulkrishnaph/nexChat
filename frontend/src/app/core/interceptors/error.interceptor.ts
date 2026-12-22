import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { AuthStateService } from '../services/auth-state.service';
import { ToastService } from '../services/toast.service';

/**
 * Handles global HTTP errors such as expired or invalid JWT tokens (401).
 */
export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const authState = inject(AuthStateService);
  const router = inject(Router);
  const toast = inject(ToastService);

  return next(req).pipe(
    catchError((error: unknown) => {
      if (error instanceof HttpErrorResponse && error.status === 401) {
        const isAuthEndpoint = req.url.includes('/auth/login') || req.url.includes('/auth/register');
        if (!isAuthEndpoint && authState.isAuthenticated()) {
          authState.clearAuth();
          toast.warning('Your session has expired. Please sign in again.', 'Session Expired');
          void router.navigate(['/auth/login']);
        }
      }

      return throwError(() => error);
    })
  );
};
