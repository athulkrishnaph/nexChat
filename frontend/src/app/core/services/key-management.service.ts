import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Injectable, signal } from '@angular/core';
import { Observable, catchError, map, tap, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiErrorResponse } from '../models/api.model';
import {
  CompositeIdentityPublic,
  DeviceType,
  IdentityMismatchAlert,
  IdentityNamespace,
  PreKeyBundleResponse,
  PreKeyInventory,
  RegisteredDevice
} from '../models/e2ee.model';

export type E2eeKeyStatus = 'uninitialized' | 'initializing' | 'ready' | 'revoked' | 'error';

export interface PublishKeysPayload {
  deviceId?: number;
  deviceName?: string;
  deviceType?: DeviceType;
  registrationId: number;
  identityKey: CompositeIdentityPublic;
  identityCommitment?: string;
  identityType?: IdentityNamespace;
  ecSignedPreKey: {
    keyId: number;
    publicKey: string;
    signature: string;
    expiresAt?: number;
  };
  kemLastResortPreKey?: {
    keyId: number;
    publicKey: string;
    signature: string;
  };
  oneTimePreKeys?: Array<{
    type: 'ecPreKey' | 'kemOneTimePreKey';
    keyId: number;
    publicKey: string;
    signature?: string;
  }>;
}

/**
 * Manages public key publication, prekey bundle retrieval, device registration,
 * and revocation state via Angular Signals and the `/api/keys` backend API.
 */
@Injectable({
  providedIn: 'root'
})
export class KeyManagementService {
  private readonly apiBase = `${environment.apiUrl}/keys`;

  private readonly deviceIdSignal = signal<number | null>(null);
  private readonly ownDevicesSignal = signal<RegisteredDevice[]>([]);
  private readonly inventorySignal = signal<PreKeyInventory | null>(null);
  private readonly statusSignal = signal<E2eeKeyStatus>('uninitialized');
  private readonly errorSignal = signal<string | null>(null);
  private readonly identityMismatchSignal = signal<IdentityMismatchAlert | null>(null);
  private readonly devicesByUserSignal = signal<Record<string, RegisteredDevice[]>>({});

  readonly deviceId = this.deviceIdSignal.asReadonly();
  readonly ownDevices = this.ownDevicesSignal.asReadonly();
  readonly inventory = this.inventorySignal.asReadonly();
  readonly keyStatus = this.statusSignal.asReadonly();
  readonly keyError = this.errorSignal.asReadonly();
  readonly identityMismatch = this.identityMismatchSignal.asReadonly();
  readonly devicesByUser = this.devicesByUserSignal.asReadonly();

  constructor(private readonly http: HttpClient) {}

  setDeviceId(deviceId: number | null): void {
    this.deviceIdSignal.set(deviceId);
  }

  setStatus(status: E2eeKeyStatus): void {
    this.statusSignal.set(status);
  }

  setError(error: string | null): void {
    this.errorSignal.set(error);
  }

  setIdentityMismatch(alert: IdentityMismatchAlert | null): void {
    this.identityMismatchSignal.set(alert);
  }

  updateCachedUserDevices(userId: string, devices: RegisteredDevice[]): void {
    this.devicesByUserSignal.update((mapState) => ({
      ...mapState,
      [userId]: devices
    }));
  }

  resetState(): void {
    this.deviceIdSignal.set(null);
    this.ownDevicesSignal.set([]);
    this.inventorySignal.set(null);
    this.statusSignal.set('uninitialized');
    this.errorSignal.set(null);
    this.identityMismatchSignal.set(null);
    this.devicesByUserSignal.set({});
  }

  allocateDeviceId(): Observable<number> {
    return this.http.post<{ deviceId: number }>(`${this.apiBase}/devices/allocate`, {}).pipe(
      map((res) => res.deviceId),
      catchError((err: unknown) => throwError(() => new Error(this.extractError(err))))
    );
  }

  publishKeys(
    payload: PublishKeysPayload
  ): Observable<{ device: RegisteredDevice; inventory: PreKeyInventory }> {
    return this.http
      .post<{ device: RegisteredDevice; inventory: PreKeyInventory }>(
        `${this.apiBase}/publish`,
        payload
      )
      .pipe(
        tap((res) => {
          this.deviceIdSignal.set(res.device.deviceId);
          this.inventorySignal.set(res.inventory);
          this.ownDevicesSignal.update((list) => {
            const exists = list.some((d) => d.deviceId === res.device.deviceId);
            return exists
              ? list.map((d) => (d.deviceId === res.device.deviceId ? res.device : d))
              : [...list, res.device];
          });
        }),
        catchError((err: unknown) => throwError(() => new Error(this.extractError(err))))
      );
  }

  uploadOneTimePreKeys(
    deviceId: number,
    keys: NonNullable<PublishKeysPayload['oneTimePreKeys']>,
    identityType: IdentityNamespace = 'aci'
  ): Observable<PreKeyInventory> {
    return this.http
      .post<{ inventory: PreKeyInventory }>(`${this.apiBase}/one-time-prekeys`, {
        deviceId,
        identityType,
        keys
      })
      .pipe(
        map((res) => res.inventory),
        tap((inventory) => {
          this.inventorySignal.set(inventory);
        }),
        catchError((err: unknown) => throwError(() => new Error(this.extractError(err))))
      );
  }

  getPreKeyInventory(
    deviceId: number,
    identityType: IdentityNamespace = 'aci'
  ): Observable<PreKeyInventory> {
    const params = new HttpParams().set('identityType', identityType);
    return this.http
      .get<{ inventory: PreKeyInventory }>(`${this.apiBase}/inventory/${deviceId}`, { params })
      .pipe(
        map((res) => res.inventory),
        tap((inventory) => {
          this.inventorySignal.set(inventory);
        }),
        catchError((err: unknown) => throwError(() => new Error(this.extractError(err))))
      );
  }

  getOwnDevices(): Observable<RegisteredDevice[]> {
    return this.http.get<{ devices: RegisteredDevice[] }>(`${this.apiBase}/devices`).pipe(
      map((res) => res.devices),
      tap((devices) => {
        this.ownDevicesSignal.set(devices);
        const myId = this.deviceIdSignal();
        const mine = myId ? devices.find((d) => d.deviceId === myId) : undefined;
        if (mine?.status === 'revoked') {
          this.statusSignal.set('revoked');
        }
      }),
      catchError((err: unknown) => throwError(() => new Error(this.extractError(err))))
    );
  }

  getUserDevices(userId: string): Observable<RegisteredDevice[]> {
    return this.http
      .get<{ devices: RegisteredDevice[] }>(`${this.apiBase}/devices/${userId}`)
      .pipe(
        map((res) => res.devices),
        tap((devices) => {
          this.updateCachedUserDevices(userId, devices);
        }),
        catchError((err: unknown) => throwError(() => new Error(this.extractError(err))))
      );
  }

  fetchPreKeyBundle(
    userId: string,
    deviceId: number,
    identityType: IdentityNamespace = 'aci'
  ): Observable<PreKeyBundleResponse> {
    const params = new HttpParams().set('identityType', identityType);
    return this.http
      .get<{ bundle: PreKeyBundleResponse }>(`${this.apiBase}/${userId}/${deviceId}`, { params })
      .pipe(
        map((res) => res.bundle),
        catchError((err: unknown) => throwError(() => new Error(this.extractError(err))))
      );
  }

  revokeDevice(deviceId: number): Observable<RegisteredDevice> {
    return this.http
      .delete<{ message: string; device: RegisteredDevice }>(
        `${this.apiBase}/devices/${deviceId}`
      )
      .pipe(
        map((res) => res.device),
        tap((revoked) => {
          this.ownDevicesSignal.update((list) =>
            list.map((d) => (d.deviceId === revoked.deviceId ? revoked : d))
          );
          if (this.deviceIdSignal() === revoked.deviceId) {
            this.statusSignal.set('revoked');
          }
        }),
        catchError((err: unknown) => throwError(() => new Error(this.extractError(err))))
      );
  }

  private extractError(err: unknown): string {
    if (err instanceof HttpErrorResponse) {
      const body = err.error as ApiErrorResponse | null;
      if (body?.message) {
        return body.message;
      }
    }
    return 'Key management request failed.';
  }
}
