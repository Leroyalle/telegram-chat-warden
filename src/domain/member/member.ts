export interface Member {
  chatId: number;
  userId: number;
  username: string | null;
  firstName: string;
  lastName: string | null;
  messageCount: number;
  lastSeenAt: number;
  /** Set when the user leaves or is removed from the chat. */
  leftAt: number | null;
}

export function displayName(member: Pick<Member, 'firstName' | 'lastName' | 'username'>): string {
  const fullName = [member.firstName, member.lastName].filter(Boolean).join(' ').trim();
  return fullName || (member.username ? `@${member.username}` : 'Аноним');
}
