import { type ChatSettings, defaultChatSettings } from './chat-settings.js';

export type ChatType = 'group' | 'supergroup' | 'private' | 'channel';
export type ChatStatus = 'active' | 'left';

export interface ChatProps {
  id: number;
  title: string;
  type: ChatType;
  status: ChatStatus;
  settings: ChatSettings;
  pausedUntil: number | null;
  createdAt: number;
  updatedAt: number;
}

export class Chat {
  private constructor(private props: ChatProps) {}

  static create(params: { id: number; title: string; type: ChatType; now: number }): Chat {
    return new Chat({
      id: params.id,
      title: params.title,
      type: params.type,
      status: 'active',
      settings: defaultChatSettings(),
      pausedUntil: null,
      createdAt: params.now,
      updatedAt: params.now,
    });
  }

  static restore(props: ChatProps): Chat {
    return new Chat({ ...props });
  }

  get id(): number {
    return this.props.id;
  }
  get title(): string {
    return this.props.title;
  }
  get type(): ChatType {
    return this.props.type;
  }
  get status(): ChatStatus {
    return this.props.status;
  }
  get settings(): ChatSettings {
    return this.props.settings;
  }
  get pausedUntil(): number | null {
    return this.props.pausedUntil;
  }
  get createdAt(): number {
    return this.props.createdAt;
  }
  get updatedAt(): number {
    return this.props.updatedAt;
  }

  isPaused(now: number): boolean {
    return this.props.pausedUntil !== null && this.props.pausedUntil > now;
  }

  isOperational(now: number): boolean {
    return this.props.status === 'active' && this.props.settings.enabled && !this.isPaused(now);
  }

  updateSettings(settings: ChatSettings, now: number): void {
    this.props.settings = settings;
    this.touch(now);
  }

  pause(until: number, now: number): void {
    this.props.pausedUntil = until;
    this.touch(now);
  }

  resume(now: number): void {
    this.props.pausedUntil = null;
    this.touch(now);
  }

  syncInfo(title: string, type: ChatType, now: number): boolean {
    const changed = this.props.title !== title || this.props.type !== type || this.props.status !== 'active';
    if (changed) {
      this.props.title = title;
      this.props.type = type;
      this.props.status = 'active';
      this.touch(now);
    }
    return changed;
  }

  markLeft(now: number): void {
    this.props.status = 'left';
    this.touch(now);
  }

  toProps(): ChatProps {
    return { ...this.props };
  }

  private touch(now: number): void {
    this.props.updatedAt = now;
  }
}
