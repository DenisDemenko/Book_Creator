import { apiPath } from './basePath';

export const samples = {
  create_book: {
    title: 'Тест MCP · Стежками Боржави',
    chapters: [
      {
        title: 'Ранок у Пилипці',
        sections: [
          {
            title: 'Біля старого мосту',
            blocks: [
              {
                type: 'paragraph',
                text: 'За мостом починалася стежка. З мокрих гілок ліщини падали останні краплі нічного дощу.',
              },
              { type: 'quote', text: 'Докіль видно село, я ще вдома, подумала Олена.' },
            ],
          },
        ],
      },
      {
        title: 'На полонині',
        sections: [
          {
            title: 'За межею лісу',
            blocks: [
              {
                type: 'paragraph',
                text: 'Ліс урвався за поворотом. Звідси дах батьківської майстерні здавався мідною монетою.',
              },
            ],
          },
        ],
      },
    ],
  },
  create_instruction: {
    title: 'Тест MCP · Складання столу',
    docType: 'assembly',
    description:
      'Навчальний приклад для перевірки конструктора. Для монтажу користуйтеся документацією виробника.',
    materials: [
      { name: 'Стільниця', qty: '1 шт.' },
      { name: 'Опора', qty: '2 шт.' },
      { name: 'Кріплення', qty: '1 комплект' },
    ],
    tools: ['Ключ із комплекту'],
    warnings: ['Не перевертайте важкий стіл самостійно.'],
    steps: [
      {
        title: 'Перевірте комплект',
        description: 'Зіставте позначення опор і кріплень зі схемою виробника.',
        successCriterion: 'Усі позиції на місці.',
      },
      {
        title: 'Установіть опори',
        description: 'Розташуйте опори за схемою та закріпіть їх згідно з інструкцією виробника.',
        successCriterion: 'Обидві опори зафіксовані.',
      },
      {
        title: 'Перевірте стійкість',
        description: 'Поставте стіл на рівну поверхню та огляньте з’єднання.',
        successCriterion: 'Стіл стоїть рівно.',
      },
    ],
    finalChecks: ['Кріплення перевірено', 'Опори не хитаються'],
  },
  create_course: {
    title: 'Тест MCP · Перший ескіз у Fusion',
    summary: 'Практика побудови параметричної стільниці.',
    modules: [
      {
        title: 'Ескіз стільниці',
        lessons: [
          {
            title: 'Контур',
            goal: 'Побудувати прямокутник',
            description: 'Створіть ескіз у площині XY. Накресліть прямокутник від центра.',
            durationMin: 10,
          },
          {
            title: 'Розміри',
            goal: 'Задати довжину й ширину',
            description: 'Інструментом розміру задайте ширину 700 мм і довжину 1200 мм.',
            durationMin: 15,
            assignment: {
              title: 'Змініть довжину',
              brief: 'Збільште довжину стільниці до 1400 мм.',
              deliverable: 'Знімок ескізу з розмірами',
              acceptanceCriteria: ['Довжина 1400 мм', 'Ширина залишилася 700 мм'],
            },
          },
        ],
      },
    ],
  },
};
export type Sample = keyof typeof samples;
export const sampleKeys = Object.keys(samples) as Sample[];
export type CheckResult = { tools: Sample[]; draft?: { id: string; tool: Sample; replayed: boolean } };
const version = '2025-11-25';

export async function runMcpCheck(
  key: string,
  action: Sample | 'check',
  requestId: string,
  signal: AbortSignal,
): Promise<CheckResult> {
  const token = key.trim().replace(/^Bearer\s+/i, '');
  if (!/^nst_[a-zA-Z0-9_-]{43}$/.test(token))
    throw new Error('Вставте повний ключ MCP або створіть новий у цій панелі.');
  let id = 0;
  async function rpc(method: string, params: object, notification = false) {
    const message = { jsonrpc: '2.0', ...(!notification ? { id: ++id } : {}), method, params };
    const response = await fetch(apiPath('/api/external/v1/mcp'), {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      signal,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'X-Studio-MCP': '1',
        Authorization: 'Bearer ' + token,
        ...(method === 'initialize' ? {} : { 'MCP-Protocol-Version': version }),
      },
      body: JSON.stringify(message),
    });
    if (response.status === 401)
      throw new Error('Перевірте ключ і вхід у Studio. Відкликаний ключ потрібно замінити.');
    if (response.status === 403) throw new Error('Потрібен ключ MCP поточного облікового запису Studio.');
    if (notification && response.status === 202) return;
    if (!response.ok)
      throw new Error('Studio не виконала запит (HTTP ' + response.status + '). Спробуйте ще раз.');
    const data = await response.json();
    if (
      data?.jsonrpc !== '2.0' ||
      data.id !== message.id ||
      !data.result ||
      data.result.isError ||
      data.error
    ) {
      throw new Error('MCP не підтвердив дію. Перевірте права і ліміт створення чернеток.');
    }
    return data.result;
  }
  const init = await rpc('initialize', {
    protocolVersion: version,
    capabilities: {},
    clientInfo: { name: 'studio-dashboard', version: '1.0.0' },
  });
  if (init?.protocolVersion !== version || !init.capabilities?.tools)
    throw new Error('Сервер не підтвердив підтримку інструментів MCP.');
  await rpc('notifications/initialized', {}, true);
  const list = await rpc('tools/list', {});
  if (!Array.isArray(list?.tools)) throw new Error('Не вдалося отримати список інструментів.');
  const tools = sampleKeys.filter((name) => list.tools.some((t: { name?: string }) => t?.name === name));
  if (action === 'check') return { tools };
  if (!tools.includes(action)) throw new Error('Вашій ролі недоступне створення цього типу чернетки.');
  const result = await rpc('tools/call', {
    name: action,
    arguments: { ...samples[action], requestId, save: true },
  });
  const draft = result?.structuredContent;
  if (
    !draft?.id ||
    typeof draft.id !== 'string' ||
    draft.status !== 'draft' ||
    draft.tool !== action ||
    draft.requestId !== requestId
  ) {
    throw new Error('Сервер не надав підтвердження запису. Повторіть тест.');
  }
  return { tools, draft: { tool: action, id: draft.id, replayed: draft.replayed === true } };
}
