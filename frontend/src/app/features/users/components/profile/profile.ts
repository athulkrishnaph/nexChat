import { Component, DestroyRef, OnInit, Signal, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { PreKeyInventory, RegisteredDevice } from '../../../../core/models/e2ee.model';
import { User } from '../../../../core/models/user.model';
import { AuthStateService } from '../../../../core/services/auth-state.service';
import { EncryptionService } from '../../../../core/services/encryption.service';
import { E2eeKeyStatus, KeyManagementService } from '../../../../core/services/key-management.service';
import { ToastService } from '../../../../core/services/toast.service';
import { AppButton } from '../../../../shared/components/app-button/app-button';
import { AppInput } from '../../../../shared/components/app-input/app-input';
import { Avatar } from '../../../../shared/components/avatar/avatar';
import { ConfirmationDialog } from '../../../../shared/components/confirmation-dialog/confirmation-dialog';
import { StatusIndicator } from '../../../../shared/components/status-indicator/status-indicator';
import { ValidationMessage } from '../../../../shared/components/validation-message/validation-message';
import { RelativeTimePipe } from '../../../../shared/pipes/relative-time.pipe';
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

interface BackupPassphraseForm {
  passphrase: FormControl<string>;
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
    ConfirmationDialog,
    RelativeTimePipe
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

  readonly e2eeStatus: Signal<E2eeKeyStatus>;
  readonly currentDeviceId: Signal<number | null>;
  readonly ownDevices: Signal<RegisteredDevice[]>;
  readonly keyInventory: Signal<PreKeyInventory | null>;
  readonly localFingerprint: Signal<string>;

  readonly showDeleteConfirm = signal(false);
  readonly rotatingKeys = signal(false);
  readonly revokingDeviceId = signal<number | null>(null);
  readonly exportingBackup = signal(false);
  readonly importingBackup = signal(false);

  readonly profileForm: FormGroup<ProfileForm>;
  readonly backupForm: FormGroup<BackupPassphraseForm>;

  constructor(
    private readonly fb: FormBuilder,
    private readonly authState: AuthStateService,
    private readonly userApi: UserApiService,
    private readonly userState: UserStateService,
    private readonly chatSocket: ChatSocketService,
    private readonly chatState: ChatStateService,
    private readonly encryption: EncryptionService,
    private readonly keyManagement: KeyManagementService,
    private readonly toast: ToastService,
    private readonly router: Router,
    private readonly destroyRef: DestroyRef
  ) {
    this.currentUser = this.authState.currentUser;
    this.saving = this.userState.savingProfile;
    this.uploadingAvatar = this.userState.uploadingAvatar;
    this.deletingUserId = this.userState.deletingUserId;
    this.error = this.userState.error;

    this.e2eeStatus = this.keyManagement.keyStatus;
    this.currentDeviceId = this.keyManagement.deviceId;
    this.ownDevices = this.keyManagement.ownDevices;
    this.keyInventory = this.keyManagement.inventory;
    this.localFingerprint = this.encryption.localFingerprint;

    this.profileForm = this.fb.nonNullable.group({
      name: [
        '',
        [Validators.required, Validators.minLength(2), Validators.maxLength(50), noWhitespaceValidator()]
      ],
      avatar: ['', [Validators.maxLength(500)]],
      bio: ['', [Validators.maxLength(240)]],
      showActivityStatus: [true]
    });

    this.backupForm = this.fb.nonNullable.group({
      passphrase: ['', [Validators.required, Validators.minLength(8)]]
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

    void this.loadSecurityState();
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

  async rotatePreKeys(): Promise<void> {
    if (this.rotatingKeys()) {
      return;
    }
    this.rotatingKeys.set(true);
    try {
      const result = await this.encryption.rotatePreKeysNow();
      if (result && (result.signedRotated || result.kyberRotated || result.oneTimeReplenished)) {
        this.toast.success('Prekeys rotated and synced.');
      } else {
        this.toast.info('Your encryption prekeys are already up to date.');
      }
    } catch (err) {
      this.toast.error(err instanceof Error ? err.message : 'Failed to rotate encryption keys.');
    } finally {
      this.rotatingKeys.set(false);
    }
  }

  revokeDevice(deviceId: number): void {
    if (this.revokingDeviceId() !== null) {
      return;
    }

    this.revokingDeviceId.set(deviceId);
    this.keyManagement
      .revokeDevice(deviceId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.revokingDeviceId.set(null);
          this.toast.info(`Device #${deviceId} has been revoked.`);
          if (deviceId === this.currentDeviceId()) {
            void this.encryption.handleCurrentDeviceRevoked();
          }
        },
        error: (err: unknown) => {
          this.revokingDeviceId.set(null);
          this.toast.error(err instanceof Error ? err.message : 'Failed to revoke device.');
        }
      });
  }

  async exportKeyBackup(): Promise<void> {
    if (this.backupForm.invalid) {
      this.backupForm.markAllAsTouched();
      return;
    }

    this.exportingBackup.set(true);
    try {
      const passphrase = this.backupForm.controls.passphrase.value;
      const json = await this.encryption.exportEncryptedBackup(passphrase);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `nexchat-e2ee-backup-d${this.currentDeviceId() ?? 1}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
      this.toast.success('Encrypted backup downloaded.');
    } catch (err) {
      this.toast.error(err instanceof Error ? err.message : 'Failed to export backup.');
    } finally {
      this.exportingBackup.set(false);
    }
  }

  async onBackupFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';

    if (!file) {
      return;
    }

    if (this.backupForm.invalid) {
      this.backupForm.markAllAsTouched();
      this.toast.warning('Enter your backup passphrase first before selecting a backup file.');
      return;
    }

    this.importingBackup.set(true);
    try {
      const text = await file.text();
      const restoredCount = await this.encryption.importEncryptedBackup(
        this.backupForm.controls.passphrase.value,
        text
      );
      this.toast.success(`Restored ${restoredCount} encrypted message cache entries.`);
    } catch (err) {
      this.toast.error(err instanceof Error ? err.message : 'Failed to restore backup.');
    } finally {
      this.importingBackup.set(false);
    }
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
          void this.encryption.handleCurrentDeviceRevoked();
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

  private async loadSecurityState(): Promise<void> {
    try {
      await this.encryption.ensureInitialized();
      this.keyManagement.getOwnDevices().pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
      const devId = this.encryption.currentDeviceId;
      if (devId) {
        this.keyManagement
          .getPreKeyInventory(devId)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe();
      }
    } catch {
      // Handled by KeyManagementService error state
    }
  }
}
