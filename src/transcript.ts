function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((part): part is { type: string; text: string } => part?.type === "text" && typeof part.text === "string")
    .map((part) => part.text)
    .join("\n\n")
    .trim();
}

export function lastAssistantText(ctx: { sessionManager: { getBranch(): unknown[] } }): string {
  const entries = ctx.sessionManager.getBranch();
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i] as { type?: string; message?: { role?: string; content?: unknown } };
    if (entry?.type !== "message" || entry.message?.role !== "assistant") continue;
    const content = entry.message.content;
    if (Array.isArray(content) && content.some((part) => part?.type === "toolCall")) continue;
    const text = textOf(content);
    if (text) return text.slice(0, 4000);
  }
  return "";
}
