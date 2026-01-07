import 'dotenv/config';
import { OpenRouter } from '@openrouter/sdk';
import express from 'express';
import { Telegraf } from 'telegraf';
import { sendPrompt } from './utils/send-prompt.util.js';
import {
  brawlStarsDiscussionPrompt,
  brawlStarsHatePrompt,
  leaveHatePersonPrompt,
  mathHatePrompt,
} from './constants/prompts.constant.js';
import { addNameToHatePersonPrompt } from './utils/add-name-to-hate-person-prompt.util.js';
import { addMessageToCustomPrompt } from './utils/add-message-to-custom-prompt.util.js';
import { checkReqFrequency } from './utils/check-req-frequency.util.js';

const app = express();
const bot = new Telegraf(process.env.BOT_API_TOKEN as string);
const openrouter = new OpenRouter({
  apiKey: process.env.AI_API_KEY as string,
});

let lastUsedAt = 0;

app.listen(3000, () => {
  console.log('bot started');
});

bot.on('message', async ctx => {
  if ('left_chat_member' in ctx.message) {
    if (checkReqFrequency(lastUsedAt, 2000)) return;

    await ctx.sendChatAction('typing');
    console.log('LEAVE');
    const user = ctx.message.left_chat_member;
    const result = await sendPrompt(
      openrouter,
      addNameToHatePersonPrompt(user.first_name || user.last_name),
    );
    await ctx.reply(result);
    lastUsedAt = Date.now();
    return;
  }
  if (!('text' in ctx.message)) return;
  console.log('TEXT');
  await ctx.sendChatAction('typing');
  const message = ctx.message.text;

  const reply = ctx.message.reply_to_message;

  if (message.includes(process.env.BOT_USERNAME as string) || reply?.from?.is_bot) {
    if (checkReqFrequency(lastUsedAt)) return;
    const result = await sendPrompt(openrouter, addMessageToCustomPrompt(message));
    lastUsedAt = Date.now();
    return await ctx.reply(result);
  }

  if (checkReqFrequency(lastUsedAt, 20000)) return;
  const result = await sendPrompt(openrouter, brawlStarsDiscussionPrompt);
  lastUsedAt = Date.now();
  await ctx.reply(result);
});

bot.on('chat_member', async ctx => {
  console.log('LEFT');
  const newStatus = ctx.chatMember.new_chat_member.status;

  if (newStatus === 'left' || newStatus === 'kicked') {
    console.log(`Пользователь ${ctx.chatMember.from.id} покинул чат`);
  }
  if (checkReqFrequency(lastUsedAt, 10000)) return;
  const result = await sendPrompt(openrouter, leaveHatePersonPrompt);
  console.log(result);
  await ctx.reply(`${result}\n@Susanna550`);
  lastUsedAt = Date.now();
});

bot.launch();
