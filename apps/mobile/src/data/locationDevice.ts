import * as Application from 'expo-application';
import * as SecureStore from 'expo-secure-store';
import { logDebug } from '@danbro96/lupira-expo-diagnostics/log';
import type { Db } from '@danbro96/lupira-expo-sqlite/types';
import { registerDevice, retireDevice } from '@lupira/maps-api/fetch/location';
import { ensureSeqAbove } from './locationQueue';

/** This phone's identity to LupiraLocationApi. The ingest key is a bearer-equivalent secret shown
 *  exactly once at registration, so it lives in SecureStore — never in SQLite. */

const KEYS = {
  deviceId: 'lupira.maps.location.deviceId',
  apiKey: 'lupira.maps.location.apiKey',
} as const;

export type LocationDevice = { deviceId: string; apiKey: string };

export async function loadDevice(): Promise<LocationDevice | null> {
  const [deviceId, apiKey] = await Promise.all([
    SecureStore.getItemAsync(KEYS.deviceId),
    SecureStore.getItemAsync(KEYS.apiKey),
  ]);
  return deviceId && apiKey ? { deviceId, apiKey } : null;
}

/** Keyed by the Android ID: a phone that lost its key gets its device back with a fresh one. The seq counter must
 *  clear the server's high water before the key is stored, or the first receipt would prune unsent fixes. */
export async function ensureDevice(db: Db, label: string): Promise<LocationDevice> {
  const existing = await loadDevice();
  if (existing) return existing;

  const registered = await registerDevice({ kind: 'Phone', label, externalId: Application.getAndroidId() });
  const lastSeq = registered.lastSeq;
  if (lastSeq != null) await db.exclusive((tx) => ensureSeqAbove(tx, lastSeq));
  const device: LocationDevice = { deviceId: registered.device.id, apiKey: registered.apiKey };
  await Promise.all([
    SecureStore.setItemAsync(KEYS.deviceId, device.deviceId),
    SecureStore.setItemAsync(KEYS.apiKey, device.apiKey),
  ]);
  return device;
}

/** Retires the device server-side (revoking its keys) and forgets it locally. One-way: a retired device is never
 *  matched again, so re-enabling tracking afterwards registers a NEW device id. */
export async function forgetDevice(): Promise<void> {
  const existing = await loadDevice();
  if (existing) await retireDevice(existing.deviceId).catch(() => undefined);
  await deleteCredentials();
}

/** Drops only the local copy — used when the server says the device is gone (401 on ingest), where
 *  calling retire again would just 404. */
export async function clearDeviceCredentials(): Promise<void> {
  await deleteCredentials();
}

// SecureStore rejects a refused delete; the revocation and erase flows must still finish.
async function deleteCredentials(): Promise<void> {
  const results = await Promise.allSettled([
    SecureStore.deleteItemAsync(KEYS.deviceId),
    SecureStore.deleteItemAsync(KEYS.apiKey),
  ]);
  for (const r of results) {
    if (r.status === 'rejected') logDebug('location', `credential delete refused: ${String(r.reason)}`);
  }
}
