import { Component, Signal } from '@angular/core';
import { ToastMessage } from '../../../core/models/api.model';
import { ToastService } from '../../../core/services/toast.service';

@Component({
  selector: 'app-toast-container',
  standalone: true,
  imports: [],
  templateUrl: './toast-container.html',
  styleUrl: './toast-container.scss'
})
export class ToastContainer {
  readonly toasts: Signal<ToastMessage[]>;

  constructor(private readonly toastService: ToastService) {
    this.toasts = this.toastService.toasts;
  }

  dismiss(id: string): void {
    this.toastService.dismiss(id);
  }
}
