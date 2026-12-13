import { createHash, createHmac, randomBytes } from 'node:crypto';

/**
 * Provably-fair derivation for the house-banked casino, exactly as a
 * player (or the fairness text in the client) verifies it:
 *
 *  - The server seed is 32 random bytes written as 64 lowercase hex
 *    characters. Before a round, the casino state shows
 *    `serverSeedHash = SHA-256(UTF-8 text of the seed)`, hex.
 *  - A round consumes that seed: it is stored on the round, a fresh seed
 *    replaces it for the next round in the same transaction, and the
 *    consumed seed is revealed in the response once the round settles
 *    (for blackjack and crash, only then - never while cards or the
 *    crash point are still secret). A revealed seed therefore predicts
 *    nothing: no later round is dealt from it.
 *  - The round's random byte stream is HMAC-SHA256 blocks keyed with the
 *    UTF-8 text of the server seed. Block 0's message is
 *    `${clientSeed}:${nonce}:${game}`; block i (i >= 1), when a game
 *    needs more than 32 bytes, is `${clientSeed}:${nonce}:${game}:${i}`.
 *    The nonce is the count of rounds dealt from the seed before this
 *    one; because every round rotates the seed, it is 0 for every round
 *    today, and it is in the message so the shape stays the standard one
 *    if rotation ever becomes rarer than per-round.
 *  - Integers below n are drawn from the stream four bytes at a time,
 *    big-endian, with rejection sampling: a 32-bit word at or above
 *    `floor(2^32 / n) * n` is discarded and the next word drawn, so no
 *    outcome is favoured by modulo bias.
 *  - The crash game's uniform is the first 52 bits of the stream
 *    (a 32-bit word, then the top 20 bits of the next) over 2^52.
 *
 * Everything a game does with those draws is documented beside the game
 * in `games.ts`.
 */

export const newServerSeed = (): string => randomBytes(32).toString('hex');

export const newClientSeed = (): string => randomBytes(8).toString('hex');

export const serverSeedHashOf = (serverSeed: string): string =>
    createHash('sha256').update(serverSeed, 'utf8').digest('hex');

/** A client seed the derivation message can carry unambiguously: no colons, bounded. */
export const CLIENT_SEED_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export class FairStream
{
    private block = -1;

    private bytes: Buffer = Buffer.alloc(0);

    private at = 0;

    constructor(
        private readonly serverSeed: string,
        private readonly clientSeed: string,
        private readonly nonce: number,
        private readonly game: string
    )
    {
    }

    private nextByte(): number
    {
        if (this.at >= this.bytes.length)
        {
            this.block += 1;
            const message = this.block === 0
                ? `${ this.clientSeed }:${ this.nonce }:${ this.game }`
                : `${ this.clientSeed }:${ this.nonce }:${ this.game }:${ this.block }`;
            this.bytes = createHmac('sha256', this.serverSeed).update(message, 'utf8').digest();
            this.at = 0;
        }
        const byte = this.bytes[this.at];
        this.at += 1;
        return byte;
    }

    private word(): number
    {
        return ((this.nextByte() << 24) | (this.nextByte() << 16) | (this.nextByte() << 8) | this.nextByte()) >>> 0;
    }

    /** A uniform integer in [0, bound), rejection-sampled so no value is favoured. */
    intBelow(bound: number): number
    {
        if (!Number.isSafeInteger(bound) || bound <= 0 || bound > 0x1_0000_0000)
        {
            throw new Error(`intBelow bound ${ bound } is not a positive 32-bit integer.`);
        }
        const limit = Math.floor(0x1_0000_0000 / bound) * bound;
        for (;;)
        {
            const word = this.word();
            if (word < limit)
            {
                return word % bound;
            }
        }
    }

    /** A uniform in [0, 1) from the first 52 stream bits: exact in a double. */
    uniform52(): number
    {
        const high = this.word();
        const low = this.word() >>> 12;
        return (high * 0x10_0000 + low) / 0x10_0000_0000_0000;
    }
}

export const fairStreamOf = (serverSeed: string, clientSeed: string, nonce: number, game: string): FairStream =>
    new FairStream(serverSeed, clientSeed, nonce, game);
