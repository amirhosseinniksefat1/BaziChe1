import { mnemonicToPrivateKey, mnemonicValidate } from '@ton/crypto';
import {
    Address,
    SendMode,
    TonClient4,
    WalletContractV3R2,
    WalletContractV4,
    WalletContractV5R1,
    beginCell,
    external,
    internal,
    storeMessage
} from '@ton/ton';

import { tonApiBase } from './deposits.ts';
import { tonAddressRaw, tonApiEndpoint, type TonNetwork } from './ton-proof.ts';

/**
 * The house wallet's signing side: withdrawals leave from here.
 *
 * This is the one place the server holds a seed phrase, and it is held the way
 * the other hot keys are: from the environment, never logged, never in a
 * response, and empty means the feature is off. The derived address is checked
 * against the configured house address at boot; a mismatch - wrong seed, wrong
 * wallet version, wrong network - makes withdrawals unavailable rather than
 * sending the house's money from a wallet deposits never landed in.
 *
 * Sending is split in two on purpose. `prepare` reads the seqno, builds and
 * signs the external message, and answers its hash WITHOUT broadcasting; the
 * caller stores that hash on the withdrawal row first. `broadcast` then sends
 * the exact bytes. A crash anywhere in between leaves a row naming the one
 * message that may have reached the chain, which is what makes recovery a
 * lookup instead of a guess (see `gram-withdrawal.entity.ts`).
 */

export type HouseWalletVersion = 'v5r1' | 'v4' | 'v3r2';

export const HOUSE_WALLET_VERSIONS: readonly HouseWalletVersion[] = ['v5r1', 'v4', 'v3r2'];

export interface PreparedTransfer
{
    /** External message hash, hex: stored on the row before broadcast. */
    hash: string;
    /** The signed external message, base64 BoC, ready to broadcast as-is. */
    boc: string;
}

/**
 * What the withdrawal service needs of a sender. Injected so tests mock the
 * chain; the real one is `houseWalletSender` below.
 */
export interface GramSender
{
    /** The address this sender sends from, raw. Checked against the house address. */
    readonly address: string;
    prepare(destinationRaw: string, receiveNano: bigint, comment: string): Promise<PreparedTransfer>;
    broadcast(prepared: PreparedTransfer): Promise<void>;
    /**
     * Whether the chain holds a transaction whose incoming message is this
     * hash: true found, false definitively not there, null could not ask.
     * Recovery treats null as "still unknown", never as "did not happen".
     */
    landed(hash: string): Promise<boolean | null>;
}

interface WalletLike
{
    address: Address;
    init: { code: import('@ton/ton').Cell; data: import('@ton/ton').Cell };
    getSeqno(provider: ReturnType<TonClient4['provider']>): Promise<number>;
    createTransfer(args: {
        seqno: number;
        secretKey: Buffer;
        messages: ReturnType<typeof internal>[];
        sendMode: SendMode;
        timeout?: number;
    }): import('@ton/ton').Cell;
}

const walletOf = (version: HouseWalletVersion, network: TonNetwork, publicKey: Buffer): WalletLike =>
{
    if (version === 'v5r1')
    {
        return WalletContractV5R1.create({
            publicKey,
            walletId: {
                networkGlobalId: network === 'mainnet' ? -239 : -3,
                context: { walletVersion: 'v5r1', workchain: 0, subwalletNumber: 0 }
            }
        }) as WalletLike;
    }
    if (version === 'v4')
    {
        return WalletContractV4.create({ workchain: 0, publicKey }) as WalletLike;
    }
    return WalletContractV3R2.create({ workchain: 0, publicKey }) as WalletLike;
};

/**
 * Derives the house wallet from its seed phrase. Answers null - withdrawals
 * unavailable, one warning logged by the caller - for an empty phrase, a
 * phrase that is not a TON mnemonic, or a derived address that is not the
 * configured house wallet. The phrase itself is never returned or logged.
 */
export async function houseWalletSender(options: {
    mnemonic: string;
    version: HouseWalletVersion;
    network: TonNetwork;
    houseWallet: string;
    apiUrl: string;
    apiKey?: string;
}): Promise<GramSender | null>
{
    const words = options.mnemonic.trim().split(/\s+/).filter((word) => word !== '');
    if (words.length === 0 || options.houseWallet === '')
    {
        return null;
    }
    if (!await mnemonicValidate(words))
    {
        return null;
    }
    const keyPair = await mnemonicToPrivateKey(words);
    const wallet = walletOf(options.version, options.network, keyPair.publicKey);
    const address = wallet.address.toRawString();
    if (tonAddressRaw(options.houseWallet) !== address)
    {
        return null;
    }

    const client = new TonClient4({ endpoint: tonApiEndpoint(options.network, options.apiUrl) });
    const apiKey = options.apiKey ?? '';

    return {
        address,

        async prepare(destinationRaw, receiveNano, comment)
        {
            const provider = client.provider(wallet.address, null);
            const state = await provider.getState();
            const seqno = state.state.type === 'active' ? await wallet.getSeqno(provider) : 0;
            const transfer = wallet.createTransfer({
                seqno,
                secretKey: keyPair.secretKey,
                messages: [internal({
                    to: Address.parse(destinationRaw),
                    value: receiveNano,
                    body: comment,
                    bounce: false
                })],
                sendMode: SendMode.PAY_GAS_SEPARATELY,
                // Five minutes: long enough to broadcast and land, short enough
                // that a message recovery later proves absent stays absent -
                // past the timeout the wallet itself refuses it.
                timeout: Math.floor(Date.now() / 1000) + 300
            });
            const message = beginCell()
                .store(storeMessage(external({
                    to: wallet.address,
                    ...(seqno === 0 ? { init: wallet.init } : {}),
                    body: transfer
                })))
                .endCell();
            return { hash: message.hash().toString('hex'), boc: message.toBoc().toString('base64') };
        },

        async broadcast(prepared)
        {
            const response = await fetch(`${ tonApiBase(options.network) }/v2/blockchain/message`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...(apiKey === '' ? {} : { Authorization: `Bearer ${ apiKey }` })
                },
                body: JSON.stringify({ boc: prepared.boc }),
                signal: AbortSignal.timeout(15_000)
            });
            if (!response.ok)
            {
                throw new Error(`TonAPI answered ${ response.status } for message broadcast.`);
            }
        },

        async landed(hash)
        {
            try
            {
                const response = await fetch(
                    `${ tonApiBase(options.network) }/v2/blockchain/messages/${ encodeURIComponent(hash) }/transaction`,
                    {
                        headers: apiKey === '' ? {} : { Authorization: `Bearer ${ apiKey }` },
                        signal: AbortSignal.timeout(15_000)
                    }
                );
                if (response.status === 404)
                {
                    return false;
                }
                return response.ok ? true : null;
            }
            catch
            {
                return null;
            }
        }
    };
}
