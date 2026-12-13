import type { Member } from './member.js';

export interface MemberActivity {
  chatId: number;
  userId: number;
  username: string | null;
  firstName: string;
  lastName: string | null;
  at: number;
}

export interface MemberRepository {
  /** Upserts profile data and bumps the message counter. */
  recordMessage(activity: MemberActivity): void;
  /** Upserts profile data without counting a message (joins, mentions). */
  touch(activity: MemberActivity): void;
  markLeft(chatId: number, userId: number, at: number): void;
  find(chatId: number, userId: number): Member | null;
  findByUsername(chatId: number, username: string): Member | null;
  search(chatId: number, query: string, limit: number): Member[];
  topTalkers(chatId: number, limit: number): Member[];
  countActive(chatId: number): number;
}
