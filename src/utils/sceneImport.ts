import type { Book, Chapter, Character, Scene, Section } from '../types';

type Name = Pick<Character, 'name' | 'surname'>;
export type SceneText = { title: string; summary: string; cast: Name[] };
const fullName = (p: Name) => [p.name, p.surname].filter(Boolean).join(' ');
const nameKey = (p: Name) => fullName(p).normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
function requireValue(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid scene data');
}

// The backup reader checks the book envelope. Only take scene text and names
// from the nested records. Never copy source ids, markup or private metadata.
export function readSceneTexts(source: Book): SceneText[] {
  const names = new Map<string, Name>();
  for (const p of source.characters) {
    requireValue(typeof p?.id === 'string' && p.id && !names.has(p.id));
    names.set(p.id, { name: p.name, surname: p.surname });
  }
  const result: SceneText[] = [];
  const seenNames = new Map<string, string>();
  for (const chapter of source.chapters) {
    requireValue(Array.isArray(chapter?.sections));
    for (const section of chapter.sections) {
      const scene = section?.scene;
      if (!scene) continue;
      requireValue(typeof scene.summary === 'string');
      if (!scene.summary.trim()) continue;
      requireValue(typeof scene.title === 'string' && Array.isArray(scene.characters));
      const title = scene.title.trim() ? scene.title : section.title;
      requireValue(typeof title === 'string' && title.trim());
      const cast = scene.characters.map(({ characterId }) => {
        const person = names.get(characterId);
        requireValue(person && typeof person.name === 'string' && person.name.trim());
        requireValue(person.surname == null || typeof person.surname === 'string');
        const key = nameKey(person);
        requireValue(!seenNames.has(key) || seenNames.get(key) === characterId);
        seenNames.set(key, characterId);
        return person;
      });
      requireValue(new Set(cast.map(nameKey)).size === cast.length);
      result.push({ title, summary: scene.summary, cast });
    }
  }
  requireValue(result.length);
  return result;
}

export function readSceneTextFile(bytes: ArrayBuffer): string {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  requireValue(text.trim() && !text.includes('\0'));
  return text;
}

function blankScene(sectionId: string, title: string, summary: string, timelineOrder: number): Scene {
  return {
    id: 'scene-' + crypto.randomUUID(), sectionId, title, summary, timelineOrder,
    act: 1, intensityScore: 5, conflict: '', resolution: '', location: '', timeOfDay: '', characters: [],
  };
}

function lastTimeline(book: Book): number {
  return book.chapters.reduce((n, c) => c.sections.reduce((m, s) =>
    Math.max(m, s.scene?.timelineOrder || 0), n), 0);
}

// Used for manual editing and the explicit TXT/MD action on the active section.
export function setSceneText(book: Book, chapterId: string, sectionId: string, summary: string): Book {
  const now = new Date().toISOString();
  let found = false;
  const chapters = book.chapters.map(chapter => chapter.id !== chapterId ? chapter : {
    ...chapter,
    sections: chapter.sections.map(section => {
      if (section.id !== sectionId) return section;
      found = true;
      const scene = section.scene ? { ...section.scene, summary }
        : blankScene(section.id, section.title, summary, lastTimeline(book) + 1);
      return { ...section, scene, lastModified: now };
    }),
  });
  requireValue(found);
  return { ...book, chapters, updatedAt: now };
}

// Always append. An identical title + verbatim description is a repeat;
// the same title with changed text is a new scene, never an overwrite.
export function appendSceneTexts(book: Book, scenes: SceneText[]) {
  const now = new Date().toISOString();
  const chapters: Chapter[] = [];
  const characters: Character[] = [];
  let timeline = lastTimeline(book);
  let order = book.chapters.reduce((n, c) => Math.max(n, c.order), 0);
  const titles = new Map<string, Set<string>>();
  function remember(title: string, text: string) {
    const texts = titles.get(title) ?? new Set<string>();
    if (texts.has(text)) return false;
    texts.add(text);
    titles.set(title, texts);
    return true;
  }
  for (const c of book.chapters) for (const s of c.sections) {
    if (s.scene) remember(s.scene.title, s.scene.summary);
  }
  const people = new Map<string, Character | null>();
  for (const p of book.characters) {
    const key = nameKey(p);
    people.set(key, people.has(key) ? null : p);
  }
  function resolve(p: Name): string {
    const key = nameKey(p);
    const existing = people.get(key);
    if (existing === null) throw new Error('Ambiguous character');
    if (existing) return existing.id;
    const person: Character = {
      id: 'char-' + crypto.randomUUID(), bookId: book.id, name: p.name, surname: p.surname,
      role: 'ally', biography: '', appearance: {}, tags: [], relationships: [],
      personality: { strengths: [], weaknesses: [], fears: [], desires: [], goals: [],
        motivation: '', internalConflict: '' },
    };
    people.set(key, person);
    characters.push(person);
    return person.id;
  }
  for (const entry of scenes) {
    if (!remember(entry.title, entry.summary)) continue;
    const chapterId = 'chap-' + crypto.randomUUID();
    const id = 'sec-' + crypto.randomUUID();
    const cast = entry.cast.map(resolve);
    const scene = blankScene(id, entry.title, entry.summary, ++timeline);
    scene.characters = cast.map(characterId => ({ characterId, goal: '', emotionalState: '', action: '', conflict: '' }));
    const section: Section = { id, chapterId, title: entry.title, order: 1, scene, content: '',
      wordCount: 0, characterCount: 0, lastModified: now };
    chapters.push({ id: chapterId, bookId: book.id, title: entry.title, order: ++order, sections: [section], cast });
  }
  const updated: Book = chapters.length ? { ...book, chapters: [...book.chapters, ...chapters],
    characters: [...book.characters, ...characters], updatedAt: now } : book;
  return { book: updated, chapters, characters };
}
