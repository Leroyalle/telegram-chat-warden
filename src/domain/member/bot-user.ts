/** Users who started a private chat with the bot, i.e. can receive direct messages. */
export interface BotUserRepository {
  markStarted(userId: number, at: number): void;
  markBlocked(userId: number): void;
  canMessage(userId: number): boolean;
}
