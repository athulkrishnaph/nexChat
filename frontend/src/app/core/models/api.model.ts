export interface ApiErrorResponse {
  message?: string;
  error?: string;
  errors?: Array<{ field?: string; message: string }>;
}

export type ToastType = 'success' | 'error' | 'info' | 'warning';

export interface ToastMessage {
  id: string;
  type: ToastType;
  title?: string;
  message: string;
  durationMs: number;
}
