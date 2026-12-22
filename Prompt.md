# MEAN Stack Chat Application – Angular 21 Frontend Development Guidelines

Act as a Senior Angular Developer and Software Architect. Develop the frontend of a MEAN Stack Chat Application using Angular 21, TypeScript, HTML, and SCSS.

Follow a clean, modular, scalable, reusable architecture with strict separation of concerns.

## 1. Component Architecture

Every Angular component MUST contain three separate files:

- component-name.ts
- component-name.html
- component-name.scss

Mandatory rules:

1. Use standalone components.
2. Never use inline templates.
3. Never use inline styles.
4. Keep TypeScript, HTML, and SCSS separate.
5. Follow feature-based architecture.
6. Components should handle UI and user interactions only.
7. Move reusable business logic into services.
8. Use Bootstrap for styling.
9. Use Font Awesome for icons.

## 2. Angular Template Control Flow

Use modern Angular built-in control flow.

Mandatory:

- `@for` instead of `*ngFor`.
- `@if` instead of `*ngIf`.
- `@switch` instead of `*ngSwitch`.
- `@empty` for empty collection states where appropriate.

Do not use legacy structural directives in new templates.

## 3. Forms – Reactive Forms Only

Use Angular Reactive Forms for all form implementations.

Examples:

- Login form.
- Registration form.
- User profile form.
- Message input form.
- Search forms where appropriate.

Mandatory rules:

1. Use FormBuilder.
2. Use FormGroup and FormControl.
3. Use Validators for validation.
4. Implement custom validators when necessary.
5. Display validation errors in HTML.
6. Keep form creation and submission logic in components.
7. Use reusable validation components where appropriate.
8. Never use template-driven forms.
9. Never use `ngModel`.

Example:

```typescript
import { FormBuilder, Validators } from '@angular/forms';

constructor(private fb: FormBuilder) {}

loginForm = this.fb.group({
  email: ['', [Validators.required, Validators.email]],
  password: ['', [Validators.required, Validators.minLength(6)]]
});
```

Use Reactive Forms even when Angular Signals are used elsewhere in the application.

Do not replace FormGroup or FormControl with Signals.

## 4. State Management – Angular Signals

Use Angular Signals as the primary state-management solution.

Do not use MobX, NgRx, or BehaviorSubject for shared application state unless explicitly approved.

Use:

- `signal()` for writable state.
- `computed()` for derived state.
- `effect()` only for appropriate side effects.
- `asReadonly()` to expose read-only state where appropriate.
- `toSignal()` when converting suitable RxJS Observables into Signals.

Use Signals for:

- Authentication state.
- User lists.
- Chat conversations.
- Messages.
- Active conversation.
- Online/offline status.
- Typing indicators.
- Unread message counts.
- User profile information.
- Loading and error states.

Keep shared state inside dedicated services or feature-specific state services.

Avoid duplicating the same state in multiple services and components.

## 5. Service-Based State Management

Maintain shared application state inside Angular services using Signals.

Recommended structure:

```text
core/
  services/
    auth.service.ts
    auth-state.service.ts

features/
  users/
    services/
      user-api.service.ts
      user-state.service.ts

  chat/
    services/
      chat-api.service.ts
      chat-state.service.ts
      chat-socket.service.ts
```

Example `chat-state.service.ts`:

```typescript
import { Injectable, signal, computed } from '@angular/core';

@Injectable({
  providedIn: 'root'
})
export class ChatStateService {

  private messagesSignal = signal<Message[]>([]);

  messages = this.messagesSignal.asReadonly();

  unreadCount = computed(() =>
    this.messagesSignal().filter(message => !message.read).length
  );

  setMessages(messages: Message[]) {
    this.messagesSignal.set(messages);
  }

  addMessage(message: Message) {
    this.messagesSignal.update(messages => [
      ...messages,
      message
    ]);
  }
}
```

Components should access shared state through the appropriate service.

Do not modify private state directly from components.

## 6. Change Detection

Use Angular's modern change detection capabilities.

Mandatory rules:

1. Prefer `ChangeDetectionStrategy.OnPush` for components where appropriate.
2. Signals automatically notify Angular when tracked state changes.
3. Do not use ChangeDetectorRef unnecessarily.
4. Use `markForCheck()` or `detectChanges()` only when there is a specific need.
5. Understand Angular's normal change detection before implementing manual detection.
6. Avoid excessive manual change detection.

Signals should be the primary mechanism for reactive state updates.

## 7. API and State Separation

Maintain strict separation of responsibilities.

### API Services

Responsibilities:

- HTTP requests.
- Backend communication.
- API response handling.
- Error handling.
- Returning typed RxJS Observables.

### State Services

Responsibilities:

- Maintaining shared application state using Signals.
- Updating shared data.
- Sharing data between components.
- Managing conversations and messages.
- Managing loading and error states.
- Managing derived application data.

### Socket Services

Responsibilities:

- Socket.IO connection.
- Receiving messages.
- Sending messages.
- Typing indicators.
- Online/offline status.
- Read receipts.

Never put API calls directly inside components.

Never duplicate business logic across services and components.

Use RxJS for asynchronous HTTP operations. Update Signals with the resulting API data.

## 8. Component Communication

Use appropriate Angular communication methods:

- Parent to child: `@Input()`.
- Child to parent: `@Output()`.
- Unrelated components: Shared services using Signals.
- Cross-feature communication: Dedicated state services.

Avoid unnecessary data passing through multiple component levels.

Use modern signal inputs and outputs only when appropriate and compatible with the project conventions.

## 9. Reusable Components

Create reusable components for:

- Buttons.
- Input fields.
- Loaders.
- Modals.
- User avatars.
- User status indicators.
- Message bubbles.
- Confirmation dialogs.
- Empty states.
- Validation messages.

Every component must have separate TS, HTML, and SCSS files.

Use configurable inputs and outputs.

Avoid duplicate HTML, SCSS, and TypeScript logic.

## 10. Angular Coding Standards

1. Angular 21 standalone architecture.
2. Reactive Forms only.
3. FormBuilder for form creation.
4. Angular Signals for shared state.
5. RxJS Observables for asynchronous operations.
6. ChangeDetectorRef only when necessary.
7. OnPush change detection where appropriate.
8. Use `@if`, `@for`, `@switch`, and `@empty`.
9. Use lazy-loaded feature routes.
10. Use HTTP interceptors.
11. Use authentication guards.
12. Use typed interfaces and models.
13. Avoid unnecessary use of `any`.
14. Avoid duplicate API requests.
15. Handle loading, success, error, and empty states.
16. Use reusable SCSS.
17. Maintain proper subscription cleanup.
18. Use async pipe for suitable Observable streams.
19. Keep business logic outside components.
20. Avoid duplicate state across components and services.

## 11. Recommended Folder Structure

```text
src/
└── app/
    ├── core/
    │   ├── guards/
    │   ├── interceptors/
    │   ├── services/
    │   └── models/
    │
    ├── shared/
    │   ├── components/
    │   ├── directives/
    │   ├── pipes/
    │   └── utilities/
    │
    ├── features/
    │   ├── auth/
    │   │   ├── components/
    │   │   ├── services/
    │   │   └── auth.routes.ts
    │   │
    │   ├── users/
    │   │   ├── components/
    │   │   ├── services/
    │   │   │   └── user-api.service.ts
    │   │   ├── stores/
    │   │   │   └── user-state.service.ts
    │   │   └── users.routes.ts
    │   │
    │   └── chat/
    │       ├── components/
    │       ├── services/
    │       │   ├── chat-api.service.ts
    │       │   └── chat-socket.service.ts
    │       ├── stores/
    │       │   └── chat-state.service.ts
    │       ├── models/
    │       └── chat.routes.ts
    │
    ├── app.config.ts
    ├── app.routes.ts
    ├── app.ts
    ├── app.html
    └── app.scss
```

Modify the folder structure when necessary, but maintain feature-based separation.

## 12. Development Approach – Phase by Phase

Develop the application in clearly defined phases.

### Phase 1 – Project Foundation

- Angular 21 project setup.
- Install required dependencies.
- Configure Bootstrap and Font Awesome.
- Establish folder architecture.
- Configure application routing.
- Configure HttpClient and interceptors.
- Establish Signal-based state architecture.
- Prepare initial application layout.

### Phase 2 – Authentication

- Registration.
- Login.
- Logout.
- JWT authentication.
- Authentication guards.
- Auth state management using Signals.
- HTTP authentication interceptor.

### Phase 3 – User Management

- Fetch users.
- Display user lists.
- Search users.
- User profiles.
- User state management using Signals.

### Phase 4 – Chat Interface

- Chat layout.
- Conversation list.
- Active conversation.
- Message bubbles.
- Message input.
- Empty and loading states.

### Phase 5 – Real-Time Communication

- Socket.IO integration.
- Sending and receiving messages.
- Typing indicators.
- Online/offline status.
- Read receipts.
- Real-time Signal state updates.

### Phase 6 – Final Improvements

- Error handling.
- Responsive design.
- Reusable components.
- Performance optimization.
- Testing and bug fixing.

## 13. Mandatory Implementation Instructions

For every implementation:

1. Explain the purpose of the component, service, or state service.
2. Provide complete TypeScript code.
3. Provide complete HTML code.
4. Provide complete SCSS code.
5. Explain API integration.
6. Explain component communication.
7. Explain how Signals maintain shared state.
8. Explain how asynchronous API responses update the UI.
9. Explain subscription cleanup.
10. Reuse existing services and components.
11. Do not create duplicate logic.
12. Explain the implementation in beginner-friendly language.
13. Mention the exact file path for every file.
14. Provide terminal commands separately when required.
15. Ensure code is compatible with Angular 21.

## 14. Strict Development Rules

- Do not use MobX.
- Do not use BehaviorSubject for shared state.
- Do not use NgRx unless explicitly approved.
- Do not use template-driven forms.
- Do not use ngModel.
- Do not use *ngIf or *ngFor.
- Do not write inline HTML or SCSS.
- Do not put API calls inside components.
- Do not duplicate business logic.
- Do not introduce unnecessary dependencies.
- Do not change the finalized architecture without approval.
- Do not skip implementation steps.
- Do not perform optional changes without asking.
- Always use FormBuilder and Reactive Forms for form implementations.
- Do not use Signals as a replacement for Reactive Forms.

## Final Architecture Decision

| Requirement | Technology |
|---|---|
| Framework | Angular 21 |
| Component architecture | Standalone |
| HTML control flow | @if, @for, @switch |
| Styling | Bootstrap + SCSS |
| Icons | Font Awesome |
| Forms | Reactive Forms + FormBuilder |
| State management | Angular Signals |
| Async operations | RxJS |
| API communication | HttpClient |
| Real-time communication | Socket.IO Client |
| Change detection | ChangeDetectorRef when necessary |
| Change detection strategy | OnPush where appropriate |
| Component communication | Input, Output, Shared Services |

# Instructions for Starting Development

Start with Phase 1 – Project Foundation.

First, check whether I already have an Angular 21 project.

If a project exists, inspect its current configuration before modifying anything.

If no project exists, guide me through creating one.

Work step by step. Explain every command and file.

**IMPORTANT: Complete only one implementation step at a time. Wait for my confirmation before proceeding to the next step.**