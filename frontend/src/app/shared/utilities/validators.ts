import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';

/**
 * Rejects strings that contain only whitespace characters when a value is entered.
 */
export function noWhitespaceValidator(): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const value = control.value;
    if (typeof value !== 'string' || value.length === 0) {
      return null;
    }
    return value.trim().length === 0 ? { whitespace: true } : null;
  };
}

/**
 * Validates that two password controls in a FormGroup match.
 */
export function passwordMatchValidator(
  passwordControlName: string,
  confirmControlName: string
): ValidatorFn {
  return (group: AbstractControl): ValidationErrors | null => {
    const passwordControl = group.get(passwordControlName);
    const confirmControl = group.get(confirmControlName);

    if (!passwordControl || !confirmControl) {
      return null;
    }

    const password = passwordControl.value as string | null;
    const confirm = confirmControl.value as string | null;

    if (confirm && password !== confirm) {
      const existingErrors = confirmControl.errors ?? {};
      if (!existingErrors['passwordMismatch']) {
        confirmControl.setErrors({ ...existingErrors, passwordMismatch: true });
      }
      return { passwordMismatch: true };
    }

    if (confirmControl.errors?.['passwordMismatch']) {
      const { passwordMismatch: _removed, ...remainingErrors } = confirmControl.errors;
      confirmControl.setErrors(Object.keys(remainingErrors).length ? remainingErrors : null);
    }

    return null;
  };
}
