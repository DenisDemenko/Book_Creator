const names = (
  "Acoustic Grand Piano|Bright Acoustic Piano|Electric Grand Piano|Honky-tonk Piano|Electric Piano 1|Electric Piano 2|Harpsichord|Clavinet|" +
  "Celesta|Glockenspiel|Music Box|Vibraphone|Marimba|Xylophone|Tubular Bells|Dulcimer|" +
  "Drawbar Organ|Percussive Organ|Rock Organ|Church Organ|Reed Organ|Accordion|Harmonica|Tango Accordion|" +
  "Nylon Guitar|Steel Guitar|Jazz Guitar|Clean Guitar|Muted Guitar|Overdriven Guitar|Distortion Guitar|Guitar Harmonics|" +
  "Acoustic Bass|Fingered Bass|Picked Bass|Fretless Bass|Slap Bass 1|Slap Bass 2|Synth Bass 1|Synth Bass 2|" +
  "Violin|Viola|Cello|Contrabass|Tremolo Strings|Pizzicato Strings|Orchestral Harp|Timpani|" +
  "String Ensemble 1|String Ensemble 2|Synth Strings 1|Synth Strings 2|Choir Aahs|Voice Oohs|Synth Voice|Orchestra Hit|" +
  "Trumpet|Trombone|Tuba|Muted Trumpet|French Horn|Brass Section|Synth Brass 1|Synth Brass 2|" +
  "Soprano Sax|Alto Sax|Tenor Sax|Baritone Sax|Oboe|English Horn|Bassoon|Clarinet|" +
  "Piccolo|Flute|Recorder|Pan Flute|Blown Bottle|Shakuhachi|Whistle|Ocarina|" +
  "Square Lead|Sawtooth Lead|Calliope Lead|Chiff Lead|Charang Lead|Voice Lead|Fifths Lead|Bass & Lead|" +
  "New Age Pad|Warm Pad|Polysynth Pad|Choir Pad|Bowed Pad|Metallic Pad|Halo Pad|Sweep Pad|" +
  "Rain|Soundtrack|Crystal|Atmosphere|Brightness|Goblins|Echoes|Sci-fi|" +
  "Sitar|Banjo|Shamisen|Koto|Kalimba|Bagpipe|Fiddle|Shanai|" +
  "Tinkle Bell|Agogo|Steel Drums|Woodblock|Taiko Drum|Melodic Tom|Synth Drum|Reverse Cymbal|" +
  "Guitar Fret Noise|Breath Noise|Seashore|Bird Tweet|Telephone Ring|Helicopter|Applause|Gunshot"
).split("|");
import { readMidiArrangement } from "./scoreMidi";
export type Part = {
  name: string;
  lines: string[];
  selected: boolean;
  text: string;
  count: number;
};
export type Sheet = { title: string; parts: Part[] };
function pitch(n: number) {
  const s = ["C", "^C", "D", "^D", "E", "F", "^F", "G", "^G", "A", "^A", "B"][
    n % 12
  ];
  const oct = Math.floor(n / 12) - 5;
  return oct > 0 ? s.toLowerCase() + "'".repeat(oct - 1) : s + ",".repeat(-oct);
}
export function splitScore(buffer: ArrayBuffer): Part[] {
  const { parts, meter } = readMidiArrangement(buffer);
  if (!parts.length || parts.length > 64)
    throw Error("Виберіть MIDI з 1–64 непорожніми партіями.");
  const size = (16 * meter[0]) / meter[1];
  let total = 0;
  return parts.map(({ voice: [channel, program], notes }, index) => {
    const ua: Record<number, string> = {
      0: "Рояль",
      19: "Церковний орган",
      24: "Класична гітара",
      25: "Акустична гітара",
      26: "Джазова гітара",
      32: "Акустичний бас",
      40: "Скрипка",
      41: "Альт",
      42: "Віолончель",
      46: "Арфа",
      48: "Струнний ансамбль",
      73: "Флейта",
      104: "Ситар",
    };
    const name =
      (channel === 9 ? "Ударні" : ua[program] || names[program]) +
      " · " +
      (index + 1);
    const low = notes.reduce((sum, n) => sum + n[0], 0) / notes.length < 58;
    const clef = channel === 9 ? "perc" : low ? "bass" : "treble";
    const drums: Record<number, string> = {
      36: "F",
      37: "B",
      38: "c",
      39: "d",
      41: "G",
      43: "A",
      45: "e",
      46: "a",
      47: "f",
      48: "g",
      49: "c'",
      51: "b",
      64: "D",
      70: "d'",
      42: "^a",
    };
    const spell = (n: number) =>
      channel === 9 ? drums[n] || pitch(n) : pitch(n);
    const events = new Map<number, [number, number][]>();
    let end = 0;
    for (const [n, start, stop] of notes) {
      const a = Math.round(start * 4),
        b = channel === 9 ? a + 1 : Math.max(a + 1, Math.round(stop * 4));
      if (!Number.isFinite(b) || b > size * 512)
        throw Error("Забагато тактів. Розділіть файл на частини.");
      for (const [at, delta] of [
        [a, 1],
        [b, -1],
      ]) {
        if (!events.has(at)) events.set(at, []);
        events.get(at)!.push([n, delta]);
      }
      end = Math.max(end, b);
    }
    const bars = Math.ceil(end / size);
    if ((total += bars) > 2400)
      throw Error("Понад 2400 тактів. Розділіть MIDI.");
    const active = new Map<number, number>(),
      lines: string[] = [];
    let line = "";
    for (let t = 0; t < bars * size;) {
      for (const [n, v] of events.get(t) || []) {
        const count = (active.get(n) || 0) + v;
        if (count) active.set(n, count);
        else active.delete(n);
      }
      let next = t + 1;
      while (next % size && !events.has(next)) next++;
      if (![1, 2, 3, 4, 6, 8, 12, 16].includes(next - t))
        next = t + 4 - (t % 4);
      const keys = [...active.keys()].sort((a, b) => a - b);
      const chord = keys.map(
        (n) =>
          spell(n) +
          (next < end &&
          !(events.get(next) || []).some(([p, v]) => p === n && v < 0)
            ? "-"
            : ""),
      );
      const len = next - t === 1 ? "" : String(next - t);
      if (!keys.length) line += "z" + len;
      else if (keys.length === 1)
        line += spell(keys[0]) + len + (chord[0].endsWith("-") ? "-" : "");
      else line += "[" + chord.join("") + "]" + len;
      if (next % 4 === 0) line += " ";
      if (next % size === 0) line += "| ";
      if (next % (size * 4) === 0 || next === bars * size) {
        lines.push(
          "X:1\nM:" +
            meter.join("/") +
            "\nL:1/16\nK:C clef=" +
            clef +
            "\n" +
            line.trim(),
        );
        line = "";
      }
      t = next;
    }
    return { name, lines, count: notes.length, selected: true, text: "" };
  });
}
