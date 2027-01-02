// Every other service the extension can talk to. Addresses, protocols and model lists come from Pi's catalog.
import { streamSimple as anthropic } from '@earendil-works/pi-ai/api/anthropic-messages';
import { streamSimple as google } from '@earendil-works/pi-ai/api/google-generative-ai';
import { streamSimple as mistral } from '@earendil-works/pi-ai/api/mistral-conversations';
import { streamSimple as responses } from '@earendil-works/pi-ai/api/openai-responses';
import { ANTHROPIC_MODELS } from '@earendil-works/pi-ai/providers/anthropic.models';
import { BASETEN_MODELS } from '@earendil-works/pi-ai/providers/baseten.models';
import { CEREBRAS_MODELS } from '@earendil-works/pi-ai/providers/cerebras.models';
import { DEEPSEEK_MODELS } from '@earendil-works/pi-ai/providers/deepseek.models';
import { FIREWORKS_MODELS } from '@earendil-works/pi-ai/providers/fireworks.models';
import { GOOGLE_MODELS } from '@earendil-works/pi-ai/providers/google.models';
import { GROQ_MODELS } from '@earendil-works/pi-ai/providers/groq.models';
import { HUGGINGFACE_MODELS } from '@earendil-works/pi-ai/providers/huggingface.models';
import { MINIMAX_MODELS } from '@earendil-works/pi-ai/providers/minimax.models';
import { MISTRAL_MODELS } from '@earendil-works/pi-ai/providers/mistral.models';
import { MOONSHOTAI_MODELS } from '@earendil-works/pi-ai/providers/moonshotai.models';
import { NVIDIA_MODELS } from '@earendil-works/pi-ai/providers/nvidia.models';
import { OPENAI_MODELS } from '@earendil-works/pi-ai/providers/openai.models';
import { OPENCODE_MODELS } from '@earendil-works/pi-ai/providers/opencode.models';
import { TOGETHER_MODELS } from '@earendil-works/pi-ai/providers/together.models';
import { VERCEL_AI_GATEWAY_MODELS } from '@earendil-works/pi-ai/providers/vercel-ai-gateway.models';
import { XAI_MODELS } from '@earendil-works/pi-ai/providers/xai.models';
import { ZAI_MODELS } from '@earendil-works/pi-ai/providers/zai.models';
import { register, type Service, type Wire } from './model';

const listed = (name: string, table: unknown, prefer?: RegExp): Service => {
  // The catalog also holds image and classifier models under other protocols; only chat ones are offered.
  const chat = Object.fromEntries(Object.values(table as Record<string, any>).filter(model => /^(openai-completions|openai-responses|anthropic-messages|google-generative-ai|mistral-conversations)$/.test(model.api)).map(model => [model.id, model]));
  const first = Object.values(chat)[0] as any;
  return { name, api: first.api as Wire, baseUrl: first.baseUrl, models: chat, prefer };
};

register({
  openai: listed('OpenAI (API key)', OPENAI_MODELS, /^gpt-[\d.]+-sol$/),
  anthropic: listed('Anthropic', ANTHROPIC_MODELS, /sonnet-[\d-]+$/),
  google: listed('Google Gemini', GOOGLE_MODELS, /^gemini-[\d.]+-(flash|pro)$/),
  mistral: listed('Mistral', MISTRAL_MODELS, /^mistral-large/),
  xai: listed('xAI', XAI_MODELS),
  groq: listed('Groq', GROQ_MODELS, /gpt-oss-120b/),
  deepseek: listed('DeepSeek', DEEPSEEK_MODELS),
  cerebras: listed('Cerebras', CEREBRAS_MODELS),
  together: listed('Together', TOGETHER_MODELS),
  fireworks: listed('Fireworks', FIREWORKS_MODELS),
  huggingface: listed('Hugging Face', HUGGINGFACE_MODELS),
  nvidia: listed('NVIDIA', NVIDIA_MODELS),
  moonshotai: listed('Moonshot (Kimi)', MOONSHOTAI_MODELS),
  zai: listed('Z.ai (GLM coding plan)', ZAI_MODELS),
  minimax: listed('MiniMax', MINIMAX_MODELS),
  baseten: listed('Baseten', BASETEN_MODELS),
  // Its free models answer only to OpenCode itself.
  opencode: listed('OpenCode Zen', Object.fromEntries(Object.entries(OPENCODE_MODELS).filter(([, model]) => model.cost.input > 0)), /^claude-sonnet-[\d-]+$/),
  'vercel-ai-gateway': listed('Vercel AI Gateway', VERCEL_AI_GATEWAY_MODELS, /sonnet/),
  ollama: { name: 'Ollama (this computer)', api: 'openai-completions', baseUrl: 'http://localhost:11434/v1', ownAddress: true, keyless: true },
  lmstudio: { name: 'LM Studio (this computer)', api: 'openai-completions', baseUrl: 'http://localhost:1234/v1', ownAddress: true, keyless: true },
  custom: { name: 'Other (OpenAI-compatible address)', api: 'openai-completions', baseUrl: '', ownAddress: true, keyless: true },
}, { 'anthropic-messages': anthropic, 'google-generative-ai': google, 'mistral-conversations': mistral, 'openai-responses': responses } as any);
