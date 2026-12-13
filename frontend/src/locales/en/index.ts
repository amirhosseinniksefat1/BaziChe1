import type { Message } from '../format.ts';
import { app } from './app.ts';
import { landing } from './landing.ts';
import { play } from './play.ts';
import { social } from './social.ts';
import { me } from './me.ts';
import { wallet } from './wallet.ts';
import { vault } from './vault.ts';
import { admin } from './admin.ts';
import { shop } from './shop.ts';
import { donate } from './donate.ts';
import { market } from './market.ts';
import { invite } from './invite.ts';
import { tournament } from './tournament.ts';
import { rules } from './rules.ts';
import { helpers } from './helpers.ts';
import { helpersLudo } from './helpers-ludo.ts';
import { helpersHokm } from './helpers-hokm.ts';
import { helpersBackgammon } from './helpers-backgammon.ts';
import { helpersPoker } from './helpers-poker.ts';
import { helpersChess } from './helpers-chess.ts';
import { rewards } from './rewards.ts';
import { casino } from './casino.ts';

export const en = { ...landing, ...app, ...play, ...social, ...wallet, ...vault, ...admin, ...shop, ...donate, ...market, ...invite, ...tournament, ...rules, ...me, ...helpers, ...helpersLudo, ...helpersHokm, ...helpersBackgammon, ...helpersPoker, ...helpersChess, ...rewards, ...casino };

export type MessageKey = keyof typeof en;

export type Dictionary = Record<MessageKey, Message>;
