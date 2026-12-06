import type { Bindings, ModerationResult } from '../types';
import { errorMessage, id, nowIso, truncate } from './util';
import { groqText } from './groq';

const HARD_BLOCK = [
  /\bponografia\b/i,
  /\bporn(?:o|ography)?\b/i,
  /\bnude\b/i,
  /\bdeepfake\b/i,
  /\bscam\b/i,
  /\butapeli\b/i,
  /\bkughushi\b/i,
  /\bmatusi\b/i,
  /\bkill\b/i,
  /\bcommitting fraud\b/i,
];

function parseVerdict(raw: string): { blocked: boolean; categories: string[] } {
  const lower = raw.toLowerCase();
  const blocked = /\bunsafe\b/.test(lower) || /\bs\d{1,2}\b/.test(lower);
  const categories = Array.from(
    new Set((raw.match(/\bS\d{1,2}\b/g) ?? []).map((value) => value.toUpperCase())),
  );
  return { blocked, categories };
}

export async function moderateText(
  env: Bindings,
  input: { userId: string; videoId?: string; text: string },
): Promise<ModerationResult> {
  const model = env.GROQ_MODERATION_MODEL || 'openai/gpt-oss-safeguard-20b';
  const preview = truncate(input.text, 300);
  const heuristicBlocked = HARD_BLOCK.some((pattern) => pattern.test(input.text));

  let result: ModerationResult;

  if (heuristicBlocked) {
    result = {
      verdict: 'block',
      reason: 'Maombi yana maneno yaliyozuiliwa na kanuni za usalama.',
      categories: ['HEURISTIC'],
      model: 'heuristic',
    };
  } else if (!env.GROQ_API_KEY) {
    result = {
      verdict: 'allow',
      reason: 'Moderation API is not configured; maombi yamepita kwa kanuni za msingi.',
      categories: [],
      model: 'none',
    };
  } else {
    try {
      const raw = await groqText(
        env,
        [
          {
            role: 'system',
            content: `You are a content safety classifier for a Tanzanian business video platform.
Decide whether the user request is safe to turn into a public social media video.
Block: sexual content, nudity, CSAM, hate, harassment, violence, self-harm, scams/fraud,
impersonation of real people without consent, deepfakes of public figures, illegal goods,
and medical/financial advice presented as guaranteed fact.
Allow normal business marketing, product demos, education, and storytelling.
Answer with exactly one word on the first line: safe or unsafe.
If unsafe, add a second line with comma-separated Llama Guard categories (S1..S14).
Do not add any other text.`,
          },
          { role: 'user', content: input.text },
        ],
        { model, maxTokens: 400, temperature: 0 },
      );
      const parsed = parseVerdict(raw);
      result = {
        verdict: parsed.blocked ? 'block' : 'allow',
        reason: parsed.blocked
          ? `Yaliyomo yamezuiliwa (${parsed.categories.join(', ') || 'unsafe'}).`
          : 'Yaliyomo ni salama.',
        categories: parsed.categories,
        model,
      };
    } catch (err) {
      const strict = env.MODERATION_STRICT === 'true';
      result = {
        verdict: strict ? 'block' : 'error',
        reason: strict
          ? 'Moderation haikupatikana; maombi yamezuiliwa kwa usalama.'
          : `Moderation haikupatikana: ${errorMessage(err)}`,
        categories: [],
        model,
      };
    }
  }

  try {
    await env.DB.prepare(
      `INSERT INTO moderation_logs
        (id, user_id, video_id, verdict, reason, categories, model, input_preview, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id('mod'),
        input.userId,
        input.videoId ?? null,
        result.verdict,
        result.reason,
        JSON.stringify(result.categories),
        result.model,
        preview,
        nowIso(),
      )
      .run();
  } catch {
    // Moderation logging must never block a legitimate request.
  }

  return result;
}
