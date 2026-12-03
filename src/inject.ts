import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export type EscapeChannel = "tmux" | "wezterm" | "none";

// 检测的是 pi 进程自己的环境：SSH 到远程后在远程 tmux 里跑 pi 同样适用。
export function escapeChannel(env: NodeJS.ProcessEnv): EscapeChannel {
  if (env.TMUX_PANE) return "tmux";
  if (env.WEZTERM_PANE) return "wezterm";
  return "none";
}

export async function injectEscape(
  env: NodeJS.ProcessEnv = process.env,
  run: (command: string, args: string[]) => Promise<unknown> = async (command, args) => {
    // 超时防止 tmux/wezterm 无响应时卡住整条回复投递链。
    await execFileAsync(command, args, { timeout: 2000 });
  },
): Promise<EscapeChannel> {
  const channel = escapeChannel(env);
  if (channel === "tmux") {
    await run("tmux", ["send-keys", "-t", env.TMUX_PANE as string, "Escape"]);
  } else if (channel === "wezterm") {
    // --no-paste 使 \x1b 作为原始按键进入 TUI，而不是 bracketed paste 内容。
    await run("wezterm", ["cli", "send-text", "--no-paste", "--pane-id", env.WEZTERM_PANE as string, "\x1b"]);
  }
  return channel;
}

// 返回值表示这个 prompt 窗口已尝试过注入：无论成败都不再重复，
// 否则第二次 Esc 可能落到主编辑器触发 abort，把已排队的回复搬回编辑器。
export async function dismissQuestionPrompt(
  open: boolean,
  log: (message: string) => void,
  inject: () => Promise<EscapeChannel> = () => injectEscape(),
): Promise<boolean> {
  if (!open) return false;
  try {
    const channel = await inject();
    log(
      channel === "none"
        ? "reply: question prompt open, no tmux/wezterm channel; reply queued until prompt is dismissed"
        : `reply: sent Escape request via ${channel} to dismiss question prompt`,
    );
  } catch (cause) {
    log(`reply: Escape injection failed: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
  return true;
}
