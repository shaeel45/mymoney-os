/** The only code that talks to an AI service. Switch providers with environment variables. */
export interface ToolSpec { name: string; description: string; schema: object }
export interface ToolCall { id: string; name: string; input: unknown }
export interface ToolResult { id: string; content: string; isError: boolean }
export interface Turn { role: 'user' | 'assistant'; content: string }

export interface Conversation {
  send(): Promise<{ text: string; calls: ToolCall[] }>;
  answer(results: ToolResult[]): void;
}

export interface AiProvider {
  name: string;
  start(system: string, history: Turn[], tools: ToolSpec[]): Conversation;
}

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

async function post(url: string, headers: Record<string, string>, body: object): Promise<any> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  });
  // The response body may echo the request, so only the status is reported.
  if (!response.ok) throw new Error(`AI service returned ${response.status}`);
  return response.json();
}

function anthropic(base: string, key: string, model: string): AiProvider {
  return {
    name: `Anthropic (${model})`,
    start(system, history, tools) {
      const messages: unknown[] = history.map((t) => ({ role: t.role, content: t.content }));
      return {
        async send() {
          const data = await post(`${base}/v1/messages`, { 'x-api-key': key, 'anthropic-version': '2023-06-01' }, {
            model, system, messages, max_tokens: 4000,
            tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.schema })),
          });
          // The whole content goes back unchanged on the next round.
          messages.push({ role: 'assistant', content: data.content });
          return {
            text: data.content.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('\n').trim(),
            calls: data.content.filter((b: any) => b.type === 'tool_use').map((b: any) => ({ id: b.id, name: b.name, input: b.input })),
          };
        },
        answer(results) {
          messages.push({
            role: 'user',
            content: results.map((r) => ({ type: 'tool_result', tool_use_id: r.id, content: r.content, is_error: r.isError })),
          });
        },
      };
    },
  };
}

/** Any service with an OpenAI-style chat endpoint, including a model running on your own computer. */
function openAiStyle(base: string, key: string | undefined, model: string): AiProvider {
  return {
    name: `OpenAI-style (${model})`,
    start(system, history, tools) {
      const messages: unknown[] = [{ role: 'system', content: system }, ...history];
      return {
        async send() {
          const data = await post(`${base}/v1/chat/completions`, key ? { authorization: `Bearer ${key}` } : {}, {
            model, messages,
            tools: tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.schema } })),
          });
          const message = data.choices[0].message;
          messages.push(message);
          return {
            text: (message.content ?? '').trim(),
            calls: (message.tool_calls ?? []).map((c: any) => {
              let input: unknown = null;
              try { input = JSON.parse(c.function.arguments || '{}'); } catch { /* reported as invalid input */ }
              return { id: c.id, name: c.function.name, input };
            }),
          };
        },
        answer(results) {
          for (const r of results) messages.push({ role: 'tool', tool_call_id: r.id, content: r.content });
        },
      };
    },
  };
}

/** Returns null when no provider is configured: the assistant is off until you choose one. */
export function providerFrom(env: NodeJS.ProcessEnv): AiProvider | null {
  const kind = env.AI_PROVIDER;
  if (!kind) return null;
  if (kind !== 'anthropic' && kind !== 'openai') throw new Error('AI_PROVIDER must be "anthropic" or "openai"');
  const base = (env.AI_BASE_URL || (kind === 'anthropic' ? 'https://api.anthropic.com' : '')).replace(/\/+$/, '');
  if (!base) throw new Error('AI_BASE_URL is required for the openai provider');
  const url = new URL(base);
  if (url.protocol !== 'https:' && !LOCAL.has(url.hostname)) throw new Error('AI_BASE_URL must use https');
  if (kind === 'anthropic') {
    if (!env.AI_API_KEY) throw new Error('AI_API_KEY is required for the anthropic provider');
    return anthropic(base, env.AI_API_KEY, env.AI_MODEL || 'claude-sonnet-5-6');
  }
  if (!env.AI_MODEL) throw new Error('AI_MODEL is required for the openai provider');
  return openAiStyle(base, env.AI_API_KEY, env.AI_MODEL);
}
