import { config } from '../config';

/** Aviso para a equipe no Telegram (o mesmo dos cadastros). Sem token, nao faz nada. */
export async function avisarEquipe(texto: string): Promise<void> {
  if (!config.telegramBotToken || !config.telegramChatId) return;
  await fetch(`https://api.telegram.org/bot${config.telegramBotToken}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: config.telegramChatId, text: texto }),
    signal: AbortSignal.timeout(10000),
  }).catch(() => undefined);
}

export const reais = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
