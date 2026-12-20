// Ported from Fusion Lab Music yamaha-midi-tempo.ts (SMF timing and voice grouping).
type ScoreNote = [number, number, number, number];

export type ScoreTempo = { seconds: number; beat: number; bpm: number };
export type ScoreClock = { at: number; position: number; rate: number };

const defaultTempo: readonly ScoreTempo[] = [{ seconds: 0, beat: 0, bpm: 120 }];

export function scoreSeconds(clock: ScoreClock, now: number) {
  return clock.position + ((now - clock.at) * clock.rate) / 1000;
}

export function scoreTime(clock: ScoreClock, seconds: number) {
  return clock.at + ((seconds - clock.position) * 1000) / clock.rate;
}

function currentTempo(
  tempos: readonly ScoreTempo[],
  position: number,
  key: "seconds" | "beat",
) {
  let first = 0;
  let last = tempos.length;
  while (first + 1 < last) {
    const middle = (first + last) >>> 1;
    if (tempos[middle][key] <= position) first = middle;
    else last = middle;
  }
  return tempos[first];
}

export function tempoAt(tempos: readonly ScoreTempo[], seconds: number) {
  const tempo = currentTempo(tempos, seconds, "seconds");
  return {
    bpm: tempo.bpm,
    beat: tempo.beat + ((seconds - tempo.seconds) * tempo.bpm) / 60,
  };
}

export function secondsAtBeat(tempos: readonly ScoreTempo[], beat: number) {
  const tempo = currentTempo(tempos, beat, "beat");
  return tempo.seconds + ((beat - tempo.beat) * 60) / tempo.bpm;
}

export type MidiVoice = [channel: number, program: number, bank: number];
type Program = { at: number; value: number; bank: number };
type TickNote = {
  pitch: number;
  start: number;
  end: number;
  velocity: number;
  track: number;
  channel: number;
  program?: Program;
};
type TrackMix = { volume: number; pan: number; solo: boolean; muted: boolean };
type Attack = { tick: number; velocity: number; program?: Program };
const maxMidiNotes = 20_000;

function readMidiTiming(bytes: Uint8Array, notes?: TickNote[]) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerSize = view.getUint32(4);
  const format = view.getUint16(8);
  const trackCount = view.getUint16(10);
  const division = view.getUint16(12);
  let meter = [4, 4];
  let position = 8 + headerSize;
  if (
    view.getUint32(0) !== 0x4d546864 ||
    headerSize < 6 ||
    format > 1 ||
    !trackCount ||
    (format === 0 && trackCount !== 1) ||
    !division ||
    position > bytes.length
  )
    throw new Error("Invalid MIDI header");

  const frames = 256 - (division >> 8);
  const ticksPerSecond =
    division >= 0x8000
      ? (frames === 29 ? 30_000 / 1001 : frames) * (division & 0xff)
      : 0;
  if (
    division >= 0x8000 &&
    (!ticksPerSecond || ![24, 25, 29, 30].includes(frames))
  )
    throw new Error("Invalid SMPTE division");

  const mixes = new Map<number, TrackMix>();
  const changes = new Map([[0, 500_000]]);
  const programsByChannel: Program[][] = Array.from({ length: 16 }, () => []);
  let attacks = 0;
  for (let track = 0; track < trackCount; track++) {
    if (view.getUint32(position) !== 0x4d54726b)
      throw new Error("Invalid MIDI track");
    const end = position + 8 + view.getUint32(position + 4);
    if (end > bytes.length) throw new Error("Truncated MIDI track");
    position += 8;
    let tick = 0;
    let runningStatus = 0;
    const held = notes ? new Map<number, Attack[]>() : undefined;
    const programs: Array<Program | undefined> = [];
    const banks = new Uint16Array(16);
    const readVariable = () => {
      let value = 0;
      for (let i = 0; i < 4 && position < end; i++) {
        const byte = bytes[position++];
        value = value * 128 + (byte & 0x7f);
        if (byte < 0x80) return value;
      }
      throw new Error("Invalid MIDI event length");
    };

    const finish = (key: number, attack: Attack) => {
      if (tick > attack.tick)
        notes?.push({
          pitch: key % 128,
          start: attack.tick,
          end: tick,
          velocity: attack.velocity,
          track,
          channel: key >> 7,
          program: attack.program,
        });
    };

    while (position < end) {
      tick += readVariable();
      const byte = bytes[position];
      if (byte >= 0x80) position++;
      const status = byte >= 0x80 ? byte : runningStatus;
      if (status >= 0x80 && status < 0xf0) {
        runningStatus = status;
        const command = status >> 4;
        const size = command === 0xc || command === 0xd ? 1 : 2;
        const pitch = bytes[position];
        const velocity = bytes[position + 1];
        if (
          position + size > end ||
          pitch >= 128 ||
          (size === 2 && velocity >= 128)
        )
          throw new Error("Invalid MIDI channel event");
        position += size;
        if (!held) continue;
        const channel = status & 15;
        if (command === 0xb && (pitch === 0 || pitch === 32)) {
          banks[channel] =
            pitch === 0
              ? velocity * 128 + (banks[channel] & 127)
              : (banks[channel] & 0x3f80) + velocity;
        } else if (command === 0xc) {
          const program = { at: tick, value: pitch, bank: banks[channel] };
          programs[channel] = program;
          programsByChannel[channel].push(program);
        }
        if (command !== 8 && command !== 9) continue;
        const key = channel * 128 + pitch;
        const active = held.get(key);
        if (command === 9 && velocity > 0) {
          if (++attacks > maxMidiNotes) throw new Error("Too many MIDI notes");
          const attack = {
            tick,
            velocity,
            program:
              programs[channel] ??
              (banks[channel]
                ? { at: tick, value: 0, bank: banks[channel] }
                : undefined),
          };
          if (active) active.push(attack);
          else held.set(key, [attack]);
        } else {
          const attack = active?.shift();
          if (attack) finish(key, attack);
          if (!active?.length) held.delete(key);
        }
      } else if (status === 0xff || status === 0xf0 || status === 0xf7) {
        const kind = status === 0xff ? bytes[position++] : undefined;
        const length = readVariable();
        if (position + length > end) throw new Error("Truncated MIDI event");
        if (
          kind === 0x7f &&
          tick === 0 &&
          length === 9 &&
          bytes[position] === 0x7d &&
          view.getUint32(position + 1) === 0x464c4d01 &&
          bytes[position + 5] <= 100 &&
          bytes[position + 6] <= 200
        ) {
          mixes.set(track, {
            volume: bytes[position + 5],
            pan: bytes[position + 6] - 100,
            muted: bytes[position + 7] === 1,
            solo: bytes[position + 8] === 1,
          });
        }
        if (kind === 0x58 && length >= 2) {
          const a = bytes[position],
            b = 2 ** bytes[position + 1];
          if (
            !a ||
            a > 32 ||
            b > 16 ||
            (tick > 0 && (a !== meter[0] || b !== meter[1]))
          )
            throw Error("Змінний або складний розмір поки не підтримується.");
          meter = [a, b];
        }
        if (kind === 0x51 && length === 3) {
          const micros =
            bytes[position] * 65_536 +
            bytes[position + 1] * 256 +
            bytes[position + 2];
          // Keep the metronome scheduling within the supported musical tempo range.
          if (micros >= 100_000 && micros <= 6_000_000)
            changes.set(tick, micros);
        }
        position += length;
      } else throw new Error("Invalid MIDI event");
    }

    for (const [key, active] of held ?? []) {
      for (const attack of active) finish(key, attack);
    }
  }

  const tempos: ScoreTempo[] = [];
  let previous = defaultTempo[0];
  for (const [tick, micros] of [...changes].sort(([a], [b]) => a - b)) {
    const seconds = ticksPerSecond
      ? tick / ticksPerSecond
      : previous.seconds +
        ((tick / division - previous.beat) * 60) / previous.bpm;
    const beat = ticksPerSecond
      ? previous.beat + ((seconds - previous.seconds) * previous.bpm) / 60
      : tick / division;
    previous = { seconds, beat, bpm: 60_000_000 / micros };
    tempos.push(previous);
  }
  return { tempos, division, ticksPerSecond, mixes, programsByChannel, meter };
}

export function readMidiTempos(base64?: string): readonly ScoreTempo[] {
  if (!base64) return defaultTempo;
  try {
    return readMidiTiming(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)))
      .tempos;
  } catch {
    return defaultTempo;
  }
}

export function readMidiScore(buffer: ArrayBuffer) {
  const { notes, tempos } = readMidiArrangement(buffer);
  return { notes, tempos };
}

export function readMidiArrangement(buffer: ArrayBuffer) {
  const tickNotes: TickNote[] = [];
  if (buffer.byteLength < 14 || new DataView(buffer).getUint16(8) > 1)
    throw Error("Потрібен MIDI формату 0 або 1.");
  const { tempos, division, ticksPerSecond, mixes, programsByChannel, meter } =
    readMidiTiming(new Uint8Array(buffer), tickNotes);
  const beat = (tick: number) =>
    ticksPerSecond
      ? tempoAt(tempos, tick / ticksPerSecond).beat
      : tick / division;
  const seconds = (tick: number) =>
    ticksPerSecond ? tick / ticksPerSecond : secondsAtBeat(tempos, beat(tick));
  for (const programs of programsByChannel)
    programs.sort((a, b) => a.at - b.at);

  const parts = new Map<
    string,
    {
      mix?: TrackMix;
      voice: MidiVoice;
      notes: Array<[number, number, number, number]>;
    }
  >();
  const partIndices: number[] = [];
  const indices = new Map<string, number>();
  const notes = tickNotes.map(
    ({ pitch, start, end, velocity, track, channel, program }): ScoreNote => {
      if (!program) {
        const programs = programsByChannel[channel];
        let left = 0;
        let right = programs.length;
        while (left < right) {
          const middle = (left + right) >>> 1;
          if (programs[middle].at <= start) left = middle + 1;
          else right = middle;
        }
        program = programs[left - 1];
      }
      const voice: MidiVoice = [
        channel,
        program?.value ?? 0,
        program?.bank ?? 0,
      ];
      const id = track + ":" + voice.join(":");
      let part = parts.get(id);
      if (!part) {
        part = { voice, mix: mixes.get(track), notes: [] };
        indices.set(id, parts.size);
        parts.set(id, part);
      }
      partIndices.push(indices.get(id)!);
      part.notes.push([pitch, beat(start), beat(end), velocity]);
      const onset = seconds(start);
      return [pitch, onset, seconds(end) - onset, velocity];
    },
  );
  return { notes, tempos, meter, partIndices, parts: [...parts.values()] };
}
