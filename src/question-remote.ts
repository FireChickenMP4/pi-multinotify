// 与 pi-code 包 extensions/question.ts 的进程内应答协议对应。
// 传输走 pi 公开的 EventBus，但该 channel 协议未文档化，仅源码导出且带 v1 版本号，
// 因此这里自描述所需字段并保持向后兼容的降级：应答失败时调用方退回 Esc 注入。

export const REMOTE_QUESTION_CHANNEL = "pi-code:question:v1";

export type RemoteQuestionOutcome =
  | { action: "answer"; indices: number[] }
  | { action: "text"; text: string }
  | { action: "cancel" }
  | { action: "pass" };

export type RemoteQuestionOffer = {
  version: number;
  sessionId: string;
  options: Array<{ label: string; description?: string }>;
  multiSelect: boolean;
  allowFreeText: boolean;
  batch?: { id: string; index: number; total: number };
  signal: AbortSignal;
  claim: () => ((outcome: RemoteQuestionOutcome) => boolean) | undefined;
};

// 纯编号列表（支持逗号/中文逗号/顿号分隔）映射为选项答案；
// 其余非空文本在允许自由输入时作为自定义答案。
export function parseReplyOutcome(
  body: string,
  offer: Pick<RemoteQuestionOffer, "allowFreeText">,
): RemoteQuestionOutcome | undefined {
  const text = body.trim();
  if (!text) return undefined;
  // 邮件客户端可能留下签名或未识别的引用头，编号判定只看首个非空行。
  const firstLine = text.split("\n").find((line) => line.trim())?.trim() ?? "";
  if (/^\d+(?:\s*[,，、]\s*\d+)*$/.test(firstLine)) {
    return { action: "answer", indices: firstLine.split(/[,，、]/).map((part) => Number(part.trim())) };
  }
  return offer.allowFreeText ? { action: "text", text } : undefined;
}

type Pending = {
  offer: RemoteQuestionOffer;
  settle: (outcome: RemoteQuestionOutcome) => boolean;
};

export class QuestionResponder {
  private pending: Pending | undefined;
  private readonly enabled: () => boolean;

  // reply 开关关闭时不占用 claim 名额，把远程应答留给其他监听者。
  constructor(enabled: () => boolean = () => true) {
    this.enabled = enabled;
  }

  // question 侧要求 claim 在事件发射期间同步调用，且只有一个监听者能拿到 settle。
  handleOffer = (data: unknown): void => {
    if (!this.enabled()) return;
    const offer = data as RemoteQuestionOffer;
    if (!offer || offer.version !== 1 || offer.batch) return;
    if (typeof offer.claim !== "function" || !offer.signal) return;
    if (this.pending && !this.pending.offer.signal.aborted) return;
    const settle = offer.claim();
    if (!settle) return;
    this.pending = { offer, settle };
    offer.signal.addEventListener(
      "abort",
      () => {
        if (this.pending?.offer === offer) this.pending = undefined;
      },
      { once: true },
    );
  };

  // 返回 true 表示回复已作为 question 的答案成交，调用方无需再投递 followUp。
  // 一封回复只尝试一次；settle 拒绝（编号越界、表单已关闭等）时由调用方降级。
  answer(sessionId: string, body: string): boolean {
    const pending = this.pending;
    if (!pending || pending.offer.sessionId !== sessionId) return false;
    this.pending = undefined;
    if (pending.offer.signal.aborted) return false;
    const outcome = parseReplyOutcome(body, pending.offer);
    if (!outcome) return false;
    return pending.settle(outcome);
  }

  clear(): void {
    this.pending = undefined;
  }
}
