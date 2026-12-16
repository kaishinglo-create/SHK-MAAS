import { z } from 'zod';

export const callEventSchema = z.object({
  provider: z.string().default('fixture'),
  externalCallId: z.string().min(1),
  fromNumber: z.string().min(3),
  toNumber: z.string().min(3),
  startedAt: z.string().datetime().optional(),
  endedAt: z.string().datetime().optional(),
  transcript: z.string().optional(),
  language: z.string().default('de-DE')
});
export type CallEvent = z.infer<typeof callEventSchema>;

export interface VoiceProvider {
  name: string;
  startSession(input: CallEvent): Promise<{ sessionId: string }>;
}

export class FixtureVoiceProvider implements VoiceProvider {
  name = 'fixture';
  async startSession(input: CallEvent) { return { sessionId: `fixture:${input.externalCallId}` }; }
}
