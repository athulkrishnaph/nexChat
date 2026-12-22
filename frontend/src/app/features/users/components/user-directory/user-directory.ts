import { Component, DestroyRef, OnInit, Signal, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { debounceTime, distinctUntilChanged, switchMap } from 'rxjs';
import { User } from '../../../../core/models/user.model';
import { AuthStateService } from '../../../../core/services/auth-state.service';
import { AppButton } from '../../../../shared/components/app-button/app-button';
import { AppInput } from '../../../../shared/components/app-input/app-input';
import { Avatar } from '../../../../shared/components/avatar/avatar';
import { EmptyState } from '../../../../shared/components/empty-state/empty-state';
import { Loader } from '../../../../shared/components/loader/loader';
import { Modal } from '../../../../shared/components/modal/modal';
import { StatusIndicator } from '../../../../shared/components/status-indicator/status-indicator';
import { RelativeTimePipe } from '../../../../shared/pipes/relative-time.pipe';
import { ChatApiService } from '../../../chat/services/chat-api.service';
import { ChatStateService } from '../../../chat/stores/chat-state.service';
import { UserApiService } from '../../services/user-api.service';
import { UserStateService } from '../../stores/user-state.service';

interface UserSearchForm {
  query: FormControl<string>;
}

@Component({
  selector: 'app-user-directory',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    AppInput,
    AppButton,
    Avatar,
    StatusIndicator,
    Loader,
    EmptyState,
    Modal,
    RelativeTimePipe
  ],
  templateUrl: './user-directory.html',
  styleUrl: './user-directory.scss'
})
export class UserDirectory implements OnInit {
  readonly users: Signal<User[]>;
  readonly onlineCount: Signal<number>;
  readonly loading: Signal<boolean>;
  readonly error: Signal<string | null>;
  readonly selectedUser: Signal<User | null>;
  readonly startingChatFor = signal<string | null>(null);
  readonly searchForm: FormGroup<UserSearchForm>;

  constructor(
    private readonly fb: FormBuilder,
    private readonly userApi: UserApiService,
    private readonly userState: UserStateService,
    private readonly authState: AuthStateService,
    private readonly chatApi: ChatApiService,
    private readonly chatState: ChatStateService,
    private readonly router: Router,
    private readonly destroyRef: DestroyRef
  ) {
    this.users = this.userState.filteredUsers;
    this.onlineCount = this.userState.onlineCount;
    this.loading = this.userState.loading;
    this.error = this.userState.error;
    this.selectedUser = this.userState.selectedUser;
    this.searchForm = this.fb.nonNullable.group({
      query: [this.userState.searchQuery()]
    });
  }

  ngOnInit(): void {
    this.loadUsers(this.searchForm.controls.query.value);

    this.searchForm.controls.query.valueChanges
      .pipe(
        debounceTime(250),
        distinctUntilChanged(),
        switchMap((query) => {
          this.userState.setSearchQuery(query);
          return this.userApi.getUsers(query);
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe();
  }

  loadUsers(search = ''): void {
    this.userApi
      .getUsers(search)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe();
  }

  openProfile(user: User): void {
    this.userState.setSelectedUser(user);
  }

  canShowActivityStatus(user: User | null | undefined): boolean {
    return this.userState.canViewActivityStatus(user);
  }

  get currentUserShowsActivityStatus(): boolean {
    return this.authState.currentUser()?.showActivityStatus !== false;
  }

  closeProfile(): void {
    this.userState.setSelectedUser(null);
  }

  startChat(user: User): void {
    if (this.startingChatFor()) {
      return;
    }

    this.startingChatFor.set(user.id);
    this.chatApi
      .createOrGetConversation(user.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (conversation) => {
          this.startingChatFor.set(null);
          this.userState.setSelectedUser(null);
          this.chatState.setActiveConversation(conversation.id);
          void this.router.navigate(['/chat']);
        },
        error: () => {
          this.startingChatFor.set(null);
        }
      });
  }

  clearSearch(): void {
    this.searchForm.controls.query.setValue('');
    this.userState.setSearchQuery('');
  }
}
