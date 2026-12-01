import { useEffect, useState } from 'react';

export interface DeviceLists {
  inputs: MediaDeviceInfo[];
  outputs: MediaDeviceInfo[];
}

async function listDevices(): Promise<DeviceLists> {
  try {
    const all = await navigator.mediaDevices.enumerateDevices();
    const real = (d: MediaDeviceInfo) => d.deviceId !== 'default' && d.deviceId !== 'communications' && d.deviceId !== '';
    return {
      inputs: all.filter((d) => d.kind === 'audioinput' && real(d)),
      outputs: all.filter((d) => d.kind === 'audiooutput' && real(d)),
    };
  } catch {
    return { inputs: [], outputs: [] };
  }
}

/** Audio devices as the system reports them, refreshed on hot-plug. */
export function useAudioDevices(): DeviceLists {
  const [devices, setDevices] = useState<DeviceLists>({ inputs: [], outputs: [] });
  useEffect(() => {
    let alive = true;
    const refresh = () => void listDevices().then((d) => alive && setDevices(d));
    refresh();
    navigator.mediaDevices?.addEventListener?.('devicechange', refresh);
    return () => {
      alive = false;
      navigator.mediaDevices?.removeEventListener?.('devicechange', refresh);
    };
  }, []);
  return devices;
}

export function deviceLabel(d: MediaDeviceInfo, index: number): string {
  return d.label || `${d.kind === 'audioinput' ? 'Input' : 'Output'} device ${index + 1}`;
}
