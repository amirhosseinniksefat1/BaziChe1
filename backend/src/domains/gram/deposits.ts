import { tonAddressRaw, type TonNetwork } from './ton-proof.ts';

/**
 * Reading the house wallet's incoming transfers off the chain.
 *
 * The source is TonAPI's low-level blockchain transactions
 * (`GET /v2/blockchain/accounts/{account}/transactions` on tonapi.io /
 * testnet.tonapi.io), NOT its high-level events/actions: TonAPI's own docs warn that
 * actions are a display structure that can change and logic should not be built on
 * them, while a transaction's `in_msg` - source, destination, value in nano, and the
 * decoded text comment - is the chain fact itself.
 *
 * Everything crossing this boundary is treated as untrusted: amounts must be decimal
 * strings, addresses must parse, and anything malformed is dropped rather than
 * credited. A bounced message (`bounced: true`) is money on its way back to the
 * sender, and a failed transaction moved nothing the house can keep; both are
 * reported so the scanner can refuse them explicitly.
 */

export interface IncomingTransfer
{
    /** Transaction hash, hex. The ledger idempotency key is built from it. */
    hash: string;
    /** Unix seconds the transaction was created on chain. */
    utime: number;
    /** Sender, raw address. */
    source: string;
    /** Recipient, raw address. The scanner checks it is the house. */
    destination: string;
    /** NanoGram that arrived with the message. */
    valueNano: bigint;
    /** The text comment, trimmed, or '' when there is none. */
    comment: string;
    bounced: boolean;
    success: boolean;
}

/** Reads the newest incoming transfers of one account. Injected so tests mock the chain. */
export type HouseTransferReader = (houseRaw: string) => Promise<IncomingTransfer[]>;

interface TonApiMessage
{
    source?: { address?: string } | string;
    destination?: { address?: string } | string;
    value?: number | string;
    bounced?: boolean;
    decoded_op_name?: string;
    decoded_body?: { text?: string };
}

interface TonApiTransaction
{
    hash?: string;
    utime?: number;
    success?: boolean;
    in_msg?: TonApiMessage;
}

const addressOf = (value: TonApiMessage['source']): string | null =>
{
    const text = typeof value === 'string' ? value : value?.address;
    return typeof text === 'string' ? tonAddressRaw(text) : null;
};

/** One TonAPI transaction as a transfer, or null when it is not a plain incoming payment. */
export function parseTonApiTransaction(tx: TonApiTransaction): IncomingTransfer | null
{
    const msg = tx.in_msg;
    if (msg === undefined || typeof tx.hash !== 'string' || tx.hash === '' || typeof tx.utime !== 'number')
    {
        return null;
    }
    const source = addressOf(msg.source);
    const destination = addressOf(msg.destination);
    if (source === null || destination === null)
    {
        return null;
    }
    const valueText = typeof msg.value === 'number' ? String(msg.value) : msg.value;
    if (valueText === undefined || !/^[0-9]+$/.test(valueText))
    {
        return null;
    }
    return {
        hash: tx.hash,
        utime: tx.utime,
        source,
        destination,
        valueNano: BigInt(valueText),
        comment: msg.decoded_op_name === 'text_comment' && typeof msg.decoded_body?.text === 'string'
            ? msg.decoded_body.text.trim()
            : '',
        bounced: msg.bounced === true,
        success: tx.success !== false
    };
}

export const tonApiBase = (network: TonNetwork): string =>
    network === 'mainnet' ? 'https://tonapi.io' : 'https://testnet.tonapi.io';

/**
 * The live reader. An API key (from tonconsole.com) raises TonAPI's rate limits;
 * without one the public limit is low but a 15-second poll of one account fits.
 */
export function tonApiTransferReader(network: TonNetwork, apiKey: string, limit = 100): HouseTransferReader
{
    return async (houseRaw) =>
    {
        const url = `${ tonApiBase(network) }/v2/blockchain/accounts/${ encodeURIComponent(houseRaw) }/transactions?limit=${ limit }`;
        const response = await fetch(url, {
            headers: apiKey === '' ? {} : { Authorization: `Bearer ${ apiKey }` },
            signal: AbortSignal.timeout(15_000)
        });
        if (!response.ok)
        {
            throw new Error(`TonAPI answered ${ response.status } for house transactions.`);
        }
        const body = await response.json() as { transactions?: TonApiTransaction[] };
        return (body.transactions ?? [])
            .map(parseTonApiTransaction)
            .filter((one): one is IncomingTransfer => one !== null);
    };
}
