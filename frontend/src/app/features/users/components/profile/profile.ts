import { Component, DestroyRef, OnInit, Signal, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { User } from '../../../../core/models/user.model';
import { AuthStateService } from '../../../../core/services/auth-state.service';
import { ToastService } from '../../../../core/services/toast.service';
import { AppButton } from '../../../../shared/components/app-button/app-button';
import { AppInput } from '../../../../shared/components/app-input/app-input';
import { Avatar } from '../../../../shared/components/avatar/avatar';
import { ConfirmationDialog } from '../../../../shared/components/confirmation-dialog/confirmation-dialog';
import { StatusIndicator } from '../../../../shared/components/status-indicator/status-indicator';
import { ValidationMessage } from '../../../../shared/components/validation-message/validation-message';
import { noWhitespaceValidator } from '../../../../shared/utilities/validators';
import { ChatSocketService } from '../../../chat/services/chat-socket.service';
import { ChatStateService } from '../../../chat/stores/chat-state.service';
import { UserApiService } from '../../services/user-api.service';
import { UserStateService } from '../../stores/user-state.service';

interface ProfileForm {
  name: FormControl<string>;
  avatar: FormControl<string>;
  bio: FormControl<string>;
  showActivityStatus: FormControl<boolean>;
}

const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
const ALLOWED_AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

@Component({
  selector: 'app-profile',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    AppInput,
    AppButton,
    Avatar,
    StatusIndicator,
    ValidationMessage,
    ConfirmationDialog
  ],
  templateUrl: './profile.html',
  styleUrl: './profile.scss'
})
export class Profile implements OnInit {
  readonly currentUser: Signal<User | null>;
  readonly saving: Signal<boolean>;
  readonly uploadingAvatar: Signal<boolean>;
  readonly deletingUserId: Signal<string | null>;
  readonly error: Signal<string | null>;
  readonly showDeleteConfirm = signal(false);
  readonly profileForm: FormGroup<ProfileForm>;

  constructor(
    private readonly fb: FormBuilder,
    private readonly authState: AuthStateService,
    private readonly userApi: UserApiService,
    private readonly userState: UserStateService,
    private readonly chatSocket: ChatSocketService,
    private readonly chatState: ChatStateService,
    private readonly toast: ToastService,
    private readonly router: Router,
    private readonly destroyRef: DestroyRef
  ) {
    this.currentUser = this.authState.currentUser;
    this.saving = this.userState.savingProfile;
    this.uploadingAvatar = this.userState.uploadingAvatar;
    this.deletingUserId = this.userState.deletingUserId;
    this.error = this.userState.error;
    this.profileForm = this.fb.nonNullable.group({
      name: [
        '',
        [Validators.required, Validators.minLength(2), Validators.maxLength(50), noWhitespaceValidator()]
      ],
      avatar: ['', [Validators.maxLength(500)]],
      bio: ['', [Validators.maxLength(240)]],
      showActivityStatus: [true]
    });
  }

  ngOnInit(): void {
    this.userState.setError(null);
    const user = this.currentUser();
    if (user) {
      this.profileForm.patchValue({
        name: user.name,
        avatar: user.avatar ?? '',
        bio: user.bio ?? '',
        showActivityStatus: user.showActivityStatus ?? true
      });
    }
  }

  onAvatarFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';

    if (!file) {
      return;
    }

    if (!ALLOWED_AVATAR_TYPES.includes(file.type)) {
      this.toast.error('Please choose a JPG, PNG, WebP, or GIF image.');
      return;
    }

    if (file.size > MAX_AVATAR_BYTES) {
      this.toast.error('Profile picture must be 5 MB or smaller.');
      return;
    }

    this.userApi
      .uploadAvatar(file)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updatedUser) => {
          this.profileForm.controls.avatar.setValue(updatedUser.avatar ?? '');
          this.profileForm.controls.avatar.markAsPristine();
        }
      });
  }

  onSubmit(): void {
    if (this.profileForm.invalid) {
      this.profileForm.markAllAsTouched();
      return;
    }

    const raw = this.profileForm.getRawValue();
    this.userApi
      .updateProfile({
        name: raw.name.trim(),
        avatar: raw.avatar.trim() || undefined,
        bio: raw.bio.trim(),
        showActivityStatus: raw.showActivityStatus
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.profileForm.markAsPristine();
        }
      });
  }

  requestDeleteAccount(): void {
    this.showDeleteConfirm.set(true);
  }

  cancelDeleteAccount(): void {
    this.showDeleteConfirm.set(false);
  }

  confirmDeleteAccount(): void {
    this.userApi
      .deleteOwnAccount()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.showDeleteConfirm.set(false);
          this.chatSocket.disconnect();
          this.chatState.reset();
          this.userState.reset();
          this.authState.clearAuth();
          void this.router.navigate(['/auth/login']);
        },
        error: () => {
          this.showDeleteConfirm.set(false);
        }
      });
  }
}
