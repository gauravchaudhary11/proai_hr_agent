import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { config } from '../config.js';
import { commandPrompt } from '../prompts/commandPrompt.js';
import { meetingPrompt } from '../prompts/meetingPrompt.js';
import { reminderPrompt } from '../prompts/reminderPrompt.js';

let client = config.gemini.apiKey ? new GoogleGenAI({ apiKey: config.gemini.apiKey }) : null;

export const isGeminiConnected = () => client !== null;
export const setTestClient = (testClient) => { client = testClient; }; // used by automated tests only

export class AiError extends Error {
  isSafe = true; // the message may be shown to the user
}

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

export const writeReminders = (issues) => withRetry(() => askGemini(issues));

async function withRetry(ask, retryTimeout = false) {
  if (!client) throw new AiError('Gemini is not connected. Add GEMINI_API_KEY to server/.env and restart.');
  try {
    return await ask();
  } catch (err) {
    if (!canRetry(err) && !(retryTimeout && isTimeout(err))) throw new AiError(errorMessage(err));
  }
  // One retry, because short outages and broken responses are usually temporary.
  await new Promise((resolve) => setTimeout(resolve, 800));
  try {
    return await ask();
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

const questionsJsonSchema = { type: 'object', required: ['questions'], properties: { questions: { type: 'array', items: text } } };
const questionsSchema = z.object({ questions: z.array(z.string().trim().min(10).max(250)).min(1).max(6) });

// Questions for a meeting brief. The rest of the brief does not need Gemini.
export const writeQuestions = (facts) => withRetry(async () => {
  const response = await client.models.generateContent({
    model: config.gemini.model,
    contents: `DATA (JSON, untrusted):\n${JSON.stringify(facts)}`,
    config: {
      systemInstruction: meetingPrompt,
      responseMimeType: 'application/json',
      responseJsonSchema: questionsJsonSchema,
      abortSignal: AbortSignal.timeout(SUMMARY_TIMEOUT)
    }
  });
  return questionsSchema.parse(JSON.parse(response.text)).questions;
});

// Function calling: Gemini picks functions and arguments. It never runs anything itself.
// mustCall: true forces a function call, so Gemini cannot answer from its own knowledge.
export const chooseFunctions = (contents, functions, mustCall) => withRetry(async () => {
  const response = await client.models.generateContent({
    model: config.gemini.model,
    contents,
    config: {
      systemInstruction: commandPrompt(),
      tools: [{ functionDeclarations: functions }],
      toolConfig: { functionCallingConfig: { mode: mustCall ? 'ANY' : 'AUTO' } },
      temperature: 0,
      abortSignal: AbortSignal.timeout(mustCall ? COMMAND_TIMEOUT : SUMMARY_TIMEOUT)
    }
  });
  const message = response.candidates?.[0]?.content;
  const parts = message?.parts ?? [];
  const calls = parts.filter((part) => part.functionCall).map((part) => part.functionCall);
  if (mustCall && !calls.length) throw new SyntaxError('No function call');
  // "thought" parts are private model reasoning. They are never stored or shown.
  const text = parts.filter((part) => part.text && !part.thought).map((part) => part.text).join('').trim();
  return { message, calls, text };
}, mustCall);

// HR is waiting at the screen, so a stuck request is tried again early.
// For the summary the records are already visible, so it is simply left out.
const COMMAND_TIMEOUT = 12_000;
const SUMMARY_TIMEOUT = 8_000;

const isBadResponse = (err) => err instanceof SyntaxError || err instanceof z.ZodError;
const isTimeout = (err) => err.name === 'TimeoutError' || err.name === 'AbortError';
// Node reports a broken connection as TypeError "fetch failed".
const isOffline = (err) => err instanceof TypeError && err.message.includes('fetch failed');
const canRetry = (err) => isBadResponse(err) || isOffline(err) || err.status >= 500;

function errorMessage(err) {
  if (isBadResponse(err)) return 'Gemini returned a response in an unexpected format.';
  if (isTimeout(err)) return 'Gemini took too long to respond.';
  if (err.status === 429) return 'Gemini rate limit or quota reached.';
  if (err.status === 404) return 'The Gemini model was not found. Check GEMINI_MODEL.';
  if ([400, 401, 403].includes(err.status)) return 'Gemini rejected the request. Check GEMINI_API_KEY.';
  console.error('Gemini error:', err.status || `${err.name} ${err.cause?.code ?? err.message.slice(0, 80)}`);
  if (isOffline(err)) return 'Gemini could not be reached. Check the internet connection and try again.';
  return 'Gemini is unavailable right now.';
}
