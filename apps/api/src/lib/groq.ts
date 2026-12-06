import { z } from 'zod';
import type { Bindings, GeneratedScript, ScriptScene, VideoMode } from '../types';
import { errorMessage, sleep } from './util';

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';

const sceneSchema = z.object({
  index: z.number().int().min(0).optional(),
  narration: z.string().min(1).max(4000),
  visual: z.string().max(800).optional().default(''),
  duration_seconds: z.number().int().min(3).max(120).optional(),
});

const scriptSchema = z.object({
  title: z.string().min(1).max(160),
  script: z.string().min(1).max(12_000),
  caption: z.string().min(1).max(2200),
  hashtags: z.array(z.string().max(60)).min(1).max(15),
  scenes: z.array(sceneSchema).min(1).max(8),
});

type GroqMessage = { role: 'system' | 'user' | 'assistant'; content: string };

export class GroqError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
  }
}

async function callGroq(
  env: Bindings,
  messages: GroqMessage[],
  options: { model?: string; json?: boolean; maxTokens?: number; temperature?: number } = {},
): Promise<string> {
  const apiKey = env.GROQ_API_KEY;
  if (!apiKey) throw new GroqError('GROQ_API_KEY is not configured', 500);

  const body = {
    model: options.model || env.GROQ_MODEL || 'openai/gpt-oss-120b',
    messages,
    temperature: options.temperature ?? 0.7,
    max_tokens: options.maxTokens ?? 4096,
    ...(options.json ? { response_format: { type: 'json_object' } } : {}),
  };

  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const res = await fetch(GROQ_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });

      if (res.status === 429 || res.status >= 500) {
        lastError = new GroqError(`Groq request failed (${res.status})`, res.status);
        await sleep(800 * 2 ** attempt);
        continue;
      }

      if (!res.ok) {
        const text = await res.text();
        throw new GroqError(`Groq error ${res.status}: ${text.slice(0, 400)}`, res.status);
      }

      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = json.choices?.[0]?.message?.content;
      if (!content) throw new GroqError('Groq returned an empty response', 502);
      return content;
    } catch (err) {
      lastError = err;
      if (err instanceof GroqError && err.status === 400) throw err;
      await sleep(600 * 2 ** attempt);
    }
  }

  throw lastError instanceof Error ? lastError : new GroqError('Groq request failed', 502);
}

function extractJson(raw: string): unknown {
  const trimmed = raw.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1));
    }
    throw new GroqError('The AI response was not valid JSON', 502);
  }
}

function normalizeScript(
  raw: z.infer<typeof scriptSchema>,
  mode: VideoMode,
): GeneratedScript {
  const sceneCount = mode === '5min_story' ? 5 : Math.max(1, raw.scenes.length);
  const targetDuration = mode === '5min_story' ? 300 : 60;
  const durationPerScene = Math.round(targetDuration / sceneCount);

  const scenes: ScriptScene[] = raw.scenes.slice(0, sceneCount).map((scene, index) => ({
    index,
    narration: scene.narration.trim(),
    visual: (scene.visual || '').trim(),
    duration_seconds: scene.duration_seconds ?? durationPerScene,
  }));

  const script =
    raw.script.trim() ||
    scenes.map((scene) => scene.narration).join('\n\n');

  const hashtags = Array.from(
    new Set(
      raw.hashtags
        .map((tag) => tag.trim().replace(/^#+/, ''))
        .filter(Boolean)
        .map((tag) => `#${tag.replace(/\s+/g, '')}`),
    ),
  ).slice(0, 8);

  return {
    title: raw.title.trim(),
    script,
    caption: raw.caption.trim(),
    hashtags,
    scenes,
  };
}

export async function generateScript(
  env: Bindings,
  input: {
    prompt: string;
    mode: VideoMode;
    voice: string;
    language?: string;
  },
): Promise<GeneratedScript> {
  if (!env.GROQ_API_KEY) {
    if (env.APP_ENV === 'production') {
      throw new GroqError('GROQ_API_KEY is not configured in production', 500);
    }
    return mockScript(input.prompt, input.mode);
  }

  const isStory = input.mode === '5min_story';
  const isDemo =
    input.mode === 'app_demo_mobile' || input.mode === 'app_demo_desktop';
  const sceneInstruction = isStory
    ? 'Gawanya katika scenes 5 za dakika moja kila moja. Kila scene iwe na narration ya maneno 110-140. Jumla ya script iwe maneno 600-700.'
    : isDemo
      ? 'Gawanya katika scenes 2-3 zinazoendana na hatua za screen recording. Jumla ya narration iwe maneno 120-160.'
      : 'Gawanya katika scenes 2-3. Jumla ya narration iwe maneno 120-160.';

  const system = `Wewe ni mwandishi mahiri wa script za matangazo na video za TikTok kwa ajili ya biashara za Tanzania.
Kanuni:
- Andika Kiswahili cha Tanzania cha mazungumzo, si Kiswahili cha Kenya wala cha vitabu.
- Weka maneno ya kiufundi kwa Kiingereza kama yalivyo: API, app, dashboard, POS, coding, screen recording, checkout, bundle.
- Anza na hook ya sekunde 3 za kwanza inayovutia.
- Tumia mifano ya maisha halisi ya Watanzania (duka, mkokoteni, boda, mama lishe, ofisi ndogo).
- Usitumie matusi, siasa, dini, au madai ya uongo. Usiahidi utajiri wa haraka.
- Usiandike maelezo ya ziada nje ya JSON.
- Jibu kwa JSON object pekee yenye schema hii:
{
  "title": "string",
  "script": "narration yote kwa mpigo",
  "caption": "caption ya kijamii yenye hook na CTA",
  "hashtags": ["#Tanzania", "#Biashara"],
  "scenes": [
    { "index": 0, "narration": "maneno ya scene", "visual": "maelezo ya picha/screen", "duration_seconds": 30 }
  ]
}
${sceneInstruction}`;

  const user = `Aina ya video: ${input.mode}
Sauti: ${input.voice}
Maelezo ya mteja: ${input.prompt}

Tengeneza script kamili kwa Kiswahili cha Tanzania. Hakikisha scenes zinaunganisha hadithi vizuri na zinaendana na urefu unaotakiwa.`;

  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const raw = await callGroq(
        env,
        [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        {
          json: true,
          maxTokens: isStory ? 6000 : 2500,
          temperature: attempt === 0 ? 0.75 : 0.5,
        },
      );
      const parsed = scriptSchema.parse(extractJson(raw));
      return normalizeScript(parsed, input.mode);
    } catch (err) {
      lastError = err;
    }
  }

  throw new GroqError(
    `Failed kutengeneza script: ${errorMessage(lastError)}`,
    502,
  );
}

export async function groqText(
  env: Bindings,
  messages: GroqMessage[],
  options: { model?: string; maxTokens?: number; temperature?: number } = {},
): Promise<string> {
  return callGroq(env, messages, options);
}

function mockScript(prompt: string, mode: VideoMode): GeneratedScript {
  const isStory = mode === '5min_story';
  const isDemo = mode === 'app_demo_mobile' || mode === 'app_demo_desktop';
  const sceneCount = isStory ? 5 : isDemo ? 3 : 2;
  const cleanPrompt = prompt.trim().slice(0, 180);

  const narrations = isStory
    ? [
        `Leo nataka kukuonyesha kitu ambacho kinaweza kubadilisha jinsi unavyofanya biashara yako. ${cleanPrompt}. Kaa tayari, kwa sababu hatua kwa hatua tutaona jinsi inavyofanya kazi.`,
        'Wengi wetu tunapoteza muda kufanya vitu kwa mkono. Tunajaza madaftari, tunapiga simu moja baada ya nyingine, na bado tunakosa wateja. Tatizo si bidhaa yako; tatizo ni mfumo.',
        'Hapa ndipo mfumo huu unapoingia. Unakusanya taarifa zote mahali pamoja, unakumbusha malipo, na unakuonyesha nini kinafanya kazi. Wewe unabaki na jambo moja tu: kuhudumia mteja vizuri.',
        'Fikiria asubuhi unafungua duka, na dashboard inakuonyesha mauzo ya jana, wateja wapya, na bidhaa zinazokwisha. Hakuna kubahatisha. Kila uamuzi unategemea data halisi.',
        'Sasa ni zamu yako. Jaribu mfumo huu leo, anza na kitu kimoja kidogo, na uone tofauti ndani ya wiki mbili. Bofya link, jiandikishe, na tuanze kukua pamoja.',
      ]
    : isDemo
      ? [
          'Unataka kuona jinsi dashboard yetu inavyofanya kazi? Tazama hii. Kila kitu kiko mahali pamoja, tayari kwa biashara yako.',
          `Hapa tunaona ${cleanPrompt}. Bofya, chagua, na mfumo unafanya kazi nyuma ya pazia. Hakuna mafunzo marefu, hakuna kuchanganyikiwa.`,
          'Na zaidi ya yote, unaweza kufuatilia kila kitu kwa simu yako. Anza leo, na uone jinsi biashara yako inavyokuwa rahisi.',
        ]
      : [
          'Umekuwa ukifanya kazi kwa bidii, lakini bado unahisi kuna kitu kinakuchanganya. Leo nina jibu moja rahisi.',
          `${cleanPrompt}. Mfumo huu unakusaidia kufanya kazi haraka, kwa usahihi, na kwa gharama ndogo. Jaribu leo na uone tofauti.`,
        ];

  const scenes: ScriptScene[] = narrations.map((narration, index) => ({
    index,
    narration,
    visual:
      isDemo
        ? 'Screen recording ya dashboard ikionyesha hatua muhimu.'
        : 'Talking head avatar mbele ya background ya kisasa ya Tanzania.',
    duration_seconds: isStory ? 60 : Math.floor(60 / sceneCount),
  }));

  return {
    title: isStory ? 'Hadithi ya mafanikio' : 'Tangazo fupi',
    script: narrations.join('\n\n'),
    caption: `${cleanPrompt} 🚀 Jaribu leo na uanze kukua. #Tanzania #Biashara`,
    hashtags: ['#Tanzania', '#Biashara', '#TangazoAI', '#Mjasiriamali'],
    scenes,
  };
}
