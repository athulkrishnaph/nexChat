import {
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  OnInit,
  Output,
  Signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { UserStatus } from '../../../../core/models/user.model';
import { AppButton } from '../../../../shared/components/app-button/app-button';
import { AppInput } from '../../../../shared/components/app-input/app-input';
import { Avatar } from '../../../../shared/components/avatar/avatar';
import { EmptyState } from '../../../../shared/components/empty-state/empty-state';
import { Loader } from '../../../../shared/components/loader/loader';
import { RelativeTimePipe } from '../../../../shared/pipes/relative-time.pipe';
import { UserStateService } from '../../../users/stores/user-state.service';
import { Conversation } from '../../models/chat.model';
import { ChatStateService } from '../../stores/chat-state.service';

interface ConversationSearchForm {
  query: FormControl<string>;
}

@Component({
  selector: 'app-conversation-list',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    AppInput,
    AppButton,
    Avatar,
    Loader,
    EmptyState,
    RelativeTimePipe
  ],
  templateUrl: './conversation-list.html',
  styleUrl: './conversation-list.scss'
})
export class ConversationList implements OnInit {
  @Input() activeConversationId: string | null = null;
  @Output() conversationSelected = new EventEmitter<Conversation>();
  @Output() conversationDeleteRequested = new EventEmitter<Conversation>();

  readonly conversations: Signal<Conversation[]>;
  readonly loading: Signal<boolean>;
  readonly searchForm: FormGroup<ConversationSearchForm>;

  constructor(
    private readonly fb: FormBuilder,
    private readonly chatState: ChatStateService,
    private readonly userState: UserStateService,
    private readonly destroyRef: DestroyRef
  ) {
    this.conversations = this.chatState.filteredConversations;
    this.loading = this.chatState.loadingConversations;
    this.searchForm = this.fb.nonNullable.group({
      query: [this.chatState.conversationSearch()]
    });
  }

  ngOnInit(): void {
    this.searchForm.controls.query.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => {
        this.chatState.setConversationSearch(value);
      });
  }

  getTitle(conversation: Conversation): string {
    return this.chatState.getConversationTitle(conversation);
  }

  getOtherAvatar(conversation: Conversation): string | undefined {
    return this.chatState.getOtherParticipant(conversation)?.avatar;
  }

  getOtherStatus(conversation: Conversation): UserStatus {
    return this.chatState.getOtherParticipant(conversation)?.status ?? 'offline';
  }

  canShowActivityStatus(conversation: Conversation): boolean {
    return this.userState.canViewActivityStatus(this.chatState.getOtherParticipant(conversation));
  }

  getLastMessagePreview(conversation: Conversation): string {
    const last = conversation.lastMessage;
    if (!last) {
      return 'No messages yet';
    }
    if (last.decryptionError) {
      return 'Encrypted message';
    }
    if (last.content) {
      return last.content;
    }
    const firstAttachment = last.attachments?.[0];
    if (!firstAttachment) {
      return 'No messages yet';
    }
    switch (firstAttachment.type) {
      case 'image':
        return 'Photo';
      case 'video':
        return 'Video';
      default:
        return firstAttachment.name || 'Document';
    }
  }

  selectConversation(conversation: Conversation): void {
    this.conversationSelected.emit(conversation);
  }

  requestDeleteConversation(event: MouseEvent, conversation: Conversation): void {
    event.stopPropagation();
    this.conversationDeleteRequested.emit(conversation);
  }
}
