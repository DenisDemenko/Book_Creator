import type { Book } from '../types';

export interface SceneChoice {
  number: number;
  chapterId: string;
  sectionId: string;
  title: string;
}

// Use the same reading order as ScenarioView, including scenes with empty summaries.
export function sceneChoices(chapters: Book['chapters']): SceneChoice[] {
  const choices: SceneChoice[] = [];
  for (const chapter of chapters) {
    for (const section of chapter.sections) {
      if (!section.scene) continue;
      choices.push({
        number: choices.length + 1,
        chapterId: chapter.id,
        sectionId: section.id,
        title: section.scene.title?.trim() || section.title?.trim() || chapter.title?.trim() || '',
      });
    }
  }
  return choices;
}

export function matchingScenes(choices: SceneChoice[], input: string): SceneChoice[] {
  const query = input.trim().toLowerCase();
  if (!query) return choices;
  const number = query.match(/^[№#]?\s*(\d+)$/);
  const exact = number && choices[Number(number[1]) - 1];
  const words = query.split(/\s+/);
  const matches = choices.filter(item => {
    if (item === exact) return false;
    const title = item.title.toLowerCase();
    return words.every(word => title.includes(word) || word === String(item.number));
  });
  return exact ? [exact, ...matches] : matches;
}
