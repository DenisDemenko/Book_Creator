import { randomUUID as id } from 'node:crypto';
import { z } from 'zod';
import { aiDraftText } from '../../shared/aiTextOrigin';
import { buildStarterBook } from '../../src/utils/starterBook';
import { tableMarkerString } from '../../src/utils/tableMarkers';
import { urlForAsset, getAsset } from '../media/mediaLibraryStore';
import { MAX_LESSON_MINUTES, videoProvider } from '../../src/utils/coursePublishRules';
import {
  buildInstructionBookIllustrations,
  buildInstructionBookSections,
} from '../../src/utils/instructionBookDraft';
import { findInstructionType } from '../../src/data/instructionTypes';
import type { Book, Instruction, UserRole } from '../../src/types';
import type { Course } from '../courseStore';

// Input is plain text. Only the adapter may generate Studio control markers.
const text = z
  .string()
  .trim()
  .min(1)
  .max(24000)
  .refine(
    (s) =>
      !/[\x00-\x08\x0b\x0c\x0e-\x1f]|<\/?[a-z!]|\[\/?(?:AI-|IMG:|QR:|TABLE|CELL|ROW|DIVIDER|\^)|\[\//i.test(
        s,
      ),
    'Use plain text without HTML or Studio markers',
  );
const title = text.max(240).regex(/^[^\r\n]+$/);
const opt = text.optional();
const blank = text.default('');
const strings = z.array(text).max(100).default([]);
const url = z
  .url({ protocol: /^https$/ })
  .max(1500)
  .refine((s) => {
    const u = new URL(s);
    return !u.username && !u.password && !/[\s"<>\[\]]/.test(s);
  });
const assetId = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,80}$/)
  .describe('Existing Studio library asset ID supplied by the owner. Never guess.');
const caption = title.regex(/^[^"\[\]]+$/);
const image = z.strictObject({ assetId, caption });
const video = url.refine(
  (s) =>
    /^(?:(?:www\.|m\.)?youtube\.com|(?:www\.)?youtube-nocookie\.com|youtu\.be|(?:www\.|player\.)?vimeo\.com)$/.test(
      new URL(s).hostname,
    ) && !!videoProvider(s),
);
const common = {
  title,
  requestId: z
    .string()
    .regex(/^[a-zA-Z0-9_-]{8,80}$/)
    .describe('Unique per draft. Reuse for retries.'),
  save: z
    .boolean()
    .default(false)
    .describe('False previews the outline. Use true only when the user asks to save a new draft.'),
};
const block = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('paragraph'), text }),
  z.strictObject({ type: z.literal('heading'), text: title, level: z.int().min(1).max(3).default(2) }),
  z.strictObject({ type: z.literal('quote'), text }),
  z.strictObject({ type: z.literal('divider') }),
  z.strictObject({
    type: z.literal('image'),
    assetId,
    caption,
    wrap: z.enum(['left', 'right', 'none', 'contour']).default('none'),
  }),
  z.strictObject({ type: z.literal('videoQr'), assetId, title: caption }),
  z.strictObject({
    type: z.literal('list'),
    ordered: z.boolean().default(false),
    items: z.array(title).min(1).max(100),
  }),
  z.strictObject({
    type: z.literal('table'),
    rows: z
      .array(z.array(title).min(1).max(16))
      .min(1)
      .max(100)
      .refine((rows) => rows.every((row) => row.length === rows[0].length), 'Use equally wide rows'),
  }),
  z.strictObject({ type: z.literal('footnote'), term: title, text }),
  z.strictObject({ type: z.literal('qr'), title: title.refine((s) => !s.includes('"')), url }),
]);
const setting = z.strictObject({
  name: title,
  description: text,
  time: opt,
  season: opt,
  weather: opt,
  light: opt,
  sounds: opt,
  smells: opt,
  colors: opt,
  objects: opt,
  positions: opt,
  beforeAfter: opt,
  atmosphere: opt,
});
const scene = z.strictObject({
  summary: text,
  location: title.optional(),
  cast: z.array(title).max(80).default([]),
  timeOfDay: blank,
  conflict: blank,
  resolution: blank,
  act: z.int().min(1).max(3).default(1),
  intensityScore: z.int().min(1).max(10).default(5),
});
const place = { name: title, description: text };
const bookSchema = z.strictObject({
  ...common,
  subtitle: opt,
  genre: blank,
  synopsis: blank,
  theme: blank,
  logline: blank,
  targetAudience: opt,
  language: z
    .string()
    .regex(/^[a-z]{2,3}(-[a-zA-Z]{2,4})?$/)
    .default('uk'),
  world: z
    .strictObject({
      ...place,
      era: opt,
      geography: opt,
      culture: opt,
      history: opt,
      technology: opt,
      rules: opt,
      limits: opt,
      atmosphere: opt,
    })
    .optional(),
  locations: z
    .array(z.strictObject({ ...place, architecture: opt, objects: opt, spatialLayout: opt }))
    .max(100)
    .default([]),
  characters: z
    .array(
      z.strictObject({
        name: title,
        biography: text,
        profession: opt,
        role: z
          .enum(['protagonist', 'antagonist', 'deuteragonist', 'mentor', 'ally', 'rival', 'minor'])
          .default('minor'),
      }),
    )
    .max(100)
    .default([]),
  chapters: z
    .array(
      z.strictObject({
        title,
        titleEn: title.optional(),
        description: opt,
        sections: z
          .array(
            z.strictObject({
              title,
              titleEn: title.optional(),
              contentEn: opt,
              scene: scene.optional(),
              setting: setting.optional(),
              blocks: z.array(block).min(1).max(300),
            }),
          )
          .min(1)
          .max(100),
      }),
    )
    .min(1)
    .max(100),
});
const warranty = z.strictObject({ period: blank, responsible: blank, notes: blank });
const instructionSchema = z.strictObject({
  ...common,
  docType: z.enum(['assembly', 'usage', 'manufacturing', 'safety', 'sequence']),
  modelCode: blank,
  estimatedTime: blank,
  skillLevel: blank,
  executorsCount: blank,
  description: text,
  materials: z
    .array(z.strictObject({ name: title, code: blank, qty: title }))
    .max(300)
    .default([]),
  tools: strings,
  warnings: strings,
  steps: z
    .array(
      z.strictObject({
        title,
        description: text,
        images: z.array(image).max(10).default([]),
        components: blank,
        toolsResources: blank,
        warning: blank,
        successCriterion: blank,
      }),
    )
    .min(1)
    .max(200),
  finalChecks: strings,
  troubleshooting: z
    .array(z.strictObject({ issue: text, cause: text, action: text }))
    .max(100)
    .default([]),
  warranty: warranty.optional(),
  knowledgeBase: z
    .array(z.strictObject({ title, link: url.optional(), excerpt: blank }))
    .max(100)
    .default([]),
});
const minutes = z.int().min(1).max(60000).optional();
const assignment = z.strictObject({
  title,
  brief: text,
  steps: strings,
  deliverable: text,
  acceptanceCriteria: z.array(text).min(1).max(100),
  estimateMin: minutes,
});
const courseSchema = z.strictObject({
  ...common,
  subtitle: opt,
  summary: opt,
  description: opt,
  audience: strings,
  outcomes: strings,
  highlights: strings,
  skills: z
    .array(
      z.strictObject({
        name: title,
        level: z.enum(['base', 'confident', 'pro']),
        whyItMatters: text,
        howToDevelop: strings,
        practiceIdeas: strings,
      }),
    )
    .max(100)
    .default([]),
  modules: z
    .array(
      z.strictObject({
        title,
        summary: opt,
        introVideoUrl: video.optional(),
        skillNames: z.array(title).max(100).default([]),
        lessons: z
          .array(
            z.strictObject({
              title,
              goal: text,
              description: text,
              topics: strings,
              durationMin: z.int().min(1).max(MAX_LESSON_MINUTES).optional(),
              videoUrl: video.optional(),
              photoIds: z.array(assetId).max(20).default([]),
              assignment: assignment.optional(),
            }),
          )
          .min(1)
          .max(100),
        finalAssignment: assignment.optional(),
      }),
    )
    .min(1)
    .max(100),
});
export const definitions = {
  create_book: {
    schema: bookSchema,
    description: 'Нова книга. Глави, розділи, текстові блоки, таблиці, виноски, QR, герої та сцени.',
  },
  create_instruction: {
    schema: instructionSchema,
    description: 'Нова інструкція як книга Studio. Матеріали, кроки, безпека, перевірки, гарантія, джерела.',
  },
  create_course: {
    schema: courseSchema,
    description: 'Новий навчальний курс. Модулі, уроки, практичні роботи, навички та критерії приймання.',
  },
};
export type Tool = keyof typeof definitions;
export type Identity = { name: string; role: UserRole };
export class InputError extends Error {}
function indexNames<T extends { name: string; id: string }>(items: T[]) {
  const map = new Map(items.map((item) => [item.name, item.id]));
  if (map.size !== items.length) throw new InputError('Назви в одному довіднику мають бути унікальні.');
  return (name: string) => {
    const key = map.get(name);
    if (!key) throw new InputError('Перевірте імена героїв і назви навичок у відповідному списку.');
    return key;
  };
}
function base(title: string, user: Identity) {
  return buildStarterBook({ title, bookId: 'BK-MCP-' + id(), author: user.name || 'Автор', role: user.role });
}
function blocksToText(b: Book, chapterId: string, sectionId: string, blocks: z.infer<typeof block>[]) {
  return blocks
    .map((v) => {
      switch (v.type) {
        case 'paragraph':
          return v.text;
        case 'heading':
          return '#'.repeat(v.level) + ' ' + v.text;
        case 'quote':
          return v.text
            .split(/\n{2,}/)
            .map((s) => '> ' + s.replaceAll('\n', '\n> '))
            .join('\n\n');
        case 'divider':
          return '[DIVIDER]';
        case 'table':
          return tableMarkerString({
            rows: v.rows.map((row) => ({ cells: row.map((text) => ({ text, align: null })) })),
          });
        case 'list':
          return v.items.map((s, i) => (v.ordered ? String(i + 1) + '. ' : '• ') + s).join('\n\n');
        case 'footnote': {
          const number = b.footnotes!.length + 1;
          b.footnotes!.push({
            id: id(),
            chapterId,
            sectionId,
            number,
            marker: String(number),
            term: v.term,
            text: v.text,
          });
          return v.term + '[^' + number + ']';
        }
        case 'image': {
          const key = id();
          b.illustrations!.push({
            id: key,
            chapterId,
            sectionId,
            url: urlForAsset(v.assetId),
            caption: v.caption,
            aspectRatio: 'auto',
            style: '',
            source: 'upload',
          });
          return '[IMG: ' + key + ' "' + v.caption + '" wrap=' + v.wrap + ']';
        }
        case 'videoQr':
        case 'qr': {
          const code = 'QR-' + String(b.qrTags!.length + 1).padStart(2, '0');
          b.qrTags!.push({
            id: id(),
            chapterId,
            sectionId,
            code,
            title: v.title,
            actionType: 'url',
            payload: v.type === 'qr' ? v.url : urlForAsset(v.assetId),
            createdAt: b.createdAt,
          });
          return '[QR: ' + code + ' "' + v.title + '"]';
        }
      }
    })
    .join('\n\n');
}
function makeBook(a: z.infer<typeof bookSchema>, user: Identity) {
  const b = base(a.title, user);
  Object.assign(b, {
    subtitle: a.subtitle,
    genre: a.genre,
    synopsis: a.synopsis,
    theme: a.theme,
    language: a.language,
    targetAudience: a.targetAudience,
    logline: a.logline,
  });
  b.coverConfig.subtitle = a.subtitle || '';
  if (a.world) b.storyWorld = { ...a.world, id: id(), approved: false };
  b.storyLocations = a.locations.map((l) => ({ ...l, id: id(), worldId: b.storyWorld?.id, approved: false }));
  b.characters = a.characters.map((c) => ({
    ...c,
    id: id(),
    bookId: b.id,
    appearance: {},
    personality: {
      strengths: [],
      weaknesses: [],
      fears: [],
      desires: [],
      goals: [],
      motivation: '',
      internalConflict: '',
    },
    relationships: [],
    tags: [],
  }));
  const characterId = indexNames(b.characters);
  let order = 0;
  b.chapters = a.chapters.map(({ sections, ...chapter }, i) => {
    const chapterId = id(),
      cast = new Set<string>();
    const items = sections.map(({ blocks, scene, setting, contentEn, ...section }, j) => {
      const sectionId = id();
      const raw = blocksToText(b, chapterId, sectionId, blocks);
      const content = aiDraftText(raw);
      const characters = (scene?.cast || []).map((name) => {
        const key = characterId(name);
        cast.add(key);
        return { characterId: key, goal: '', emotionalState: '', action: '', conflict: '' };
      });
      return {
        ...section,
        id: sectionId,
        chapterId,
        order: j + 1,
        lastModified: b.updatedAt,
        content,
        setting: setting
          ? {
              ...setting,
              id: id(),
              approved: false,
              locationId: b.storyLocations?.find((l) => l.name === scene?.location)?.id,
            }
          : undefined,
        contentEn: contentEn ? aiDraftText(contentEn) : undefined,
        wordCount: raw.split(/\s+/).length,
        scene: scene
          ? {
              id: id(),
              sectionId,
              title: section.title,
              location: scene.location || '',
              summary: scene.summary,
              act: scene.act,
              intensityScore: scene.intensityScore,
              timelineOrder: ++order,
              timeOfDay: scene.timeOfDay,
              resolution: scene.resolution,
              conflict: scene.conflict,
              characters,
            }
          : undefined,
      };
    });
    return { ...chapter, id: chapterId, bookId: b.id, order: i + 1, cast: [...cast], sections: items };
  });
  return b;
}
function makeInstruction(a: z.infer<typeof instructionSchema>, user: Identity) {
  const { save, requestId, ...fields } = a;
  const doc: Instruction = {
    ...fields,
    updatedAt: new Date().toISOString(),
    materials: a.materials.map((m) => ({ ...m, id: id(), name: m.code ? m.code + ' — ' + m.name : m.name })),
    steps: a.steps.map((s) => ({
      ...s,
      id: id(),
      images: s.images.map((im) => ({ ...im, url: urlForAsset(im.assetId) })),
    })),
    troubleshooting: a.troubleshooting.map((t) => ({ ...t, id: id() })),
    knowledgeBase: a.knowledgeBase.map((k) => ({ ...k, id: id(), link: k.link || '' })),
    warranty: a.warranty ?? warranty.parse({}),
  };
  const type = findInstructionType(doc.docType);
  const b = base(a.title, user);
  b.instructionOrigin = { docType: a.docType, badge: type.docBadge, name: a.title };
  b.illustrations = buildInstructionBookIllustrations(doc).map((im) => ({
    ...im,
    aspectRatio: 'auto',
    style: '',
    source: 'upload',
  }));
  const chapter = b.chapters[0];
  chapter.title = a.title;
  chapter.sections = buildInstructionBookSections(doc, type).map((s, i) => ({
    ...s,
    id: id(),
    chapterId: chapter.id,
    order: i + 1,
    content: aiDraftText(s.content),
    lastModified: b.updatedAt,
    wordCount: s.content.split(/\s+/).length,
  }));
  return b;
}
function makeCourse(a: z.infer<typeof courseSchema>): Partial<Course> {
  const { requestId, save, skills, modules, ...metadata } = a;
  const tagged = skills.map((s) => ({ ...s, id: id() }));
  const skillId = indexNames(tagged);
  return {
    ...metadata,
    skills: tagged,
    modules: modules.map(({ skillNames, lessons, finalAssignment, ...m }) => ({
      ...m,
      id: id(),
      skillIds: skillNames.map(skillId),
      finalAssignment: finalAssignment ? { ...finalAssignment, id: id() } : undefined,
      lessons: lessons.map(({ assignment, photoIds, ...l }) => ({
        ...l,
        id: id(),
        photoUrls: photoIds.map(urlForAsset),
        assignment: assignment ? { ...assignment, id: id() } : undefined,
      })),
    })),
  };
}
export async function prepare(tool: Tool, input: unknown, user: Identity, ownerId: string) {
  const result = definitions[tool].schema.safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new InputError(
      'Перевірте поле ' + (issue.path.join('.') || 'arguments') + ' (' + issue.code + ').',
    );
  }
  const a = result.data;
  // Reference existing files only. Never move them out of another project.
  const refs = new Map<string, string>();
  if ('chapters' in a)
    for (const c of a.chapters)
      for (const s of c.sections)
        for (const b of s.blocks) {
          if (b.type === 'image' || b.type === 'videoQr') {
            const media = b.type === 'image' ? 'image' : 'video';
            if (refs.has(b.assetId) && refs.get(b.assetId) !== media)
              throw new InputError('Перевірте тип медіафайлу.');
            refs.set(b.assetId, media);
          }
        }
  if ('steps' in a) for (const s of a.steps) for (const im of s.images) refs.set(im.assetId, 'image');
  if ('modules' in a)
    for (const m of a.modules)
      for (const l of m.lessons) for (const key of l.photoIds) refs.set(key, 'image');
  if (refs.size > 100) throw new InputError('Не більше 100 медіафайлів.');
  for (const [key, kind] of refs) {
    const asset = await getAsset(key);
    if (!asset || asset.ownerId !== ownerId || !asset.mimeType.startsWith(kind + '/'))
      throw new InputError('Медіафайл недоступний або має інший формат.');
  }
  const plan = { requestId: a.requestId, save: a.save, title: a.title, canonical: JSON.stringify(a) };
  if ('modules' in a) {
    const course = makeCourse(a);
    return {
      ...plan,
      course,
      outline: a.modules.map((m) => ({ title: m.title, lessons: m.lessons.map((l) => l.title) })),
    };
  }
  const book = 'chapters' in a ? makeBook(a, user) : makeInstruction(a, user);
  const label = 'Чернетка Fusion Lab MCP';
  book.versionHistory = book.versionHistory?.map((s) => ({
    ...s,
    label,
    comment: label,
    note: label,
    tags: ['MCP'],
    chapterCount: book.chapters.length,
    wordCount: book.chapters.flatMap((c) => c.sections).reduce((sum, s) => sum + s.wordCount, 0),
  }));
  return {
    ...plan,
    book,
    outline: book.chapters.map((c) => ({
      title: c.title,
      sections: c.sections.map((s) => s.title),
      ...('steps' in a ? { steps: a.steps.map((s) => s.title) } : {}),
    })),
  };
}
