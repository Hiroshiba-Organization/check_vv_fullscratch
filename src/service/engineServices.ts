import { createSongEngine, type SongEngine } from "./songEngine";
import { createTalkEngine, type TalkEngine } from "./talkEngine";

export type EngineServices = {
  readonly talk: TalkEngine;
  readonly song: SongEngine;
};

export type EngineFactories = {
  talk?: () => TalkEngine;
  song?: () => SongEngine;
};

export function createEngineServices({
  talk = createTalkEngine, song = createSongEngine,
}: EngineFactories = {}): EngineServices {
  let talkEngine: TalkEngine | undefined;
  let songEngine: SongEngine | undefined;
  return {
    get talk() { return talkEngine ??= talk(); },
    get song() { return songEngine ??= song(); },
  };
}
