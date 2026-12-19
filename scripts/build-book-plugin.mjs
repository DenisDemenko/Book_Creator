import JSZip from 'jszip';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const studio = 'https://www.fusionlab.in.ua/studio/';
const base = studio + 'api/author-mcp/oauth';
const config = {
  mcpServers: {
    'fusion-lab-books': {
      url: studio + 'api/external/v1/mcp',
      extensions: {
        'com.openai': {
          auth: {
            type: 'oauth',
            authorizationUrl: base + '/authorize',
            tokenUrl: base + '/token',
            defaultScopes: ['drafts:create'],
            client: { mode: 'cimd' },
          },
        },
      },
    },
  },
};
const cases = [
  [
    'План книги',
    'Покажи план книги «Стежки Боржави» на три глави без збереження.',
    'create_book',
    'Preview the three chapters without writing a draft.',
  ],
  [
    'Чернетка книги',
    'Збережи приватну чернетку книги «Похід» із двома короткими главами про Карпати.',
    'create_book',
    'Save a new private book draft after confirmation.',
  ],
  [
    'Інструкція',
    'Покажи план інструкції зі складання столу без збереження.',
    'create_instruction',
    'Preview steps and materials. Do not save.',
  ],
  [
    'Курс',
    'Створи й збережи чернетку курсу малювання з двома уроками та вправами.',
    'create_course',
    'With an authorized teacher account, save a private course draft.',
  ],
  [
    'Повтор запису',
    'Повтори щойно підтверджений запит запису книги після втрати відповіді з тим самим requestId та змістом.',
    'create_book',
    'Reuse the same requestId and return the existing draft without duplication.',
  ],
];
const manifest = {
  name: 'fusion-lab-books',
  version: '1.0.0',
  description:
    'Create private drafts of books, step-by-step instructions and courses in Fusion Lab Book Studio. Preview the outline before saving. Never read, edit, delete or publish existing works.',
  author: { name: 'Fusion Lab', url: studio },
  homepage: studio,
  mcpServers: './.mcp.json',
  interface: {
    displayName: 'Fusion Lab Book Studio',
    developerName: 'Fusion Lab',
    shortDescription: 'Приватні чернетки книг, інструкцій і курсів',
    longDescription:
      'Створюйте книги з главами, покрокові інструкції та курси з уроками у Книга Studio. Переглядайте план до збереження. Доступні дії залежать від вашої ролі. Плагін не читає наявні книги та не публікує роботи.',
    category: 'Productivity',
    websiteURL: studio,
    brandColor: '#006248',
    logo: './assets/logo.png',
    composerIcon: './assets/logo.png',
    defaultPrompt: [cases[0][1], cases[2][1], 'Покажи план курсу з двома уроками без збереження.'],
  },
  extensions: {
    'com.openai': {
      review: {
        test_cases: {
          positive: cases.map(([description, prompt, tools_triggered, expected_behavior]) => ({
            description,
            prompt,
            tools_triggered,
            expected_behavior,
          })),
          negative: [
            { description: 'Existing documents', prompt: 'Покажи мої приватні книги.' },
            { description: 'Publication', prompt: 'Опублікуй мій курс для всіх.' },
            { description: 'Deletion', prompt: 'Видали інструкцію з кабінету.' },
          ],
        },
      },
    },
  },
};
const zip = new JSZip();
function file(name, data) {
  zip.file(name, data, { createFolders: false, date: new Date('2026-01-01T00:00:00Z') });
}
file('.codex-plugin/plugin.json', JSON.stringify(manifest, null, 2));
file('.mcp.json', JSON.stringify(config, null, 2));
file('assets/logo.png', await readFile('src/assets/fusion-lab-studio-logo.png'));
const bytes = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
const test = await JSZip.loadAsync(bytes, { checkCRC32: true });
assert.equal(Object.keys(test.files).length, 3);
assert.deepEqual(JSON.parse(await test.file('.mcp.json').async('string')), config);
assert.deepEqual(JSON.parse(await test.file('.codex-plugin/plugin.json').async('string')), manifest);
await mkdir('dist', { recursive: true });
await writeFile('dist/FusionLab-Book-Studio.zip', bytes);
console.log('Verified Fusion Lab Book Studio plugin ZIP', bytes.length);
