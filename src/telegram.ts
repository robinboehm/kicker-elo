/** Telegram bot of the 1. TFC Berlin (ELO questions, follow players). */
export const TELEGRAM_BOT = 'tischfussball_bot';
export const TELEGRAM_BOT_URL = `https://t.me/${TELEGRAM_BOT}`;

/**
 * Opens the chat with the bot and pre-fills "ELO folgen <Name>" in the input
 * bar (Telegram's `text` parameter for username links, like mailto:?body=).
 * The user only has to press send.
 */
export const telegramFollowUrl = (name: string) =>
  `${TELEGRAM_BOT_URL}?text=${encodeURIComponent(`ELO folgen ${name}`)}`;
