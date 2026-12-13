import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, string>();
const refuse = new Set<string>();
vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn((k: string) => Promise.resolve(store.get(k) ?? null)),
  setItemAsync: vi.fn((k: string, v: string) => {
    store.set(k, v);
    return Promise.resolve();
  }),
  deleteItemAsync: vi.fn((k: string) => {
    if (refuse.has(k)) return Promise.reject(new Error('refused'));
    store.delete(k);
    return Promise.resolve();
  }),
}));
const api = vi.hoisted(() => ({ registerDevice: vi.fn(), retireDevice: vi.fn(() => Promise.resolve()), setDeviceExternalId: vi.fn() }));
vi.mock('@lupira/maps-api/fetch/location', () => api);
vi.mock('@danbro96/lupira-expo-diagnostics/log', () => ({ logDebug: vi.fn() }));
vi.mock('expo-application', () => ({ getAndroidId: () => 'android-1' }));
const seqBumps = vi.hoisted(() => [] as { seq: number; keyStored: boolean }[]);
vi.mock('./locationQueue', () => ({
  ensureSeqAbove: vi.fn((_tx: unknown, seq: number) => {
    seqBumps.push({ seq, keyStored: store.has('lupira.maps.location.apiKey') });
    return Promise.resolve();
  }),
}));

const { bindExternalId, clearDeviceCredentials, ensureDevice, forgetDevice, loadDevice } = await import('./locationDevice');
const db = { exclusive: <T>(fn: (tx: object) => Promise<T>) => fn({}) } as never;

beforeEach(() => {
  store.clear();
  refuse.clear();
  seqBumps.length = 0;
  api.registerDevice.mockReset();
  api.setDeviceExternalId.mockReset();
  store.set('lupira.maps.location.deviceId', 'dev-1');
  store.set('lupira.maps.location.apiKey', 'key-1');
});

describe('credential deletes', () => {
  it('clears both keys', async () => {
    await clearDeviceCredentials();
    expect(await loadDevice()).toBeNull();
  });

  it('finishes when a delete is refused, dropping what it can', async () => {
    refuse.add('lupira.maps.location.apiKey');
    await expect(clearDeviceCredentials()).resolves.toBeUndefined();
    expect(store.has('lupira.maps.location.deviceId')).toBe(false);
    expect(await loadDevice()).toBeNull();
  });

  it('forgetDevice finishes when a delete is refused', async () => {
    refuse.add('lupira.maps.location.deviceId');
    await expect(forgetDevice()).resolves.toBeUndefined();
  });
});

describe('ensureDevice', () => {
  beforeEach(() => store.clear());

  it('registers with the Android ID and stores the credentials and the binding', async () => {
    api.registerDevice.mockResolvedValue({ device: { id: 'dev-2' }, apiKey: 'key-2', keyId: 'k' });
    expect(await ensureDevice(db, 'This phone')).toEqual({ deviceId: 'dev-2', apiKey: 'key-2' });
    expect(api.registerDevice).toHaveBeenCalledWith({ kind: 'Phone', label: 'This phone', externalId: 'android-1' });
    expect(store.get('lupira.maps.location.externalId')).toBe('android-1');
    expect(seqBumps).toEqual([]);
  });

  it('lifts the seq counter above a returning device before storing its key', async () => {
    api.registerDevice.mockResolvedValue({ device: { id: 'dev-1' }, apiKey: 'key-3', keyId: 'k', lastSeq: 40 });
    await ensureDevice(db, 'This phone');
    expect(seqBumps).toEqual([{ seq: 40, keyStored: false }]);
    expect(await loadDevice()).toEqual({ deviceId: 'dev-1', apiKey: 'key-3' });
  });

  it('keeps stored credentials without a fetch', async () => {
    store.set('lupira.maps.location.deviceId', 'dev-1');
    store.set('lupira.maps.location.apiKey', 'key-1');
    expect(await ensureDevice(db, 'This phone')).toEqual({ deviceId: 'dev-1', apiKey: 'key-1' });
    expect(api.registerDevice).not.toHaveBeenCalled();
  });
});

describe('bindExternalId', () => {
  it('binds an unbound device once', async () => {
    api.setDeviceExternalId.mockResolvedValue({});
    await bindExternalId();
    await bindExternalId();
    expect(api.setDeviceExternalId).toHaveBeenCalledTimes(1);
    expect(api.setDeviceExternalId).toHaveBeenCalledWith('dev-1', { externalId: 'android-1' });
  });

  it('skips without credentials', async () => {
    store.clear();
    await bindExternalId();
    expect(api.setDeviceExternalId).not.toHaveBeenCalled();
  });

  it('leaves the device unbound when the call fails, so the next start retries', async () => {
    api.setDeviceExternalId.mockRejectedValue(new Error('offline'));
    await expect(bindExternalId()).rejects.toThrow('offline');
    expect(store.has('lupira.maps.location.externalId')).toBe(false);
  });

  it('is dropped with the credentials', async () => {
    store.set('lupira.maps.location.externalId', 'android-1');
    await clearDeviceCredentials();
    expect(store.has('lupira.maps.location.externalId')).toBe(false);
  });
});
