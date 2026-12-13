import { mnemonicNew, mnemonicToPrivateKey } from '@ton/crypto';
import { WalletContractV5R1 } from '@ton/ton';
import { describe, expect, it } from 'vitest';

import type { DataSource, EntityManager } from 'typeorm';

import { houseWalletSender, type GramSender } from '../src/domains/gram/house-wallet.ts';
import { createGramWithdrawals } from '../src/domains/gram/withdrawals.ts';

const HOUSE = `0:${ 'aa'.repeat(32) }`;
const LINKED = `0:${ 'bb'.repeat(32) }`;
const ME = '00000000-0000-4000-8000-000000000001';
const REQUEST = '33333333-3333-4333-8333-333333333333';

interface LedgerRow
{
    accountKey: string;
    kind: string;
    status: string;
    delta: bigint;
    key: string;
    reference: string;
    createdAt: Date;
}

interface WithdrawalRow
{
    id: string;
    user_id: string;
    amount_nano: string;
    fee_nano: string;
    destination: string;
    state: string;
    tx_hash: string | null;
    error: string | null;
    created_at: Date;
    updated_at: Date;
}

/** The smallest database the withdrawal service can tell from Postgres, by statement shape. */
const fakeDb = () =>
{
    const users = new Map<string, { minor: boolean; suspended: boolean; wallet: string | null }>();
    let ledger: LedgerRow[] = [];
    let withdrawals: WithdrawalRow[] = [];

    const balance = (id: string) => ledger
        .filter((row) => row.accountKey === `user:${ id }` && row.status === 'posted')
        .reduce((total, row) => total + row.delta, 0n);

    const query = async (sql: string, params: unknown[] = []): Promise<unknown> =>
    {
        if (sql.includes('pg_advisory_xact_lock'))
        {
            return [];
        }
        if (sql.includes('select address from gram_wallets'))
        {
            const wallet = users.get(String(params[0]))?.wallet;
            return wallet === null || wallet === undefined ? [] : [{ address: wallet }];
        }
        if (sql.includes('from users u'))
        {
            const held = users.get(String(params[0]));
            return held === undefined ? [] : [{
                is_minor: held.minor,
                is_suspended: held.suspended,
                destination: held.wallet,
                balance: balance(String(params[0])).toString()
            }];
        }
        if (sql.includes('insert into gram_withdrawals'))
        {
            if (withdrawals.some((row) => row.id === String(params[0])))
            {
                throw Object.assign(new Error('unique'), { code: '23505' });
            }
            withdrawals.push({
                id: String(params[0]), user_id: String(params[1]),
                amount_nano: String(params[3]), fee_nano: String(params[4]),
                destination: String(params[5]), state: 'pending',
                tx_hash: null, error: null, created_at: new Date(), updated_at: new Date()
            });
            return [];
        }
        if (sql.includes('insert into gram_ledger'))
        {
            for (let at = 0; at < params.length; at += 8)
            {
                const key = String(params[at + 6]);
                if (ledger.some((row) => row.key === key))
                {
                    throw Object.assign(new Error('unique'), { code: '23505' });
                }
                ledger.push({
                    accountKey: String(params[at + 2]),
                    kind: String(params[at + 4]),
                    status: 'posted',
                    delta: BigInt(String(params[at + 5])),
                    key,
                    reference: String(params[at + 7]),
                    createdAt: new Date()
                });
            }
            return [];
        }
        if (sql.includes('update gram_withdrawals set tx_hash'))
        {
            const row = withdrawals.find((one) =>
                one.id === String(params[0]) && one.state === 'pending' && one.tx_hash === null);
            if (row === undefined)
            {
                return [];
            }
            row.tx_hash = String(params[1]);
            row.updated_at = new Date();
            return [{ id: row.id }];
        }
        if (sql.includes("update gram_withdrawals set state = 'sent'"))
        {
            const row = withdrawals.find((one) => one.id === String(params[0]) && one.state === 'pending');
            if (row === undefined)
            {
                return [];
            }
            row.state = 'sent';
            row.updated_at = new Date();
            return [{ id: row.id }];
        }
        if (sql.includes("update gram_withdrawals set state = 'failed'"))
        {
            const row = withdrawals.find((one) => one.id === String(params[0]) && one.state === 'pending');
            if (row === undefined)
            {
                return [];
            }
            row.state = 'failed';
            row.error = String(params[1]);
            row.updated_at = new Date();
            return [{ id: row.id }];
        }
        if (sql.includes('from gram_withdrawals') && sql.includes("state = 'pending'"))
        {
            return withdrawals.filter((row) => row.state === 'pending').map((row) => ({ ...row }));
        }
        if (sql.includes('from gram_withdrawals') && sql.includes('where user_id'))
        {
            return withdrawals.filter((row) => row.user_id === String(params[0])).map((row) => ({ ...row }));
        }
        if (sql.includes('from gram_withdrawals'))
        {
            const row = withdrawals.find((one) => one.id === String(params[0]));
            return row === undefined ? [] : [{ ...row }];
        }
        if (sql.includes("reference like 'bonus-convert:%'"))
        {
            return ledger
                .filter((row) => row.accountKey === 'house:bonus' && row.kind === 'adjustment'
                    && row.reference.startsWith('bonus-convert:'))
                .map((row) => ({ reference: row.reference }));
        }
        if (sql.includes('as granted_total'))
        {
            const rows = ledger.filter((row) => row.status === 'posted'
                && (row.accountKey === String(params[1]) || row.accountKey === String(params[2])));
            const total = (account: string, kind: string, sign: 1n | -1n) => rows
                .filter((row) => row.accountKey === account && row.kind === kind
                    && (sign > 0n ? row.delta > 0n : row.delta < 0n))
                .reduce((sum, row) => sum + (sign > 0n ? row.delta : -row.delta), 0n)
                .toString();
            return [{
                granted_total: total(String(params[2]), 'bonus', 1n),
                staked_total: total(String(params[2]), 'bet', -1n),
                refunded_total: total(String(params[2]), 'refund', 1n),
                bonus_balance: rows
                    .filter((row) => row.accountKey === String(params[2]))
                    .reduce((sum, row) => sum + row.delta, 0n)
                    .toString(),
                deposited_total: total(String(params[1]), 'deposit', 1n),
                open_bonus_bet: false
            }];
        }
        if (sql.includes('from gram_ledger') && sql.includes('sum(delta_nano)'))
        {
            return [{ balance: balance(String(params[1]).replace('user:', '')).toString() }];
        }
        if (sql.includes('from gram_ledger'))
        {
            return ledger
                .filter((row) => (row.accountKey === String(params[1]) || row.accountKey === String(params[2]))
                    && (!sql.includes("kind <> 'withdrawal'") || row.kind !== 'withdrawal'))
                .map((row) => ({
                    kind: row.kind,
                    bonus: row.accountKey === String(params[2]),
                    delta_nano: row.delta.toString(),
                    status: row.status,
                    reference: row.reference,
                    created_at: row.createdAt
                }))
                .reverse();
        }
        throw new Error(`unexpected query: ${ sql }`);
    };

    const db = {
        query,
        transaction: async <T>(work: (tx: EntityManager) => Promise<T>): Promise<T> =>
        {
            const snapshot = structuredClone({ ledger, withdrawals });
            try
            {
                return await work({ query } as unknown as EntityManager);
            }
            catch (error)
            {
                ledger = snapshot.ledger;
                withdrawals = snapshot.withdrawals;
                throw error;
            }
        }
    } as unknown as DataSource;

    return {
        db,
        balance,
        get ledger() { return ledger; },
        get withdrawals() { return withdrawals; },
        seed(nano: bigint, over: Partial<{ minor: boolean; suspended: boolean; wallet: string | null }> = {})
        {
            users.set(ME, { minor: false, suspended: false, wallet: LINKED, ...over });
            if (nano !== 0n)
            {
                ledger.push({
                    accountKey: `user:${ ME }`, kind: 'deposit', status: 'posted',
                    delta: nano, key: 'seed', reference: 'seed', createdAt: new Date()
                });
            }
        },
        seedRow(accountKey: string, kind: string, delta: bigint, status = 'posted')
        {
            ledger.push({
                accountKey, kind, status, delta,
                key: `seed-row:${ ledger.length }`, reference: 'seed', createdAt: new Date()
            });
        }
    };
};

const mockSender = (over: Partial<GramSender> = {}) =>
{
    const calls: { destination: string; receive: bigint; comment: string }[] = [];
    let broadcasts = 0;
    const sender: GramSender = {
        address: HOUSE,
        prepare: async (destination, receive, comment) =>
        {
            calls.push({ destination, receive, comment });
            return { hash: 'ab'.repeat(32), boc: 'boc' };
        },
        broadcast: async () =>
        {
            broadcasts += 1;
        },
        landed: async () => true,
        ...over
    };
    return { sender, calls, broadcasts: () => broadcasts };
};

const setup = (sender: GramSender | null) =>
{
    const fake = fakeDb();
    const withdrawals = createGramWithdrawals(fake.db, {
        network: 'testnet',
        minNano: 100_000_000n,
        feeNano: 10_000_000n,
        sender: async () => sender
    });
    return { fake, withdrawals };
};

const codeOf = async (work: Promise<unknown>): Promise<string> =>
{
    try
    {
        await work;
        return 'ok';
    }
    catch (error)
    {
        return (error as { code?: string }).code ?? 'error';
    }
};

describe('gram withdrawals', () =>
{
    it('debits once, sends amount minus fee to the linked wallet, and marks sent', async () =>
    {
        const { sender, calls, broadcasts } = mockSender();
        const { fake, withdrawals } = setup(sender);
        fake.seed(1_000_000_000n);

        const info = await withdrawals.withdrawInfo(ME);
        expect(info).toMatchObject({ available: true, minNano: '100000000', feeNano: '10000000', balanceNano: '1000000000' });
        expect(info.destination?.rawAddress).toBe(LINKED);

        const done = await withdrawals.withdraw(ME, { amountNano: '500000000', requestId: REQUEST });
        expect(done).toMatchObject({
            id: REQUEST, state: 'sent', amountNano: '500000000',
            feeNano: '10000000', receiveNano: '490000000', destinationRaw: LINKED
        });
        expect(done.txHash).toBe('ab'.repeat(32));
        expect(calls).toEqual([{ destination: LINKED, receive: 490_000_000n, comment: 'baziche-withdrawal' }]);
        expect(broadcasts()).toBe(1);
        expect(fake.balance(ME)).toBe(500_000_000n);
        const pair = fake.ledger.filter((row) => row.kind === 'withdrawal');
        expect(pair.map((row) => [row.accountKey, row.delta])).toEqual([
            [`user:${ ME }`, -500_000_000n],
            ['house', 500_000_000n]
        ]);
    });

    it('answers a repeated request id with the same withdrawal, debiting once', async () =>
    {
        const { sender, calls } = mockSender();
        const { fake, withdrawals } = setup(sender);
        fake.seed(1_000_000_000n);

        await withdrawals.withdraw(ME, { amountNano: '500000000', requestId: REQUEST });
        const again = await withdrawals.withdraw(ME, { amountNano: '900000000', requestId: REQUEST });
        expect(again).toMatchObject({ state: 'sent', amountNano: '500000000' });
        expect(fake.balance(ME)).toBe(500_000_000n);
        expect(calls).toHaveLength(1);
    });

    it('reverses the debit when preparing the send fails', async () =>
    {
        const { sender } = mockSender({ prepare: async () => { throw new Error('no seqno'); } });
        const { fake, withdrawals } = setup(sender);
        fake.seed(1_000_000_000n);

        const done = await withdrawals.withdraw(ME, { amountNano: '500000000', requestId: REQUEST });
        expect(done).toMatchObject({ state: 'failed', error: 'prepare-failed' });
        expect(fake.balance(ME)).toBe(1_000_000_000n);
    });

    it('leaves an unconfirmed broadcast pending and debited, then recovery marks it sent', async () =>
    {
        const { sender } = mockSender({
            broadcast: async () => { throw new Error('connection lost'); },
            landed: async () => true
        });
        const { fake, withdrawals } = setup(sender);
        fake.seed(1_000_000_000n);

        const done = await withdrawals.withdraw(ME, { amountNano: '500000000', requestId: REQUEST });
        expect(done.state).toBe('pending');
        expect(fake.balance(ME)).toBe(500_000_000n);

        expect(await withdrawals.sweep()).toEqual({ sent: 1, failed: 0, pending: 0 });
        expect(fake.withdrawals[0].state).toBe('sent');
        expect(fake.balance(ME)).toBe(500_000_000n);
    });

    it('reverses only when the stored message is provably absent past its window', async () =>
    {
        const { sender } = mockSender({
            broadcast: async () => { throw new Error('connection lost'); },
            landed: async () => false
        });
        const { fake, withdrawals } = setup(sender);
        fake.seed(1_000_000_000n);
        await withdrawals.withdraw(ME, { amountNano: '500000000', requestId: REQUEST });

        // Young: absence might be indexing lag, so nothing is reversed yet.
        expect(await withdrawals.sweep()).toEqual({ sent: 0, failed: 0, pending: 1 });
        expect(fake.balance(ME)).toBe(500_000_000n);

        fake.withdrawals[0].updated_at = new Date(Date.now() - 11 * 60 * 1000);
        expect(await withdrawals.sweep()).toEqual({ sent: 0, failed: 1, pending: 0 });
        expect(fake.withdrawals[0]).toMatchObject({ state: 'failed', error: 'not-landed' });
        expect(fake.balance(ME)).toBe(1_000_000_000n);
    });

    it('sends a pending withdrawal that never broadcast, as after a crash', async () =>
    {
        const { sender, calls } = mockSender();
        const { fake, withdrawals } = setup(sender);
        fake.seed(1_000_000_000n);
        fake.withdrawals.push({
            id: REQUEST, user_id: ME, amount_nano: '500000000', fee_nano: '10000000',
            destination: LINKED, state: 'pending', tx_hash: null, error: null,
            created_at: new Date(), updated_at: new Date()
        });

        expect(await withdrawals.sweep()).toEqual({ sent: 1, failed: 0, pending: 0 });
        expect(calls).toHaveLength(1);
    });

    it('refuses below the minimum, beyond the balance, and without a linked wallet', async () =>
    {
        const { sender } = mockSender();
        const { fake, withdrawals } = setup(sender);
        fake.seed(300_000_000n);
        expect(await codeOf(withdrawals.withdraw(ME, { amountNano: '50000000', requestId: REQUEST })))
            .toBe('gram-withdraw-min');
        expect(await codeOf(withdrawals.withdraw(ME, { amountNano: '500000000', requestId: REQUEST })))
            .toBe('gram-funds');
        expect(fake.withdrawals).toHaveLength(0);

        const unlinked = setup(sender);
        unlinked.fake.seed(1_000_000_000n, { wallet: null });
        expect(await codeOf(unlinked.withdrawals.withdraw(ME, { amountNano: '500000000', requestId: REQUEST })))
            .toBe('gram-ineligible');
    });

    it('is unavailable while no sender is configured, and debits nothing', async () =>
    {
        const { fake, withdrawals } = setup(null);
        fake.seed(1_000_000_000n);
        expect((await withdrawals.withdrawInfo(ME)).available).toBe(false);
        expect(await codeOf(withdrawals.withdraw(ME, { amountNano: '500000000', requestId: REQUEST })))
            .toBe('gram-withdraw-off');
        expect(fake.balance(ME)).toBe(1_000_000_000n);
        expect(fake.withdrawals).toHaveLength(0);
    });

    it('shows each withdrawal once in history, as its record with state', async () =>
    {
        const { sender } = mockSender();
        const { fake, withdrawals } = setup(sender);
        fake.seed(1_000_000_000n);
        await withdrawals.withdraw(ME, { amountNano: '500000000', requestId: REQUEST });

        const history = await withdrawals.history(ME);
        // The debit ledger row is not listed again beside the record: the
        // seed deposit is the only entry, the withdrawal appears once.
        expect(history.entries).toHaveLength(1);
        expect(history.entries[0]).toMatchObject({ kind: 'deposit', deltaNano: '1000000000', status: 'posted' });
        expect(history.withdrawals).toHaveLength(1);
        expect(history.withdrawals[0]).toMatchObject({ id: REQUEST, state: 'sent', amountNano: '500000000' });
    });
});

describe('the house wallet sender', () =>
{
    it('derives the configured wallet from a throwaway mnemonic, and refuses a mismatch', async () =>
    {
        const mnemonic = await mnemonicNew(24);
        const keyPair = await mnemonicToPrivateKey(mnemonic);
        const wallet = WalletContractV5R1.create({
            publicKey: keyPair.publicKey,
            walletId: {
                networkGlobalId: -3,
                context: { walletVersion: 'v5r1', workchain: 0, subwalletNumber: 0 }
            }
        });
        const base = {
            mnemonic: mnemonic.join(' '),
            version: 'v5r1' as const,
            network: 'testnet' as const,
            apiUrl: ''
        };

        const sender = await houseWalletSender({ ...base, houseWallet: wallet.address.toRawString() });
        expect(sender?.address).toBe(wallet.address.toRawString());

        expect(await houseWalletSender({ ...base, houseWallet: HOUSE })).toBeNull();
        expect(await houseWalletSender({ ...base, mnemonic: '', houseWallet: wallet.address.toRawString() })).toBeNull();
        expect(await houseWalletSender({ ...base, mnemonic: 'not a mnemonic at all', houseWallet: HOUSE })).toBeNull();
    });
});

describe('gram bonus withdrawal gate', () =>
{
    it('refuses withdrawal of bonus winnings until a real deposit lands, then allows it', async () =>
    {
        const { sender } = mockSender();
        const { fake, withdrawals } = setup(sender);
        fake.seed(0n);
        // Welcome bonus granted, then real winnings from beating real stakes.
        fake.seedRow(`bonus:${ ME }`, 'bonus', 2_000_000_000n);
        fake.seedRow(`bonus:${ ME }`, 'bet', -6_000_000_000n);
        fake.seedRow(`user:${ ME }`, 'payout', 500_000_000n);

        const info = await withdrawals.withdrawInfo(ME);
        expect(info.depositRequired).toBe(true);
        expect(info.depositGateNano).toBe('1000000000');
        expect(info.wageringRemainingNano).toBe('0');
        expect(await codeOf(withdrawals.withdraw(ME, { amountNano: '500000000', requestId: REQUEST })))
            .toBe('gram-deposit-first');
        expect(fake.withdrawals).toHaveLength(0);
        expect(fake.balance(ME)).toBe(500_000_000n);

        // A pending deposit does not lift the gate, nor does 0.6 GRAM alone:
        // posted real deposits must total 1 GRAM.
        fake.seedRow(`user:${ ME }`, 'deposit', 1_000_000_000n, 'pending');
        expect((await withdrawals.withdrawInfo(ME)).depositRequired).toBe(true);
        fake.seedRow(`user:${ ME }`, 'deposit', 600_000_000n);
        expect((await withdrawals.withdrawInfo(ME)).depositRequired).toBe(true);
        fake.seedRow(`user:${ ME }`, 'deposit', 400_000_000n);
        expect((await withdrawals.withdrawInfo(ME)).depositRequired).toBe(false);

        const done = await withdrawals.withdraw(ME, { amountNano: '500000000', requestId: REQUEST });
        expect(done.state).toBe('sent');
        expect(fake.balance(ME)).toBe(1_000_000_000n);
    });

    it('never lets a withdrawal touch unconverted bonus beyond the real balance', async () =>
    {
        const { sender } = mockSender();
        const { fake, withdrawals } = setup(sender);
        fake.seed(1_000_000_000n);
        fake.seedRow(`bonus:${ ME }`, 'bonus', 2_000_000_000n);
        fake.seedRow(`bonus:${ ME }`, 'bet', -6_000_000_000n);
        // Deposit already made and wagering complete; balance is 1 real + 2 bonus.
        expect(await codeOf(withdrawals.withdraw(ME, { amountNano: '2000000000', requestId: REQUEST })))
            .toBe('gram-funds');
        const done = await withdrawals.withdraw(ME, { amountNano: '1000000000', requestId: REQUEST });
        expect(done.state).toBe('sent');
        expect(fake.balance(ME)).toBe(0n);
    });

    it('blocks withdrawal until bonus stakes wagered reach 3x bonus granted', async () =>
    {
        const { sender } = mockSender();
        const { fake, withdrawals } = setup(sender);
        fake.seed(1_000_000_000n);
        fake.seedRow(`bonus:${ ME }`, 'bonus', 2_000_000_000n);
        fake.seedRow(`user:${ ME }`, 'payout', 500_000_000n);
        // Wagered 2 GRAM of bonus stakes, but 0.5 came back as a draw refund:
        // only 1.5 counts toward the 6 required.
        fake.seedRow(`bonus:${ ME }`, 'bet', -2_000_000_000n);
        fake.seedRow(`bonus:${ ME }`, 'refund', 500_000_000n);

        const info = await withdrawals.withdrawInfo(ME);
        expect(info.depositRequired).toBe(false);
        expect(info.wageredNano).toBe('1500000000');
        expect(info.wageringRequiredNano).toBe('6000000000');
        expect(info.wageringRemainingNano).toBe('4500000000');
        expect(await codeOf(withdrawals.withdraw(ME, { amountNano: '500000000', requestId: REQUEST })))
            .toBe('gram-wagering');
        expect(fake.withdrawals).toHaveLength(0);

        // An admin bonus grant raises the requirement by 3x the grant.
        fake.seedRow(`bonus:${ ME }`, 'bonus', 1_000_000_000n);
        expect((await withdrawals.withdrawInfo(ME)).wageringRequiredNano).toBe('9000000000');

        fake.seedRow(`bonus:${ ME }`, 'bet', -7_500_000_000n);
        const doneInfo = await withdrawals.withdrawInfo(ME);
        expect(doneInfo.wageredNano).toBe('9000000000');
        expect(doneInfo.wageringRemainingNano).toBe('0');
        const done = await withdrawals.withdraw(ME, { amountNano: '500000000', requestId: REQUEST });
        expect(done.state).toBe('sent');
    });

    it('shows the bonus grant in history, tagged as bonus', async () =>
    {
        const { sender } = mockSender();
        const { fake, withdrawals } = setup(sender);
        fake.seed(500_000_000n);
        fake.seedRow(`bonus:${ ME }`, 'bonus', 2_000_000_000n);
        const history = await withdrawals.history(ME);
        expect(history.entries).toContainEqual(expect.objectContaining({
            kind: 'bonus', bonus: true, deltaNano: '2000000000'
        }));
        expect(history.entries).toContainEqual(expect.objectContaining({
            kind: 'deposit', bonus: false, deltaNano: '500000000'
        }));
    });
});

describe('gram bonus conversion on withdrawal', () =>
{
    it('converts the remaining bonus, shows it in history, and withdraws against it', async () =>
    {
        const { sender } = mockSender();
        const { fake, withdrawals } = setup(sender);
        fake.seed(1_000_000_000n);
        fake.seedRow(`bonus:${ ME }`, 'bonus', 2_000_000_000n);
        fake.seedRow(`bonus:${ ME }`, 'bet', -6_000_000_000n);
        fake.seedRow(`bonus:${ ME }`, 'payout', 6_000_000_000n);

        const info = await withdrawals.withdrawInfo(ME);
        expect(info.balanceNano).toBe('3000000000');
        expect(info.depositRequired).toBe(false);
        expect(info.wageringRequiredNano).toBe('0');
        expect(info.wageringRemainingNano).toBe('0');

        const history = await withdrawals.history(ME);
        expect(history.entries).toContainEqual(expect.objectContaining({
            kind: 'bonus-convert', bonus: false, deltaNano: '2000000000'
        }));
        expect(history.entries).toContainEqual(expect.objectContaining({
            kind: 'bonus-convert', bonus: true, deltaNano: '-2000000000'
        }));

        const done = await withdrawals.withdraw(ME, { amountNano: '3000000000', requestId: REQUEST });
        expect(done.state).toBe('sent');
        expect(fake.balance(ME)).toBe(0n);
    });
});
