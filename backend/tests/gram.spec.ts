import { generateKeyPairSync, sign as signBytes } from 'node:crypto';

import { WalletContractV4, WalletContractV5R1, beginCell, storeStateInit } from '@ton/ton';
import { describe, expect, it } from 'vitest';

import type { DataSource } from 'typeorm';

import { buildApp } from '../src/app.ts';
import { createGramService } from '../src/domains/gram/service.ts';
import type { ServerConfig } from '../src/env.ts';
import type { Ports } from '../src/ports.ts';
import {
    tonProofDigest,
    verifyTonProof,
    type TonProofInput
} from '../src/domains/gram/ton-proof.ts';

const DOMAIN = 'sparkling-analysis-production-ab1c8829.up.railway.app';
const NOW = 1_800_000_000;
const PAYLOAD = 'test-payload';

/** A wallet that signs as TON Connect wallets do, with a throwaway key. */
const wallet = (version: 'v4' | 'v5r1' = 'v4') =>
{
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const raw = Buffer.from((publicKey.export({ format: 'jwk' }) as { x: string }).x, 'base64url');
    const contract = version === 'v4'
        ? WalletContractV4.create({ workchain: 0, publicKey: raw })
        : WalletContractV5R1.create({ workchain: 0, publicKey: raw });
    const stateInit = beginCell()
        .store(storeStateInit({ code: contract.init.code, data: contract.init.data }))
        .endCell()
        .toBoc()
        .toString('base64');

    const proof = (over: Partial<{ domain: string; timestamp: number; payload: string; network: string }> = {}): TonProofInput =>
    {
        const domain = over.domain ?? DOMAIN;
        const timestamp = over.timestamp ?? NOW;
        const payload = over.payload ?? PAYLOAD;
        const digest = tonProofDigest({ address: contract.address.toRawString(), domain, timestamp, payload });
        return {
            address: contract.address.toRawString(),
            network: over.network ?? '-3',
            publicKey: raw.toString('hex'),
            proof: {
                timestamp,
                domain: { lengthBytes: Buffer.byteLength(domain), value: domain },
                signature: signBytes(null, digest, privateKey).toString('base64'),
                payload,
                stateInit
            }
        };
    };

    return { raw, contract, proof };
};

const noTgKey = () => Promise.reject(new Error('not wallet-tg'));
const expected = { domain: DOMAIN, network: 'testnet' as const };

describe('ton_proof verification', () =>
{
    it('accepts a v4 wallet proof signed for this domain on testnet', async () =>
    {
        const one = wallet();
        const verdict = await verifyTonProof(one.proof(), expected, noTgKey, NOW);
        expect(verdict).toEqual({
            ok: true,
            address: one.contract.address.toRawString(),
            publicKey: one.raw.toString('hex'),
            walletVersion: 'v4'
        });
    });

    it('accepts a v5r1 wallet proof', async () =>
    {
        const one = wallet('v5r1');
        const verdict = await verifyTonProof(one.proof(), expected, noTgKey, NOW);
        expect(verdict.ok && verdict.walletVersion).toBe('v5r1');
    });

    it('refuses a proof signed for another domain', async () =>
    {
        const one = wallet();
        const verdict = await verifyTonProof(one.proof({ domain: 'evil.example' }), expected, noTgKey, NOW);
        expect(verdict).toEqual({ ok: false, reason: 'wrong-domain' });
    });

    it('refuses an expired proof however valid its signature', async () =>
    {
        const one = wallet();
        const verdict = await verifyTonProof(one.proof({ timestamp: NOW - 601 }), expected, noTgKey, NOW);
        expect(verdict).toEqual({ ok: false, reason: 'stale' });
    });

    it('refuses a mainnet wallet while testnet is configured', async () =>
    {
        const one = wallet();
        const verdict = await verifyTonProof(one.proof({ network: '-239' }), expected, noTgKey, NOW);
        expect(verdict).toEqual({ ok: false, reason: 'wrong-network' });
    });

    it('refuses a tampered signature', async () =>
    {
        const one = wallet();
        const input = one.proof();
        const bytes = Buffer.from(input.proof.signature, 'base64');
        bytes[0] ^= 1;
        input.proof.signature = bytes.toString('base64');
        expect(await verifyTonProof(input, expected, noTgKey, NOW)).toEqual({ ok: false, reason: 'bad-signature' });
    });

    it('refuses claiming another wallet address with your own key', async () =>
    {
        const mine = wallet();
        const theirs = wallet();
        const input = mine.proof();
        input.address = theirs.contract.address.toRawString();
        expect(await verifyTonProof(input, expected, noTgKey, NOW)).toEqual({ ok: false, reason: 'address-mismatch' });
    });

    it('refuses a client public key that disagrees with the stateInit', async () =>
    {
        const one = wallet();
        const input = one.proof();
        input.publicKey = Buffer.alloc(32, 9).toString('hex');
        expect(await verifyTonProof(input, expected, noTgKey, NOW)).toEqual({ ok: false, reason: 'key-mismatch' });
    });

    it('refuses malformed input without throwing', async () =>
    {
        const one = wallet();
        const input = one.proof();
        input.proof.stateInit = 'not-a-cell';
        expect((await verifyTonProof(input, expected, noTgKey, NOW)).ok).toBe(false);
    });

    it('refuses a wallet contract it does not know', async () =>
    {
        // Only known standard layouts (and WalletTg, via its live getter) may name a key;
        // an unknown contract's data could put any bytes where a key is expected.
        const one = wallet();
        const { contractAddress } = await import('@ton/ton');
        const code = beginCell().storeUint(1, 8).endCell();
        const input = one.proof();
        input.proof.stateInit = beginCell()
            .store(storeStateInit({ code, data: one.contract.init.data }))
            .endCell()
            .toBoc()
            .toString('base64');
        input.address = contractAddress(0, { code, data: one.contract.init.data }).toRawString();
        expect(await verifyTonProof(input, expected, noTgKey, NOW)).toEqual({ ok: false, reason: 'unknown-wallet' });
    });
});

/** The smallest database the gram service can tell from Postgres, by statement shape. */
const fakeDb = () =>
{
    const challenges = new Map<string, { userId: string; consumed: boolean }>();
    const wallets = new Map<string, { user_id: string; address: string; wallet_version: string }>();

    const query = async (sql: string, params: unknown[] = []): Promise<unknown> =>
    {
        if (sql.includes('insert into gram_proof_challenges'))
        {
            challenges.set(String(params[0]), { userId: String(params[1]), consumed: false });
            return [];
        }
        if (sql.includes('update gram_proof_challenges'))
        {
            const held = challenges.get(String(params[0]));
            if (held === undefined || held.consumed || held.userId !== String(params[1]))
            {
                return [];
            }
            held.consumed = true;
            return [{ payload_hash: params[0] }];
        }
        if (sql.includes('insert into gram_wallets'))
        {
            const key = `${ String(params[1]) }:${ String(params[2]) }`;
            const held = wallets.get(key);
            if (held === undefined)
            {
                wallets.set(key, { user_id: String(params[0]), address: String(params[2]), wallet_version: String(params[4]) });
            }
            else if (held.user_id === String(params[0]))
            {
                held.wallet_version = String(params[4]);
            }
            return [];
        }
        if (sql.includes('from gram_wallets') && sql.includes('where network'))
        {
            const held = wallets.get(`${ String(params[0]) }:${ String(params[1]) }`);
            return held === undefined ? [] : [held];
        }
        if (sql.includes('from gram_wallets'))
        {
            return [...wallets.values()].filter((row) => row.user_id === String(params[0]));
        }
        if (sql.includes('from gram_ledger'))
        {
            return [{ balance: '0' }];
        }
        throw new Error(`unexpected query: ${ sql }`);
    };

    return { db: { query } as unknown as DataSource, wallets };
};

describe('gram wallet linking', () =>
{
    const service = () =>
    {
        const { db, wallets } = fakeDb();
        return {
            wallets,
            gram: createGramService(db, {
                origin: `https://${ DOMAIN }`,
                network: 'testnet',
                houseWallet: '',
                apiUrl: ''
            }, noTgKey)
        };
    };

    it('links a proved wallet and shows it with a zero balance', async () =>
    {
        const { gram } = service();
        const one = wallet();
        const { payload } = await gram.challenge('user-1');
        const state = await gram.link('user-1', one.proof({ payload, timestamp: Math.floor(Date.now() / 1000) }));
        expect(state.network).toBe('testnet');
        expect(state.balanceNano).toBe('0');
        expect(state.wallet?.rawAddress).toBe(one.contract.address.toRawString());
        expect(state.wallet?.address).toMatch(/^[A-Za-z0-9_-]{48}$/);
        expect(state.houseWallet).toBeUndefined();
    });

    it('refuses a replayed proof: the challenge is spent', async () =>
    {
        const { gram } = service();
        const one = wallet();
        const { payload } = await gram.challenge('user-1');
        const input = one.proof({ payload, timestamp: Math.floor(Date.now() / 1000) });
        await gram.link('user-1', input);
        await expect(gram.link('user-1', input)).rejects.toThrow(/could not be verified/);
    });

    it('refuses a challenge issued to another account', async () =>
    {
        const { gram } = service();
        const one = wallet();
        const { payload } = await gram.challenge('user-1');
        await expect(gram.link('user-2', one.proof({ payload, timestamp: Math.floor(Date.now() / 1000) })))
            .rejects.toThrow(/could not be verified/);
    });

    it('refuses linking a wallet another account already holds', async () =>
    {
        const { gram } = service();
        const one = wallet();
        const first = await gram.challenge('user-1');
        await gram.link('user-1', one.proof({ payload: first.payload, timestamp: Math.floor(Date.now() / 1000) }));
        const second = await gram.challenge('user-2');
        await expect(gram.link('user-2', one.proof({ payload: second.payload, timestamp: Math.floor(Date.now() / 1000) })))
            .rejects.toThrow(/already linked/);
    });
});

describe('tonconnect manifest', () =>
{
    it('names this deployment, its icon, and nothing else', async () =>
    {
        const silent = { info: () => undefined, warn: () => undefined, error: () => undefined, debug: () => undefined, trace: () => undefined, fatal: () => undefined, child: () => silent };
        const app = buildApp({
            db: { isInitialized: true, query: () => Promise.resolve([]) } as unknown as DataSource,
            config: { origin: `https://${ DOMAIN }` } as unknown as ServerConfig,
            log: silent as unknown as Parameters<typeof buildApp>[0]['log'],
            ports: {} as unknown as Ports
        });
        const response = await app.handle(new Request('http://local/tonconnect-manifest.json'));
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({
            url: `https://${ DOMAIN }`,
            name: 'Baziche',
            iconUrl: `https://${ DOMAIN }/apple-touch-icon.png`
        });
    });
});

describe('gram client diagnostic', () =>
{
    it('logs the stage and scrubbed error, never an address, memo or URL', () =>
    {
        const lines: { event: string; fields: Record<string, unknown>; level?: string }[] = [];
        const { db } = fakeDb();
        const gram = createGramService(db, {
            origin: `https://${ DOMAIN }`,
            network: 'testnet',
            houseWallet: '',
            apiUrl: '',
            note: (event, fields, level) => lines.push({ event, fields, level })
        }, noTgKey);
        gram.noteClientDiagnostic({
            flow: 'deposit',
            stage: 'send-failed',
            connected: true,
            chain: '-3',
            errorName: 'TonConnectError',
            errorMessage: 'refused for 0:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef '
                + 'memo baziche-ABCDEFGHJKLM via https://example.com/tonconnect-manifest.json '
                + '0QAfQNqu0GaXtSAmoEprbfjFqmouUzKz7cN6ky2vCsU9sozY'
        });
        expect(lines).toHaveLength(1);
        expect(lines[0]?.event).toBe('gram client diagnostic');
        expect(lines[0]?.level).toBe('warn');
        expect(lines[0]?.fields).toMatchObject({
            flow: 'deposit', stage: 'send-failed', connected: true, chain: '-3',
            errorName: 'TonConnectError'
        });
        const message = String(lines[0]?.fields.errorMessage);
        expect(message).toContain('[redacted]');
        expect(message).not.toContain('baziche-');
        expect(message).not.toContain('example.com');
        expect(message).not.toContain('0QAfQN');
        expect(message.length).toBeLessThanOrEqual(200);
    });

    it('says a plain stage at info with no error fields', () =>
    {
        const lines: { event: string; fields: Record<string, unknown>; level?: string }[] = [];
        const { db } = fakeDb();
        const gram = createGramService(db, {
            origin: `https://${ DOMAIN }`,
            network: 'testnet',
            houseWallet: '',
            apiUrl: '',
            note: (event, fields, level) => lines.push({ event, fields, level })
        }, noTgKey);
        gram.noteClientDiagnostic({ flow: 'deposit', stage: 'click' });
        expect(lines).toEqual([{
            event: 'gram client diagnostic',
            fields: { flow: 'deposit', stage: 'click' },
            level: 'info'
        }]);
    });
});
