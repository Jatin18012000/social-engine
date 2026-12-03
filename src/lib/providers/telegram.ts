import { ProviderError, type ConnectedAccount, type Provider } from "./types";

async function call<T>(token: string, method: string, body: object): Promise<T> {
  if (!/^\d{5,15}:[A-Za-z0-9_-]{30,50}$/.test(token)) throw new ProviderError("That doesn't look like a bot token");
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const json = await res.json().catch(() => ({}));
  if (!json.ok) throw new ProviderError(json.description || `Telegram ${method} failed`, res.status);
  return json.result as T;
}

export async function connectTelegram(
  botToken: string,
  chatId: string,
): Promise<ConnectedAccount & { chatId: string }> {
  const chat = await call<{ id: number; title?: string; username?: string; first_name?: string }>(
    botToken,
    "getChat",
    { chat_id: chatId },
  );
  return {
    accountId: String(chat.id),
    chatId: String(chat.id),
    displayName: String(chat.title || chat.username || chat.first_name || chat.id).slice(0, 200),
    profileUrl: chat.username ? `https://t.me/${encodeURIComponent(chat.username)}` : undefined,
  };
}

export const telegram: Provider = {
  async publish(channel, text) {
    const msg = await call<{ message_id: number; chat: { username?: string } }>(
      channel.accessToken,
      "sendMessage",
      { chat_id: channel.meta.chatId || channel.accountId, text },
    );
    return {
      externalId: String(msg.message_id),
      url: msg.chat.username ? `https://t.me/${encodeURIComponent(msg.chat.username)}/${msg.message_id}` : undefined,
    };
  },
};
