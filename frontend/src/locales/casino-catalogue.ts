import { registerCatalogue } from '../stores/locale.store.ts';
import { casino as casinoEn } from './en/casino.ts';
import { casino as casinoFa } from './fa/casino.ts';

/**
 * Casino words ride the lazy casino chunks (and the Games page card), not
 * the app shell's catalogue: the initial bundle is at its ceiling and a
 * reader who never opens the casino must not pay for its strings. Other
 * languages carry the English words in their own whole-catalogue chunk.
 */
registerCatalogue({ en: casinoEn, fa: casinoFa });
