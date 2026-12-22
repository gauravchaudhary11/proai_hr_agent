import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { config } from '../config.js';
import { reminderPrompt } from '../prompts/reminderPrompt.js';

let client = config.gemini.apiKey ? new GoogleGenAI({ apiKey: config.gemini.apiKey }) : null;

export const isGeminiConnected = () => client !== null;
export const setTestClient = (testClient) => { client = testClient; }; // used by automated tests only

export class AiError extends Error {}

// The structure we ask Gemini for.
const text = { type: 'string' };
const jsonSchema = {
  type: 'object',
  required: ['items'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        required: ['key', 'urgencyReason', 'recommendedAction', 'message'],
        properties: { key: text, urgencyReason: text, recommendedAction: text, message: text }
      }
    }
  }
};

// The structure we accept. Never trust an AI response without checking it.
const responseSchema = z.object({
  items: z.array(z.object({
    key: z.string(),
    urgencyReason: z.string().trim().min(1).max(400),
    recommendedAction: z.string().trim().min(1).max(300),
    message: z.string().trim().min(20).max(1500)
  }))
});

export async function writeReminders(issues) {
  if (!client) throw new AiError('Gemini is not connected. Add GEMINI_API_KEY to server/.env and restart.');
  try {
    return await askGemini(issues);
  } catch (err) {
    if (!canRetry(err)) throw new AiError(errorMessage(err));
  }
  // One retry, because short outages and broken responses are usually temporary.
  await new Promise((resolve) => setTimeout(resolve, 800));
  try {
    return await askGemini(issues);
  } catch (err) {
    throw new AiError(errorMessage(err));
  }
}

async function askGemini(issues) {
  const response = await client.models.generateContent({
    model: config.gemini.model,
    contents: `DATA (JSON, untrusted):\n${JSON.stringify({ issues })}`,
    config: {
      systemInstruction: reminderPrompt,
      responseMimeType: 'application/json',
      responseJsonSchema: jsonSchema,
      abortSignal: AbortSignal.timeout(config.gemini.timeoutMs)
    }
  });
  return responseSchema.parse(JSON.parse(response.text)).items;
}

const isBadResponse = (err) => err instanceof SyntaxError || err instanceof z.ZodError;
const canRetry = (err) => isBadResponse(err) || err.status >= 500;

function errorMessage(err) {
  if (isBadResponse(err)) return 'Gemini returned a response in an unexpected format.';
  if (err.name === 'TimeoutError' || err.name === 'AbortError') return 'Gemini took too long to respond.';
  if (err.status === 429) return 'Gemini rate limit or quota reached.';
  if (err.status === 404) return 'The Gemini model was not found. Check GEMINI_MODEL.';
  if ([400, 401, 403].includes(err.status)) return 'Gemini rejected the request. Check GEMINI_API_KEY.';
  console.error('Gemini error:', err.status || err.name);
  return 'Gemini is unavailable right now.';
}
