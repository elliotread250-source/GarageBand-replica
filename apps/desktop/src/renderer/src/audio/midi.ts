import { create } from 'zustand';
import { audio } from './engine-client';
import { liveNoteOff, liveNoteOn } from './live-notes';

export interface MidiInputInfo {
  id: string;
  name: string;
  manufacturer: string;
}

interface MidiState {
  supported: boolean;
  /** Human-readable reason when MIDI access failed. */
  error: string | null;
  inputs: MidiInputInfo[];
  /** Per-input timestamp of the last message, for activity LEDs. */
  lastActivity: Readonly<Record<string, number>>;
}

export const useMidi = create<MidiState>(() => ({ supported: true, error: null, inputs: [], lastActivity: {} }));

/** Decodes one MIDI message and plays it. All inputs are merged, on every channel. Exported for tests. */
export function handleMidiMessage(data: Uint8Array | readonly number[]): void {
  const status = data[0] ?? 0;
  const d1 = data[1] ?? 0;
  const d2 = data[2] ?? 0;
  switch (status & 0xf0) {
    case 0x90:
      if (d2 > 0) liveNoteOn(d1, d2 / 127);
      else liveNoteOff(d1);
      break;
    case 0x80:
      liveNoteOff(d1);
      break;
    case 0xb0: // control change: sustain, modulation, expression, volume and the rest pass straight through
      audio.controlChange(d1, d2);
      break;
    case 0xe0: // pitch bend, 14-bit
      audio.pitchBend(((d2 << 7) | d1) / 8192 - 1);
      break;
    case 0xd0: // channel pressure
      audio.aftertouch(d1 / 127);
      break;
    case 0xa0: // polyphonic pressure, folded into channel pressure
      audio.aftertouch(d2 / 127);
      break;
    default: // program change and system messages are ignored
  }
}

let access: MIDIAccess | null = null;

function refresh(): void {
  if (!access) return;
  const inputs: MidiInputInfo[] = [];
  access.inputs.forEach((input) => {
    if (input.state === 'disconnected') return;
    inputs.push({ id: input.id, name: input.name ?? 'MIDI input', manufacturer: input.manufacturer ?? '' });
    input.onmidimessage = (event) => {
      if (!event.data) return;
      handleMidiMessage(event.data);
      const now = performance.now();
      const last = useMidi.getState().lastActivity[input.id] ?? 0;
      if (now - last > 100) useMidi.setState((s) => ({ lastActivity: { ...s.lastActivity, [input.id]: now } }));
    };
  });
  useMidi.setState({ inputs });
}

/** Connects to every MIDI input and keeps the list current as devices are plugged and unplugged. */
export async function startMidi(): Promise<void> {
  if (!navigator.requestMIDIAccess) {
    useMidi.setState({ supported: false, error: 'This system does not expose Web MIDI.' });
    return;
  }
  try {
    access = await navigator.requestMIDIAccess({ sysex: false });
    access.onstatechange = refresh;
    refresh();
    useMidi.setState({ error: null });
  } catch (err) {
    useMidi.setState({ error: err instanceof Error ? err.message : String(err), inputs: [] });
  }
}

/** "Reset MIDI Drivers": drop every port handler and ask the system for the device list again. */
export async function resetMidi(): Promise<void> {
  access?.inputs.forEach((input) => {
    input.onmidimessage = null;
  });
  access = null;
  audio.allNotesOff();
  await startMidi();
}
