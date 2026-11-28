import { ImapFlow } from "imapflow";
import { allowedReplySenders, defaultAgentDir, imapOf, loadEmailConfig, loadNotifySettings } from "./src/config.ts";
import { pollWithClient } from "./src/poll.ts";
import { pruneRoutes } from "./src/route.ts";

const agentDir = defaultAgentDir();
let activeClient;
let stopped = false;
let wake;
let timer;

function checkConfig() {
  const config = loadEmailConfig(agentDir);
  if (!imapOf(config)) throw new Error("IMAP host/user/pass is not configured");
  if (allowedReplySenders(config).length === 0) throw new Error("reply.allowedFrom is empty");
}

async function pollOnce() {
  checkConfig();
  pruneRoutes(agentDir);
  const imap = imapOf(loadEmailConfig(agentDir));
  const client = new ImapFlow({
    host: imap.host,
    port: imap.port,
    secure: imap.secure,
    auth: { user: imap.user, pass: imap.pass },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 30000,
    logger: false,
  });
  client.on("error", (cause) => {
    console.error(`IMAP connection error: ${cause instanceof Error ? cause.message : String(cause)}`);
  });
  activeClient = client;
  try {
    await pollWithClient(client, agentDir, imap);
  } finally {
    activeClient = undefined;
    try {
      await client.logout();
    } catch {
      client.close();
    }
  }
}

function sleep(ms) {
  return new Promise((resolve) => {
    wake = resolve;
    timer = setTimeout(() => {
      timer = undefined;
      wake = undefined;
      resolve();
    }, ms);
  });
}

function stop() {
  stopped = true;
  activeClient?.close();
  if (timer) clearTimeout(timer);
  timer = undefined;
  wake?.();
  wake = undefined;
}

async function main() {
  const action = process.argv[2];
  if (action === "--check") {
    checkConfig();
    console.log(`configuration OK; replies ${loadNotifySettings(agentDir).reply.enabled ? "enabled" : "disabled"}`);
    return;
  }
  if (action === "--once") {
    if (loadNotifySettings(agentDir).reply.enabled) await pollOnce();
    else console.log("replies are disabled");
    return;
  }
  if (action) throw new Error(`unknown argument: ${action}`);

  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  console.log("pi-multinotity replyd started");
  let failures = 0;
  while (!stopped) {
    const settings = loadNotifySettings(agentDir);
    let delay = settings.reply.pollIntervalSeconds * 1000;
    if (settings.reply.enabled) {
      try {
        await pollOnce();
        failures = 0;
      } catch (cause) {
        failures += 1;
        delay = Math.min(delay * 2 ** Math.min(failures - 1, 3), 6 * 60_000);
        console.error(`IMAP poll failed: ${cause instanceof Error ? cause.message : String(cause)}`);
      }
    }
    if (!stopped) await sleep(delay);
  }
}

await main();
