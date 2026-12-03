type PromptEvent = { kind: string; title?: string };
type PromptContext = { sessionManager: { getBranch(): unknown[] } };
type Question = {
  header?: unknown;
  question?: unknown;
  multiSelect?: unknown;
  options?: unknown;
};

function formatQuestion(value: Question): string {
  if (typeof value.question !== "string" || !value.question.trim()) return "";
  const lines: string[] = [];
  if (typeof value.header === "string" && value.header.trim()) lines.push(`[${value.header}]`);
  lines.push(value.question.trim());
  if (Array.isArray(value.options)) {
    for (const [index, option] of value.options.entries()) {
      if (!option || typeof option !== "object") continue;
      const item = option as { label?: unknown; description?: unknown };
      if (typeof item.label !== "string" || !item.label.trim()) continue;
      const description = typeof item.description === "string" && item.description.trim() ? ` - ${item.description.trim()}` : "";
      lines.push(`${index + 1}. ${item.label.trim()}${description}`);
    }
  }
  if (value.multiSelect === true) lines.push("Multiple selections allowed.");
  return lines.join("\n");
}

export function latestQuestion(ctx: PromptContext): string {
  const entries = ctx.sessionManager.getBranch();
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i] as { type?: string; message?: { role?: string; content?: unknown } };
    if (entry.type !== "message" || entry.message?.role !== "assistant") continue;
    const content = entry.message.content;
    if (!Array.isArray(content)) return "";
    for (let j = content.length - 1; j >= 0; j--) {
      const part = content[j] as { type?: string; name?: string; arguments?: unknown; args?: unknown };
      if (part?.type !== "toolCall") continue;
      if (part.name !== "question") return "";
      const args = (part.arguments ?? part.args) as (Question & { questions?: Question[] }) | undefined;
      if (!args || typeof args !== "object") return "";
      const questions = Array.isArray(args.questions) ? args.questions : [args];
      return questions.map(formatQuestion).filter(Boolean).join("\n\n").slice(0, 4000);
    }
    return "";
  }
  return "";
}

export function promptNotificationText(event: PromptEvent, ctx: PromptContext): string {
  if (event.kind === "custom") {
    const question = latestQuestion(ctx);
    if (question) return question;
  }
  return event.title ? `${event.kind}: ${event.title}` : event.kind;
}
