import { Injectable, Signal, computed, signal } from '@angular/core';
import { User, UserStatus } from '../../../core/models/user.model';
import { AuthStateService } from '../../../core/services/auth-state.service';

/**
 * Maintains user directory, selection, search, and live online status using Signals.
 */
@Injectable({
  providedIn: 'root'
})
export class UserStateService {
  private readonly usersSignal = signal<User[]>([]);
  private readonly selectedUserSignal = signal<User | null>(null);
  private readonly searchQuerySignal = signal<string>('');
  private readonly onlineUserIdsSignal = signal<Set<string>>(new Set());
  private readonly loadingSignal = signal<boolean>(false);
  private readonly savingProfileSignal = signal<boolean>(false);
  private readonly uploadingAvatarSignal = signal<boolean>(false);
  private readonly deletingUserIdSignal = signal<string | null>(null);
  private readonly errorSignal = signal<string | null>(null);

  readonly selectedUser = this.selectedUserSignal.asReadonly();
  readonly searchQuery = this.searchQuerySignal.asReadonly();
  readonly onlineUserIds = this.onlineUserIdsSignal.asReadonly();
  readonly loading = this.loadingSignal.asReadonly();
  readonly savingProfile = this.savingProfileSignal.asReadonly();
  readonly uploadingAvatar = this.uploadingAvatarSignal.asReadonly();
  readonly deletingUserId = this.deletingUserIdSignal.asReadonly();
  readonly error = this.errorSignal.asReadonly();

  readonly users: Signal<User[]>;
  readonly otherUsers: Signal<User[]>;
  readonly filteredUsers: Signal<User[]>;
  readonly onlineCount: Signal<number>;

  constructor(private readonly authState: AuthStateService) {
    this.users = computed<User[]>(() => {
      const onlineIds = this.onlineUserIdsSignal();
      return this.usersSignal().map((user) => ({
        ...user,
        status: (onlineIds.has(user.id)
          ? 'online'
          : user.status === 'away'
            ? 'away'
            : 'offline') as UserStatus
      }));
    });

    this.otherUsers = computed<User[]>(() => {
      const currentId = this.authState.currentUserId();
      return this.users().filter((user) => user.id !== currentId);
    });

    this.filteredUsers = computed<User[]>(() => {
      const query = this.searchQuerySignal().trim().toLowerCase();
      const list = this.otherUsers();
      if (!query) {
        return list;
      }
      return list.filter(
        (user) =>
          user.name.toLowerCase().includes(query) ||
          user.email.toLowerCase().includes(query)
      );
    });

    this.onlineCount = computed(
      () =>
        this.otherUsers().filter(
          (user) => user.status === 'online' && user.showActivityStatus !== false
        ).length
    );
  }

  setUsers(users: User[]): void {
    this.usersSignal.set(users);
  }

  upsertUser(user: User): void {
    this.usersSignal.update((list) => {
      const exists = list.some((item) => item.id === user.id);
      if (exists) {
        return list.map((item) => (item.id === user.id ? user : item));
      }
      return [...list, user];
    });
  }

  removeUser(userId: string): void {
    this.usersSignal.update((list) => list.filter((user) => user.id !== userId));
    this.onlineUserIdsSignal.update((current) => {
      if (!current.has(userId)) {
        return current;
      }
      const next = new Set(current);
      next.delete(userId);
      return next;
    });

    const selected = this.selectedUserSignal();
    if (selected && selected.id === userId) {
      this.selectedUserSignal.set(null);
    }
  }

  setSelectedUser(user: User | null): void {
    this.selectedUserSignal.set(user);
  }

  setSearchQuery(query: string): void {
    this.searchQuerySignal.set(query);
  }

  setOnlineUserIds(userIds: string[]): void {
    this.onlineUserIdsSignal.set(new Set(userIds));
  }

  updateUserStatus(userId: string, status: UserStatus, lastSeen?: string): void {
    this.onlineUserIdsSignal.update((current) => {
      const next = new Set(current);
      if (status === 'online') {
        next.add(userId);
      } else {
        next.delete(userId);
      }
      return next;
    });

    this.usersSignal.update((list) =>
      list.map((user) =>
        user.id === userId
          ? { ...user, status, lastSeen: lastSeen ?? user.lastSeen }
          : user
      )
    );

    const selected = this.selectedUserSignal();
    if (selected && selected.id === userId) {
      this.selectedUserSignal.set({
        ...selected,
        status,
        lastSeen: lastSeen ?? selected.lastSeen
      });
    }
  }

  updateUserActivityPreference(userId: string, showActivityStatus: boolean): void {
    this.usersSignal.update((list) =>
      list.map((user) =>
        user.id === userId ? { ...user, showActivityStatus } : user
      )
    );

    const selected = this.selectedUserSignal();
    if (selected && selected.id === userId) {
      this.selectedUserSignal.set({
        ...selected,
        showActivityStatus
      });
    }
  }

  canViewActivityStatus(targetUser: User | null | undefined): boolean {
    const currentUser = this.authState.currentUser();
    if (currentUser?.showActivityStatus === false) {
      return false;
    }
    if (!targetUser || targetUser.showActivityStatus === false) {
      return false;
    }
    return true;
  }

  setLoading(loading: boolean): void {
    this.loadingSignal.set(loading);
  }

  setSavingProfile(saving: boolean): void {
    this.savingProfileSignal.set(saving);
  }

  setUploadingAvatar(uploading: boolean): void {
    this.uploadingAvatarSignal.set(uploading);
  }

  setDeletingUserId(userId: string | null): void {
    this.deletingUserIdSignal.set(userId);
  }

  setError(error: string | null): void {
    this.errorSignal.set(error);
  }

  reset(): void {
    this.usersSignal.set([]);
    this.selectedUserSignal.set(null);
    this.searchQuerySignal.set('');
    this.onlineUserIdsSignal.set(new Set());
    this.loadingSignal.set(false);
    this.savingProfileSignal.set(false);
    this.uploadingAvatarSignal.set(false);
    this.deletingUserIdSignal.set(null);
    this.errorSignal.set(null);
  }
}
