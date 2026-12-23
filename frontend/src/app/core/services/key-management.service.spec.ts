import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { KeyManagementService } from './key-management.service';

describe('KeyManagementService', () => {
  let service: KeyManagementService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()]
    });
    service = TestBed.inject(KeyManagementService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('publishes device public keys and updates deviceId and inventory signals', () => {
    let resultDeviceId = 0;

    service
      .publishKeys({
        deviceId: 1,
        deviceName: 'Chrome',
        deviceType: 'web',
        registrationId: 1234,
        identityKey: {
          version: 1,
          x25519PublicKey: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
          ed25519PublicKey: 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB='
        },
        ecSignedPreKey: {
          keyId: 1,
          publicKey: 'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC=',
          signature: 'DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD='
        }
      })
      .subscribe((res) => {
        resultDeviceId = res.device.deviceId;
      });

    const req = httpMock.expectOne(`${environment.apiUrl}/keys/publish`);
    expect(req.request.method).toBe('POST');
    req.flush({
      device: {
        id: 'dev-1',
        userId: 'u1',
        deviceId: 1,
        deviceName: 'Chrome',
        deviceType: 'web',
        registrationId: 1234,
        identityKey: {
          version: 1,
          x25519PublicKey: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
          ed25519PublicKey: 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB='
        },
        status: 'active',
        lastSeenAt: '2026-01-01T00:00:00.000Z',
        createdAt: '2026-01-01T00:00:00.000Z'
      },
      inventory: {
        ecSignedPreKey: {
          keyId: 1,
          publicKey: 'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC=',
          createdAt: 1,
          expiresAt: 2
        },
        kemLastResortPreKey: null,
        ecOneTimePreKeyCount: 25,
        kemOneTimePreKeyCount: 25
      }
    });

    expect(resultDeviceId).toBe(1);
    expect(service.deviceId()).toBe(1);
    expect(service.inventory()?.ecOneTimePreKeyCount).toBe(25);
  });

  it('marks current device revoked when revoking active deviceId', () => {
    service.setDeviceId(2);
    service.setStatus('ready');

    service.revokeDevice(2).subscribe();

    const req = httpMock.expectOne(`${environment.apiUrl}/keys/devices/2`);
    expect(req.request.method).toBe('DELETE');
    req.flush({
      message: 'Device revoked successfully.',
      device: {
        id: 'dev-2',
        userId: 'u1',
        deviceId: 2,
        deviceName: 'Edge',
        deviceType: 'web',
        registrationId: 5678,
        identityKey: {
          version: 1,
          x25519PublicKey: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
          ed25519PublicKey: 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB='
        },
        status: 'revoked',
        lastSeenAt: '2026-01-01T00:00:00.000Z',
        createdAt: '2026-01-01T00:00:00.000Z'
      }
    });

    expect(service.keyStatus()).toBe('revoked');
  });
});
