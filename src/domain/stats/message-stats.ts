/** Aggregated human message counts, bucketed by the chat's local day and hour. */
export interface MessageStatsRepository {
  record(chatId: number, userId: number, day: string, hour: number): void;
  topUsers(chatId: number, fromDay: string, toDay: string, limit: number): { userId: number; count: number }[];
  byHour(chatId: number, fromDay: string): { hour: number; count: number }[];
  /** Users who wrote at least once in the period, for random picks. */
  activeUsers(chatId: number, fromDay: string): number[];
}
