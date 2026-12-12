import { createHash, createPublicKey, verify as verifySignature } from 'node:crypto';

import { Address, Cell, TonClient4, contractAddress, loadStateInit } from '@ton/ton';

/**
 * TON Connect `ton_proof`, verified the way TON documents it
 * (https://docs.ton.org/applications/ton-connect/how-to/ton-proof).
 *
 * The wallet signs, with the account's Ed25519 key,
 * `sha256(0xffff ++ "ton-connect" ++ sha256(message))` where message is
 * `"ton-proof-item-v2/" ++ address(workchain i32 BE ++ hash) ++
 * domain(length u32 LE ++ utf8) ++ timestamp(u64 LE) ++ payload`.
 *
 * A signature alone proves nothing about WHICH address it belongs to: anybody can sign with
 * their own key and claim somebody else's address. So the public key is never taken from the
 * client's word. It is read out of the wallet's `walletStateInit` - whose derived address
 * must equal the connected address, and whose code hash must be a known standard wallet
 * whose data layout is known - or, for Telegram's WalletTg trampoline, from the live
 * account's `get_public_key()` after the active code is checked to be that trampoline,
 * exactly as the docs require. A client-supplied `publicKey`, when present, must agree.
 */

export type TonNetwork = 'testnet' | 'mainnet';

/** TON Connect chain ids (`CHAIN` in @tonconnect/protocol): mainnet -239, testnet -3. */
export const TON_CHAIN_ID: Record<TonNetwork, string> = { mainnet: '-239', testnet: '-3' };

/** Ten minutes, as the docs suggest: a proof older than this is refused however valid. */
export const TON_PROOF_MAX_AGE_SECONDS = 10 * 60;

const FUTURE_SKEW_SECONDS = 60;

/**
 * Standard wallet code hashes and where the public key sits in their data cell, as
 * (bits to skip before the 256-bit key). Derived from the wallet contracts @ton/ton ships:
 * v1/v2 data is seqno+key, v3 adds wallet_id, v4 adds wallet_id and a plugins dictionary
 * bit after the key, v5r1 prefixes a signature-allowed bit. Wallet v5 beta is deliberately
 * absent: a beta layout is not something to bind money to.
 */
const WALLET_LAYOUTS: Record<string, { version: string; skipBits: number }> = {
    a0cfc2c48aee16a271f2cfc0b7382d81756cecb1017d077faaab3bb602f6868c: { version: 'v1r1', skipBits: 32 },
    d4902fcc9fad74698fa8e353220a68da0dcf72e32bcb2eb9ee04217c17d3062c: { version: 'v1r2', skipBits: 32 },
    '587cc789eff1c84f46ec3797e45fc809a14ff5ae24f1e0c7a6a99cc9dc9061ff': { version: 'v1r3', skipBits: 32 },
    '5c9a5e68c108e18721a07c42f9956bfb39ad77ec6d624b60c576ec88eee65329': { version: 'v2r1', skipBits: 32 },
    fe9530d3243853083ef2ef0b4c2908c0abf6fa1c31ea243aacaa5bf8c7d753f1: { version: 'v2r2', skipBits: 32 },
    b61041a58a7980b946e8fb9e198e3c904d24799ffa36574ea4251c41a566f581: { version: 'v3r1', skipBits: 64 },
    '84dafa449f98a6987789ba232358072bc0f76dc4524002a5d0918b9a75d2d599': { version: 'v3r2', skipBits: 64 },
    feb5ff6820e2ff0d9483e7e0d62c817d846789fb4ae580c878866d959dabd5c0: { version: 'v4', skipBits: 64 },
    '20834b7b72b112147e1b2fb457b84e74d1a30f04f737d4f62a668e9552d2b72f': { version: 'v5r1', skipBits: 65 }
};

/** Telegram Wallet's trampoline code hash (docs.ton.org, WalletTg code and storage). */
export const WALLET_TG_TRAMPOLINE_HASH = '9149ae51c1e4689710cebf7830297b16acfbadb363a920a537893e7ffeeca768';

export interface TonProofInput
{
    /** Raw address `<workchain>:<hex>`, as the SDK's account carries it. */
    address: string;
    /** Chain id the wallet connected on: '-239' or '-3'. */
    network: string;
    publicKey?: string | undefined;
    proof: {
        timestamp: number;
        domain: { lengthBytes: number; value: string };
        signature: string;
        payload: string;
        stateInit: string;
    };
}

export type TonProofVerdict =
    | { ok: true; address: string; publicKey: string; walletVersion: string }
    | { ok: false; reason: 'malformed' | 'wrong-network' | 'wrong-domain' | 'stale' | 'unknown-wallet' | 'address-mismatch' | 'key-mismatch' | 'bad-signature' | 'unreachable' };

/** How a WalletTg signing key is read from the live account. Injected so tests need no chain. */
export type WalletTgKeyReader = (address: Address) => Promise<Buffer>;

/** The public TON API v4 endpoints, one per network; TON_API_URL overrides. */
export const tonApiEndpoint = (network: TonNetwork, override: string): string =>
    override !== '' ? override : network === 'mainnet' ? 'https://mainnet-v4.tonhubapi.com' : 'https://testnet-v4.tonhubapi.com';

/**
 * Reads WalletTg's current signing key the documented way: the live account must be active,
 * its code must be the trampoline, and only then is `get_public_key()` believed. A key
 * getter alone does not establish that the account is WalletTg.
 */
export const walletTgKeyReader = (endpoint: string): WalletTgKeyReader => async (address) =>
{
    const client = new TonClient4({ endpoint });
    const provider = client.provider(address, null);
    const account = await provider.getState();

    if (account.state.type !== 'active' || !account.state.code)
    {
        throw new Error('WalletTg account is not active');
    }

    const code = Cell.fromBoc(account.state.code);
    if (code.length !== 1 || code[0].hash().toString('hex') !== WALLET_TG_TRAMPOLINE_HASH)
    {
        throw new Error('Active code is not the WalletTg trampoline');
    }

    const { stack } = await provider.get('get_public_key', []);
    const value = stack.readBigNumber();
    if (value < 0n || value >= (1n << 256n))
    {
        throw new Error('Invalid public key getter result');
    }

    return Buffer.from(value.toString(16).padStart(64, '0'), 'hex');
};

/** Parses any TON address spelling to its raw form, or null. */
export function tonAddressRaw(text: string): string | null
{
    try
    {
        return Address.parse(text.trim()).toRawString();
    }
    catch
    {
        return null;
    }
}

/** The friendly, non-bounceable spelling a person is shown, flagged testnet where it is. */
export function tonAddressFriendly(raw: string, network: TonNetwork): string
{
    return Address.parse(raw).toString({ bounceable: false, testOnly: network === 'testnet' });
}

const sha256 = (data: Buffer): Buffer => createHash('sha256').update(data).digest();

/** The exact digest a wallet signs for a ton_proof. Exported for tests that sign as a wallet. */
export function tonProofDigest(input: { address: string; domain: string; timestamp: number; payload: string }): Buffer
{
    const address = Address.parse(input.address);
    const workchain = Buffer.alloc(4);
    workchain.writeInt32BE(address.workChain);
    const domainBytes = Buffer.from(input.domain, 'utf8');
    const domainLength = Buffer.alloc(4);
    domainLength.writeUInt32LE(domainBytes.length);
    const timestamp = Buffer.alloc(8);
    timestamp.writeBigUInt64LE(BigInt(input.timestamp));

    const message = Buffer.concat([
        Buffer.from('ton-proof-item-v2/', 'utf8'),
        workchain,
        address.hash,
        domainLength,
        domainBytes,
        timestamp,
        Buffer.from(input.payload, 'utf8')
    ]);

    return sha256(Buffer.concat([Buffer.from([0xff, 0xff]), Buffer.from('ton-connect', 'utf8'), sha256(message)]));
}

const ed25519Verify = (publicKey: Buffer, digest: Buffer, signature: Buffer): boolean =>
{
    try
    {
        // The SPKI prefix that wraps a raw Ed25519 public key for node's verifier.
        const key = createPublicKey({
            key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), publicKey]),
            format: 'der',
            type: 'spki'
        });
        return verifySignature(null, digest, key, signature);
    }
    catch
    {
        return false;
    }
};

/**
 * Verifies one ton_proof against the domain this server is configured as and the network it
 * accepts. Total over client input: every refusal is a value with a reason for the log, and
 * the caller answers all of them with one generic message.
 */
export async function verifyTonProof(
    input: TonProofInput,
    expected: { domain: string; network: TonNetwork },
    readWalletTgKey: WalletTgKeyReader,
    nowSeconds: number = Math.floor(Date.now() / 1000)
): Promise<TonProofVerdict>
{
    if (input.network !== TON_CHAIN_ID[expected.network])
    {
        return { ok: false, reason: 'wrong-network' };
    }

    const { proof } = input;
    if (proof.domain.value !== expected.domain
        || proof.domain.lengthBytes !== Buffer.byteLength(expected.domain, 'utf8'))
    {
        return { ok: false, reason: 'wrong-domain' };
    }

    if (!Number.isInteger(proof.timestamp)
        || nowSeconds - proof.timestamp > TON_PROOF_MAX_AGE_SECONDS
        || proof.timestamp - nowSeconds > FUTURE_SKEW_SECONDS)
    {
        return { ok: false, reason: 'stale' };
    }

    let address: Address;
    let stateInit;
    try
    {
        address = Address.parse(input.address);
        const cells = Cell.fromBase64(proof.stateInit);
        stateInit = loadStateInit(cells.beginParse());
    }
    catch
    {
        return { ok: false, reason: 'malformed' };
    }

    if (!stateInit.code || !stateInit.data)
    {
        return { ok: false, reason: 'malformed' };
    }

    // The stateInit must BE this address, or the key read from it belongs to somebody else.
    const derived = contractAddress(address.workChain, { code: stateInit.code, data: stateInit.data });
    if (!derived.equals(address))
    {
        return { ok: false, reason: 'address-mismatch' };
    }

    const codeHash = stateInit.code.hash().toString('hex');
    let publicKey: Buffer;
    let walletVersion: string;

    if (codeHash === WALLET_TG_TRAMPOLINE_HASH)
    {
        walletVersion = 'wallet-tg';
        try
        {
            publicKey = await readWalletTgKey(address);
        }
        catch
        {
            return { ok: false, reason: 'unreachable' };
        }
    }
    else
    {
        const layout = WALLET_LAYOUTS[codeHash];
        if (layout === undefined)
        {
            return { ok: false, reason: 'unknown-wallet' };
        }
        walletVersion = layout.version;
        try
        {
            const slice = stateInit.data.beginParse();
            slice.skip(layout.skipBits);
            publicKey = slice.loadBuffer(32);
        }
        catch
        {
            return { ok: false, reason: 'malformed' };
        }
    }

    if (input.publicKey !== undefined
        && input.publicKey.toLowerCase() !== publicKey.toString('hex'))
    {
        return { ok: false, reason: 'key-mismatch' };
    }

    const signature = Buffer.from(proof.signature, 'base64');
    if (signature.length !== 64)
    {
        return { ok: false, reason: 'malformed' };
    }

    const digest = tonProofDigest({
        address: address.toRawString(),
        domain: proof.domain.value,
        timestamp: proof.timestamp,
        payload: proof.payload
    });

    if (!ed25519Verify(publicKey, digest, signature))
    {
        return { ok: false, reason: 'bad-signature' };
    }

    return { ok: true, address: address.toRawString(), publicKey: publicKey.toString('hex'), walletVersion };
}
