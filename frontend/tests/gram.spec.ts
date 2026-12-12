import { describe, expect, it } from 'vitest';

import { coversGram, gramOf, gramPotOf, nanoOf, parseGram, rakePercent, shortGramAddress } from '../src/lib/gram.ts';
import { en, type MessageKey } from '../src/locales/en.ts';
import { fa } from '../src/locales/fa.ts';
import { TABLE_REFUSALS } from '../../backend/src/domains/table/refusals.ts';

const GRAM = 1_000_000_000n;

describe('a nanoGram amount as somebody reads it', () =>
{
    it('writes whole and fractional Gram exactly, dropping trailing zeros', () =>
    {
        expect(gramOf('0')).toBe('0');
        expect(gramOf((5n * GRAM).toString())).toBe('5');
        expect(gramOf('500000000')).toBe('0.5');
        expect(gramOf('100000000')).toBe('0.1');
        expect(gramOf('1234567890')).toBe('1.23456789');
        expect(gramOf('1')).toBe('0.000000001');
        expect(gramOf('-2500000000')).toBe('-2.5');
        expect(gramOf(2n * GRAM)).toBe('2');
    });

    it('never rounds through a float, however large the balance', () =>
    {
        // Past Number.MAX_SAFE_INTEGER nanoGram: a float would lose the tail.
        expect(gramOf('123456789123456789')).toBe('123456789.123456789');
        expect(gramOf('9007199254740993000000000')).toBe('9007199254740993');
    });

    it('is nought for anything that is not an integer string', () =>
    {
        for (const text of ['', 'ten', '1.5', '1e9', '0x10'])
        {
            expect(gramOf(text), JSON.stringify(text)).toBe('0');
        }
    });
});

describe('an amount of Gram as somebody types it', () =>
{
    it('reads whole and fractional Gram into nanoGram', () =>
    {
        expect(parseGram('1')).toBe(GRAM);
        expect(parseGram('0.5')).toBe(GRAM / 2n);
        expect(parseGram(' 0.000000001 ')).toBe(1n);
        expect(parseGram('5.25')).toBe(525n * GRAM / 100n);
    });

    it('reads the digits and the decimal mark of a Persian or Arabic keyboard', () =>
    {
        expect(parseGram('۲٫۵')).toBe(25n * GRAM / 10n);
        expect(parseGram('٣')).toBe(3n * GRAM);
    });

    it('round-trips with the figure shown for it', () =>
    {
        for (const nano of [1n, 100_000_000n, 500_000_000n, 123_456_789n, 5n * GRAM])
        {
            expect(parseGram(gramOf(nano))).toBe(nano);
        }
    });

    it('is nothing for nothing, a negative, a nought, ten places or anything else', () =>
    {
        for (const text of ['', '0', '0.0', '-1', '+1', '1.', '.5', '1e3', '0x10', 'ten', '0.0000000001', '1 2', '1,000', '1,5'])
        {
            expect(parseGram(text), JSON.stringify(text)).toBeNull();
        }
    });
});

describe('how a Gram pot divides', () =>
{
    it('takes the rake out of the pot and pays the winner the rest', () =>
    {
        // 0.5 GRAM each, two seats, 10% rake: pot 1, rake 0.1, winner 0.9.
        const pot = gramPotOf('500000000', 2, 1000);
        expect(pot.potNano).toBe(GRAM);
        expect(pot.feeNano).toBe(100_000_000n);
        expect(pot.shareNano).toBe(900_000_000n);
    });

    it('splits between a winning pair and floors like the ledger', () =>
    {
        // 0.1 each, four seats, 10%: pot 0.4, rake 0.04, each winner 0.18.
        const pot = gramPotOf('100000000', 4, 1000, 2);
        expect(pot.potNano).toBe(400_000_000n);
        expect(pot.feeNano).toBe(40_000_000n);
        expect(pot.shareNano).toBe(180_000_000n);
    });

    it('floors a rake that does not divide, never rounding the promise up', () =>
    {
        const pot = gramPotOf(333n, 3, 1000);
        expect(pot.potNano).toBe(999n);
        expect(pot.feeNano).toBe(99n);
        expect(pot.shareNano).toBe(900n);
    });
});

describe('the small Gram helpers', () =>
{
    it('says a rake as a percentage', () =>
    {
        expect(rakePercent(1000)).toBe('10');
        expect(rakePercent(250)).toBe('2.5');
        expect(rakePercent(0)).toBe('0');
        expect(rakePercent(125)).toBe('1.25');
    });

    it('knows whether a balance covers a stake', () =>
    {
        expect(coversGram('500000000', '500000000')).toBe(true);
        expect(coversGram('499999999', '500000000')).toBe(false);
        expect(coversGram(undefined, '1')).toBe(false);
        expect(coversGram('1', undefined)).toBe(false);
    });

    it('reads a wire amount and refuses the rest', () =>
    {
        expect(nanoOf('-5')).toBe(-5n);
        expect(nanoOf('1.5')).toBeNull();
        expect(nanoOf(undefined)).toBeNull();
    });

    it('shortens an address for a line of text', () =>
    {
        expect(shortGramAddress('UQAbcdefghijklmnopqrstuvwxyz0123456789abcd')).toBe('UQAbcd…abcd');
        expect(shortGramAddress('short')).toBe('short');
        expect(shortGramAddress(undefined)).toBe('');
    });
});

describe('the words for a refused Gram action', () =>
{
    it('has a sentence for every gram refusal the server can answer, in English and Persian', () =>
    {
        const words = Object.keys(TABLE_REFUSALS).filter((word) => word.startsWith('gram-'));
        expect(words.length).toBeGreaterThan(0);

        for (const word of words)
        {
            const key = `tables.refused.${ word }` as MessageKey;
            expect(en[key], `en ${ key }`).toBeTruthy();
            expect(fa[key], `fa ${ key }`).toBeTruthy();
            expect(fa[key], `fa ${ key } is translated, not the English fallback`).not.toBe(en[key]);
        }
    });
});
