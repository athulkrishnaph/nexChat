import { Component, DestroyRef, OnInit, effect, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterOutlet } from '@angular/router';
import { Navbar } from './core/components/navbar/navbar';
import { AuthStateService } from './core/services/auth-state.service';
import { AuthService } from './core/services/auth.service';
import { EncryptionService } from './core/services/encryption.service';
import { ChatSocketService } from './features/chat/services/chat-socket.service';
import { ToastContainer } from './shared/components/toast-container/toast-container';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, Navbar, ToastContainer],
  templateUrl: './app.html',
  styleUrl: './app.scss'
})
export class App implements OnInit {
  constructor(
    private readonly authState: AuthStateService,
    private readonly authService: AuthService,
    private readonly chatSocket: ChatSocketService,
    private readonly encryption: EncryptionService,
    private readonly destroyRef: DestroyRef
  ) {
    effect(() => {
      const authenticated = this.authState.isAuthenticated();
      untracked(() => {
        if (authenticated) {
          this.chatSocket.connect();
        } else {
          this.chatSocket.disconnect();
          this.encryption.resetSessionMemory();
        }
      });
    });
  }

  ngOnInit(): void {
    this.authService
      .fetchCurrentUser()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe();
  }
}
