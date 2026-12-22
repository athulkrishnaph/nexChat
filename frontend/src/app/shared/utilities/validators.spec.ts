import { FormControl, FormGroup } from '@angular/forms';
import { noWhitespaceValidator, passwordMatchValidator } from './validators';

describe('Custom Reactive Form Validators', () => {
  it('flags whitespace-only input in noWhitespaceValidator', () => {
    const control = new FormControl('   ', [noWhitespaceValidator()]);
    expect(control.errors).toEqual({ whitespace: true });

    control.setValue('hello');
    expect(control.errors).toBeNull();
  });

  it('flags mismatched passwords in passwordMatchValidator', () => {
    const form = new FormGroup(
      {
        password: new FormControl('secret123'),
        confirmPassword: new FormControl('different')
      },
      { validators: [passwordMatchValidator('password', 'confirmPassword')] }
    );

    expect(form.errors).toEqual({ passwordMismatch: true });
    expect(form.controls.confirmPassword.errors).toEqual({ passwordMismatch: true });

    form.controls.confirmPassword.setValue('secret123');
    expect(form.errors).toBeNull();
    expect(form.controls.confirmPassword.errors).toBeNull();
  });
});
