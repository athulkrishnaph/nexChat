import { Injectable, signal } from '@angular/core';
import { ToastMessage, ToastType } from '../models/api.model';

/**
 * Signal-based notification service for displaying transient toast alerts.
 */
@Injectable({
  providedIn: 'root'
})
export class ToastService {
  private readonly toastsSignal = signal<ToastMessage[]>([]);
  readonly toasts = this.toastsSignal.asReadonly();

  show(message: string, type: ToastType = 'info', title?: string, durationMs = 4000): void {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const toast: ToastMessage = { id, type, title, message, durationMs };

    this.toastsSignal.update((current) => [...current, toast]);

    if (durationMs > 0) {
      setTimeout(() => this.dismiss(id), durationMs);
    }
  }

  success(message: string, title = 'Success'): void {
    this.show(message, 'success', title);
  }

  error(message: string, title = 'Error'): void {
    this.show(message, 'error', title, 5500);
  }

  info(message: string, title = 'Info'): void {
    this.show(message, 'info', title);
  }

  warning(message: string, title = 'Warning'): void {
    this.show(message, 'warning', title);
  }

  dismiss(id: string): void {
    this.toastsSignal.update((current) => current.filter((item) => item.id !== id));
  }
}
