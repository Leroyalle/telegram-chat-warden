import 'dotenv/config';
import { OpenRouter } from '@openrouter/sdk';
import express from 'express';
import { Telegraf } from 'telegraf';
import { sendPrompt } from './utils/send-prompt.util.js';
import {
  addNameToHatePersonPrompt,
  leaveHatePersonPrompt,
  mathHatePrompt,
} from './constants/prompts/math-hate.constant.js';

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
  if (Date.now() - lastUsedAt < 10000) return;

  if ('left_chat_member' in ctx.message) {
    console.log('LEAVE');
    const user = ctx.message.left_chat_member;
    const result = await sendPrompt(
      openrouter,
      addNameToHatePersonPrompt(user.first_name || user.last_name),
    );
    console.log(result);
    await ctx.reply(result);
    lastUsedAt = Date.now();
    return;
  }
  if (!('text' in ctx.message)) return;
  console.log('TEXT');
  console.log(ctx.message.text);
  const result = await sendPrompt(openrouter, mathHatePrompt);
  console.log(result);
  await ctx.reply(`${result}\n@Susanna550`);
  lastUsedAt = Date.now();
});

bot.on('chat_member', async ctx => {
  console.log('LEFT');
  const oldStatus = ctx.chatMember.old_chat_member.status;
  const newStatus = ctx.chatMember.new_chat_member.status;

  // Проверяем, что пользователь покинул чат
  if (newStatus === 'left' || newStatus === 'kicked') {
    console.log(`Пользователь ${ctx.chatMember.from.id} покинул чат`);
  }
  // const user = ctx.message.left_chat_member;
  if (Date.now() - lastUsedAt < 10000) return;
  const result = await sendPrompt(openrouter, leaveHatePersonPrompt);
  console.log(result);
  await ctx.reply(`${result}\n@Susanna550`);
  lastUsedAt = Date.now();
});

bot.launch();
