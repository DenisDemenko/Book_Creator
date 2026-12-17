import type { Book } from '../types';
import type { SceneSetting, StoryLocation } from '../../shared/storyWorld';
import { sceneChoices, type SceneChoice } from './sceneChoices';

export type AtlasScene = SceneChoice & { setting: SceneSetting; places: StoryLocation[] };
export type AtlasBook = Pick<Book, 'chapters' | 'storyWorld' | 'storyLocations' | 'accessRestricted'>;

// Multi-place notes from imported notebooks refer to the printed number in the
// location title. Never use the array offset, which changes when places move.
export function indexAtlas(book: AtlasBook) {
  const places = book.accessRestricted ? [] : book.storyLocations ?? [];
  const world = book.accessRestricted ? undefined : book.storyWorld;
  const byId = new Map(places.map(p => [p.id, p]));
  const byNumber = new Map<number, StoryLocation | null>();
  for (const p of places) {
    const prefix = p.name.match(/^\s*(\d+)\s*·/);
    if (!prefix) continue;
    const n = Number(prefix[1]);
    byNumber.set(n, byNumber.has(n) ? null : p);
  }
  const settings = new Map<string, SceneSetting>();
  for (const c of book.chapters) for (const s of c.sections) {
    if (s.setting && s.scene) settings.set(s.id, s.setting);
  }
  const scenes: AtlasScene[] = [];
  const links = new Map<string, AtlasScene[]>();
  for (const item of sceneChoices(book.chapters)) {
    const setting = settings.get(item.sectionId);
    if (!setting) continue;
    const ids = new Set<string>();
    if (setting.locationId) ids.add(setting.locationId);
    const note = setting.notes?.match(/^(?:Локации|Локації|Locations)\s*·\s*(\d+(?:,\s*\d+)*)\s*$/im);
    for (const token of note?.[1].split(',') ?? []) {
      const place = byNumber.get(Number(token));
      if (place) ids.add(place.id);
    }
    const locations = Array.from(ids, id => byId.get(id)).filter((p): p is StoryLocation => !!p);
    const scene = { ...item, setting, places: locations };
    scenes.push(scene);
    for (const p of locations) {
      const list = links.get(p.id) ?? [];
      list.push(scene);
      links.set(p.id, list);
    }
  }
  return { world, places, scenes, links };
}

const fold = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/[’‘']/g, '');
export function searchAtlas(index: ReturnType<typeof indexAtlas>, query: string) {
  const { places, scenes, links } = index;
  const value = fold(query.trim());
  if (!value) return { places, scenes };
  const words = value.split(/\s+/);
  const matches = (card: StoryLocation | SceneSetting, title = '') => {
    const text = fold([title, ...Object.values(card).filter(x => typeof x === 'string')].join(' '));
    return words.every(w => text.includes(w));
  };
  const ordinal = value.match(/^[№#]?\s*(\d+)$/);
  const found = scenes.filter(s => ordinal ? s.number === Number(ordinal[1]) : matches(s.setting, s.title));
  const direct = places.filter(p => !ordinal && matches(p));
  const visible = new Set(direct);
  found.forEach(s => s.places.forEach(p => visible.add(p)));
  const included = new Set(found);
  direct.forEach(p => links.get(p.id)?.forEach(s => included.add(s)));
  // Prefer locations matching by name over incidental mentions in group scenes.
  const ordered = direct.length ? direct : Array.from(visible);
  return { places: ordered, scenes: scenes.filter(s => included.has(s)) };
}
