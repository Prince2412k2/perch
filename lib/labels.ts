export type ModelChoice = { id: string; name: string };
/** "Anthropic: Claude Sonnet 5.6" and "anthropic/claude-sonnet-5.6" both read "Claude Sonnet 5.6". */
export function modelLabel(id: string, models?: ModelChoice[]) {
  const name = models?.find(item => item.id === id)?.name.replace(/^[^:]+: /, '');
  return name || id.replace(/^.*\//, '').split(/[-_]/).filter(Boolean).map(part => part === 'gpt' ? 'GPT' : part[0]!.toUpperCase() + part.slice(1)).join(' ');
}
/** For the narrow place in the message bar: what tells it apart, without the maker's name. */
export const shortModel = (label: string) => label.replace(/\s*\([^)]*\)\s*$/, '').replace(/^(Claude|OpenAI|Google|Meta|Mistral|Anthropic|xAI|GPT(?=[ -]\d))[ -]+(?=\S)/i, '').replace(/ (latest|preview)$/i, '').trim() || label;
