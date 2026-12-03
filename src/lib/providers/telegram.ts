import { ProviderError, type ConnectedAccount, type Provider } from "./types";

async function call<T>(token: string, method: string, body: object): Promise<T> {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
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
    displayName: chat.title || chat.username || chat.first_name || String(chat.id),
    profileUrl: chat.username ? `https://t.me/${chat.username}` : undefined,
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
      url: msg.chat.username ? `https://t.me/${msg.chat.username}/${msg.message_id}` : undefined,
    };
  },
};
