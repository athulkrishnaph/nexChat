import { Component, DestroyRef, Signal, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { ChatSocketService } from '../../../features/chat/services/chat-socket.service';
import { ChatStateService } from '../../../features/chat/stores/chat-state.service';
import { UserStateService } from '../../../features/users/stores/user-state.service';
import { Avatar } from '../../../shared/components/avatar/avatar';
import { ConfirmationDialog } from '../../../shared/components/confirmation-dialog/confirmation-dialog';
import { User } from '../../models/user.model';
import { AuthStateService } from '../../services/auth-state.service';
import { AuthService } from '../../services/auth.service';
import { EncryptionService } from '../../services/encryption.service';

@Component({
  selector: 'app-navbar',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, Avatar, ConfirmationDialog],
  templateUrl: './navbar.html',
  styleUrl: './navbar.scss'
})
export class Navbar {
  readonly isAuthenticated: Signal<boolean>;
  readonly currentUser: Signal<User | null>;
  readonly totalUnreadCount: Signal<number>;
  readonly socketConnected: Signal<boolean>;

  readonly showLogoutConfirm = signal(false);
  readonly loggingOut = signal(false);

  constructor(
    private readonly authState: AuthStateService,
    private readonly authService: AuthService,
    private readonly chatState: ChatStateService,
    private readonly chatSocket: ChatSocketService,
    private readonly userState: UserStateService,
    private readonly encryption: EncryptionService,
    private readonly router: Router,
    private readonly destroyRef: DestroyRef
  ) {
    this.isAuthenticated = this.authState.isAuthenticated;
    this.currentUser = this.authState.currentUser;
    this.totalUnreadCount = this.chatState.totalUnreadCount;
    this.socketConnected = this.chatState.socketConnected;
  }

  requestLogout(): void {
    this.showLogoutConfirm.set(true);
  }

  cancelLogout(): void {
    this.showLogoutConfirm.set(false);
  }

  confirmLogout(): void {
    this.loggingOut.set(true);
    this.authService
      .logout()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.chatSocket.disconnect();
          this.encryption.resetSessionMemory();
          this.chatState.reset();
          this.userState.reset();
          this.loggingOut.set(false);
          this.showLogoutConfirm.set(false);
          void this.router.navigate(['/auth/login']);
        }
      });
  }
}
