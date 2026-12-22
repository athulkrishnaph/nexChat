import { Component, DestroyRef, OnInit, Signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthStateService } from '../../../../core/services/auth-state.service';
import { AuthService } from '../../../../core/services/auth.service';
import { AppButton } from '../../../../shared/components/app-button/app-button';
import { AppInput } from '../../../../shared/components/app-input/app-input';
import { noWhitespaceValidator, passwordMatchValidator } from '../../../../shared/utilities/validators';

interface RegisterForm {
  name: FormControl<string>;
  email: FormControl<string>;
  password: FormControl<string>;
  confirmPassword: FormControl<string>;
}

@Component({
  selector: 'app-register',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink, AppInput, AppButton],
  templateUrl: './register.html',
  styleUrl: './register.scss'
})
export class Register implements OnInit {
  readonly loading: Signal<boolean>;
  readonly error: Signal<string | null>;
  readonly registerForm: FormGroup<RegisterForm>;

  constructor(
    private readonly fb: FormBuilder,
    private readonly authService: AuthService,
    private readonly authState: AuthStateService,
    private readonly router: Router,
    private readonly destroyRef: DestroyRef
  ) {
    this.loading = this.authState.loading;
    this.error = this.authState.error;
    this.registerForm = this.fb.nonNullable.group(
      {
        name: [
          '',
          [Validators.required, Validators.minLength(2), Validators.maxLength(50), noWhitespaceValidator()]
        ],
        email: ['', [Validators.required, Validators.email]],
        password: ['', [Validators.required, Validators.minLength(6), Validators.maxLength(100)]],
        confirmPassword: ['', [Validators.required]]
      },
      {
        validators: [passwordMatchValidator('password', 'confirmPassword')]
      }
    );
  }

  ngOnInit(): void {
    this.authState.setError(null);
  }

  onSubmit(): void {
    if (this.registerForm.invalid) {
      this.registerForm.markAllAsTouched();
      return;
    }

    const { name, email, password } = this.registerForm.getRawValue();
    this.authService
      .register({ name: name.trim(), email: email.trim(), password })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          void this.router.navigate(['/chat']);
        }
      });
  }
}
