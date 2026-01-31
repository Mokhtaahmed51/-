
export type AssistantState = 'idle' | 'listening' | 'thinking' | 'speaking';

export type Personality = 'professional' | 'friendly';

export interface Message {
  role: 'user' | 'assistant';
  text: string;
}

export interface AudioConfig {
  sampleRate: number;
  channels: number;
}
