// Keeps one endless conversation affordable: old page output is dropped, then old turns are summarized.
import { getCurrentSystemMessage, type Message } from '@earendil-works/pi-ai';
import { estimateContextTokens, estimateMessageTokens } from '@earendil-works/pi-ai/utils/estimate';
import type { AgentMessage } from '@earendil-works/pi-agent-core';

const stub = '[Old page output removed. Read the page again if you need it.]';

/** Starts a piece of a tool result that stays true, unlike page output, and is kept for the whole conversation. */
export const lasting = '<guides>';

/** Page output is only useful while it is fresh, so earlier requests keep a short trace of it. */
export function trimOld(messages: AgentMessage[], keep = 10): AgentMessage[] {
  const lastUser = messages.findLastIndex(message => message.role === 'user');
  const results = messages.flatMap((message, i) => message.role === 'toolResult' ? [i] : []);
  // Trim in blocks, so that the start of the request stays identical and cacheable between turns.
  const during = results.filter(i => i > lastUser);
  const cut = Math.max(0, Math.floor((during.length - keep) / keep) * keep);
  const old = new Set([...results.filter(i => i < lastUser), ...during.slice(0, cut)]);
  return messages.map((message, i) => {
    // What the page looked like for an earlier request is stale; the request itself stays.
    if (i < lastUser && message.role === 'user' && Array.isArray(message.content) && message.content.some(part => part.type === 'text' && part.text.includes('<page_now>'))) {
      return { ...message, content: message.content.map(part => part.type === 'text' ? { ...part, text: part.text.replace(/<page_now>[\s\S]*<\/page_now>\n?/, '').replace(/<learned_here>[\s\S]*?<\/learned_here>\n?/, '') } : part) };
    }
    if (!old.has(i) || message.role !== 'toolResult') return message;
    const kept = message.content.filter(part => part.type === 'text' && part.text.startsWith(lasting)), rest = message.content.filter(part => !kept.includes(part));
    const text = rest.map(part => part.type === 'text' ? part.text : '[image]').join('\n');
    if (text.length <= 400 && !rest.some(part => part.type === 'image')) return message;
    return { ...message, content: [...kept, { type: 'text' as const, text: `${text.slice(0, 250)}\n${stub}` }] };
  });
}

/** Gives every unanswered tool call a result, so that a cut-off conversation can continue. */
export function repair(messages: AgentMessage[], reason: string): AgentMessage[] {
  const answered = new Set(messages.flatMap(message => message.role === 'toolResult' ? [message.toolCallId] : []));
  const fixed: AgentMessage[] = [];
  for (const message of messages) {
    if (message.role === 'system') continue;
    if (message.role === 'assistant' && (message.stopReason === 'error' || message.stopReason === 'aborted' || message.stopReason === 'pending')) {
      // Half-written calls never ran. Keep only what was said.
      const said = message.content.filter(part => part.type === 'text' && part.text.trim());
      if (said.length) fixed.push({ ...message, content: said, stopReason: 'stop', errorMessage: undefined });
      continue;
    }
    fixed.push(message);
    if (message.role !== 'assistant') continue;
    for (const part of message.content) {
      if (part.type === 'toolCall' && !answered.has(part.id)) fixed.push({
        role: 'toolResult', toolCallId: part.id, toolName: part.name, isError: true, timestamp: Date.now(),
        content: [{ type: 'text', text: reason }],
      } as AgentMessage);
    }
  }
  return fixed;
}

export async function compact(messages: AgentMessage[], limit: number,
  summarize: (text: string) => Promise<string>): Promise<AgentMessage[] | undefined> {
  if (estimateContextTokens(trimOld(messages) as Message[]).tokens < limit) return;
  const system = getCurrentSystemMessage(messages as Message[]);
  const rest = messages.filter(message => message.role !== 'system');
  let kept = 0, cut = rest.length;
  while (cut > 0 && kept < limit * 0.3) kept += estimateMessageTokens(rest[--cut] as Message);
  // Never separate a tool result from its call.
  while (cut > 0 && rest[cut]?.role === 'toolResult') cut--;
  if (cut < 2) return;
  const transcript = trimOld(rest.slice(0, cut)).map(message => {
    if (message.role === 'user') return `USER: ${typeof message.content === 'string' ? message.content : message.content.map(part => part.type === 'text' ? part.text : '[image]').join('\n')}`;
    if (message.role === 'toolResult') return `RESULT: ${message.content.map(part => part.type === 'text' ? part.text.slice(0, 1500) : '[image]').join('\n')}`;
    if (message.role === 'assistant') return `AGENT: ${message.content.map(part => part.type === 'text' ? part.text : part.type === 'toolCall' ? `${part.name} ${JSON.stringify(part.arguments).slice(0, 1500)}` : '').join('\n')}`;
    return '';
  }).join('\n\n');
  const summary = await summarize(transcript.slice(-limit * 3));
  return [...(system ? [system] : []), { role: 'user', timestamp: Date.now(),
    content: [{ type: 'text', text: `<summary of the earlier conversation>\n${summary}\n</summary>` }] }, ...rest.slice(cut)];
}
