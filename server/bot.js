// Bot Telegram (grammY, long-polling).
// Szefem zostaje TELEGRAM_OWNER_ID albo – jeśli nie ustawiono – pierwsza osoba, która napisze /start.

import { Bot, GrammyError } from 'grammy';
import { handle, HELP } from './jarvis.js';

export function createBot(token, store, { ownerId = process.env.TELEGRAM_OWNER_ID } = {}) {
  const bot = new Bot(token);
  const s = () => store.state;

  const isOwner = (ctx) => {
    const id = String(ctx.from?.id);
    if (ownerId) return id === String(ownerId);
    return s().owner && String(s().owner.telegramId) === id;
  };

  bot.command('start', async (ctx) => {
    const id = ctx.from.id;
    const canClaim = ownerId ? String(id) === String(ownerId) : !s().owner;
    if (canClaim || isOwner(ctx)) {
      s().owner = { telegramId: id, chatId: ctx.chat.id, name: ctx.from.first_name || '' };
      store.save();
      return ctx.reply(`Witaj, szefie${ctx.from.first_name ? ` ${ctx.from.first_name}` : ''}! Jestem Jarvis. 🤖\n\n${HELP}`);
    }
    return ctx.reply('Ten Jarvis ma już szefa. 🙂');
  });

  // Wszystko poniżej tylko dla szefa
  bot.use(async (ctx, next) => {
    if (isOwner(ctx)) return next();
    if (ctx.message) await ctx.reply('Nie znam Cię. Ten Jarvis słucha tylko swojego szefa.');
  });

  bot.on('message:text', async (ctx) => {
    // Odświeżamy chatId, gdyby szef pisał z innego czatu
    if (s().owner && s().owner.chatId !== ctx.chat.id && ctx.chat.type === 'private') {
      s().owner.chatId = ctx.chat.id;
      store.save();
    }
    await ctx.replyWithChatAction('typing').catch(() => {});
    const { reply } = await handle(ctx.message.text, store, new Date(), { via: 'telegram' });
    // Telegram przyjmuje max 4096 znaków w wiadomości
    for (let i = 0; i < reply.length; i += 4000) await ctx.reply(reply.slice(i, i + 4000));
  });

  bot.on(['message:voice', 'message:audio'], (ctx) =>
    ctx.reply('Głosówki ogarnę w fazie 3 (rozpoznawanie mowy). Na razie napisz tekstem. ✍️'),
  );

  bot.catch((err) => console.error('[bot]', err.error?.message || err));

  /** Wysyła wiadomość do szefa. Rzuca błąd, jeśli szef jeszcze się nie przedstawił. */
  async function notify(text) {
    const chatId = s().owner?.chatId ?? ownerId; // w prywatnym czacie chat id = user id
    if (!chatId) throw new Error('brak szefa – napisz do bota /start');
    await bot.api.sendMessage(chatId, text);
  }

  /** Start z ponawianiem: przy wdrożeniu stara instancja może jeszcze chwilę odbierać (błąd 409). */
  async function start() {
    await bot.api.setMyCommands([
      { command: 'dzis', description: 'Plan na dziś' },
      { command: 'zadania', description: 'Lista zadań' },
      { command: 'zrobione', description: 'Oznacz zadanie jako zrobione, np. /zrobione 2' },
      { command: 'wydatki', description: 'Wydatki z tygodnia i miesiąca' },
      { command: 'przypomnienia', description: 'Zaplanowane przypomnienia' },
      { command: 'notatki', description: 'Ostatnie notatki' },
      { command: 'briefing', description: 'Poranny briefing teraz' },
      { command: 'pamiec', description: 'Co Jarvis o Tobie wie' },
      { command: 'pomoc', description: 'Co umiem' },
    ]).catch((e) => console.error('[bot] setMyCommands:', e.message));

    for (let attempt = 1; ; attempt++) {
      try {
        await bot.start({
          drop_pending_updates: false,
          onStart: (me) => console.log(`[bot] działa jako @${me.username}`),
        });
        return; // bot.stop() został wywołany
      } catch (e) {
        if (e instanceof GrammyError && e.error_code === 409) {
          console.warn(`[bot] inna instancja jeszcze odbiera wiadomości (409), ponawiam za 5 s… (${attempt})`);
          await new Promise((r) => setTimeout(r, 5000));
          continue;
        }
        throw e;
      }
    }
  }

  return { bot, notify, start, stop: () => bot.stop() };
}
