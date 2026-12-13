import { gramOf } from './gram.ts';
import { ApiError } from '../api.ts';
import { isStaffRefusal } from '../../../backend/src/domains/admin/refusals.ts';
import { STAFF_ROLES, type ReportStatus, type StaffRole } from '../../../backend/src/domains/admin/roles.ts';
import type { InviteFlag } from '../../../backend/src/domains/invite/policy.ts';
import { SHOP_COLLECTIONS } from '../../../backend/src/domains/shop/catalogue.ts';
import { normalizeName } from '../../../backend/src/lib/naming.ts';
import type { StaffLog } from '../../../backend/src/schemas.ts';
import { GAMES } from '../data/games.ts';
import type { MessageKey } from '../locales/en.ts';
import type { LocaleApi } from '../stores/locale.store.ts';
import { nuraOf } from './nura.ts';
import { collectionName, itemName } from './shop.ts';
import { shortAddress } from './wallet.ts';

export type LogRow = StaffLog['rows'][number];

export const ROLE_WORDS: Record<StaffRole, MessageKey> = {
    owner: 'admin.role.owner',
    'co-owner': 'admin.role.co-owner',
    admin: 'admin.role.admin',
    moderator: 'admin.role.moderator'
};

/** What a counted invite's flag says it saw. */
export const FLAG_WORDS: Record<InviteFlag, MessageKey> = {
    quick: 'admin.reward.flag.quick',
    ring: 'admin.reward.flag.ring',
    many: 'admin.reward.flag.many'
};

export const ROLE_IN: Record<StaffRole, MessageKey> = {
    owner: 'admin.role.in.owner',
    'co-owner': 'admin.role.in.co-owner',
    admin: 'admin.role.in.admin',
    moderator: 'admin.role.in.moderator'
};

export const CATEGORY_WORDS: Readonly<Record<string, MessageKey>> = {
    harassment: 'report.category.harassment',
    spam: 'report.category.spam',
    cheating: 'report.category.cheating',
    inappropriate: 'report.category.inappropriate',
    other: 'report.category.other'
};

export const STATUS_WORDS: Record<ReportStatus, MessageKey> = {
    received: 'admin.person.report.status.received',
    reviewed: 'admin.person.report.status.reviewed',
    actioned: 'admin.person.report.status.actioned'
};

export const TERM_WORDS: Readonly<Record<string, MessageKey>> = {
    1: 'admin.suspend.term.1',
    7: 'admin.suspend.term.7',
    30: 'admin.suspend.term.30'
};

export const NOTICE_TERMS: Readonly<Record<string, MessageKey>> = {
    1: 'admin.notice.term.1',
    6: 'admin.notice.term.6',
    24: 'admin.notice.term.24',
    72: 'admin.notice.term.72',
    168: 'admin.notice.term.168'
};

const CLEAR_LINES: Readonly<Record<string, MessageKey>> = {
    picture: 'admin.log.line.clear.picture',
    name: 'admin.log.line.clear.name',
    bio: 'admin.log.line.clear.bio'
};

const CHECK_LINES: Readonly<Record<string, MessageKey>> = {
    escrow: 'admin.log.line.check.escrow',
    order: 'admin.log.line.check.order',
    donation: 'admin.log.line.check.donation',
    market: 'admin.log.line.check.market',
    position: 'admin.log.line.check.position',
    contract: 'admin.log.line.check.contract'
};

const SALE_TERMS: Readonly<Record<string, MessageKey>> = {
    1: 'admin.shop.term.1',
    6: 'admin.shop.term.6',
    24: 'admin.shop.term.24',
    72: 'admin.shop.term.72',
    168: 'admin.shop.term.168',
    336: 'admin.shop.term.336',
    720: 'admin.shop.term.720'
};

const SHELF_LINES: Readonly<Record<string, MessageKey>> = {
    'on-sale': 'admin.log.line.shop.on-sale',
    hidden: 'admin.log.line.shop.hidden',
    retired: 'admin.log.line.shop.retired'
};

const CAMPAIGN_LINES: Readonly<Record<string, MessageKey>> = {
    draft: 'admin.log.line.invite.draft',
    changed: 'admin.log.line.invite.changed',
    active: 'admin.log.line.invite.active',
    paused: 'admin.log.line.invite.paused',
    ended: 'admin.log.line.invite.ended'
};

const REWARD_LINES: Readonly<Record<string, MessageKey>> = {
    given: 'admin.log.line.invite.given',
    refused: 'admin.log.line.invite.refused',
    taken: 'admin.log.line.invite.taken'
};

const isRole = (value: string | undefined): value is StaffRole => STAFF_ROLES.some((role) => role === value);

export const foldHandle = (typed: string) => normalizeName(typed.trim().replace(/^@/, ''));

export const whyStaffRefused = (error: unknown) => (error instanceof ApiError && isStaffRefusal(error.code) ? `admin.refused.${ error.code }` as const : 'common.actionFailed');

const SLOT = /(\{[a-z]+\})/;

const slotOf = (part: string) => /^\{([a-z]+)\}$/.exec(part)?.[1] ?? null;

export function handleParts(said: string, handles: Readonly<Record<string, string>>)
{
    return said
        .split(SLOT)
        .filter((part) => part !== '')
        .map((part, at) =>
        {
            const slot = slotOf(part);
            const handle = slot !== null && Object.hasOwn(handles, slot) ? handles[slot] : undefined;

            return handle === undefined ? { at, text: part, handle: false } : { at, text: handle, handle: true };
        });
}

const nuraIn = (wei: string | undefined, locale: LocaleApi) => (wei !== undefined && /^\d+$/.test(wei) ? locale.n(nuraOf(wei), { maximumFractionDigits: 4 }) : '');

const said = (row: LogRow, locale: LocaleApi) =>
{
    const named = (role: string | undefined) => (isRole(role) ? locale.t(ROLE_IN[role]) : role ?? '');
    const slots = { staff: '{staff}', person: '{person}' };

    if (row.kind === 'grant')
    {
        return locale.t('admin.log.line.grant', { ...slots, role: named(row.details.to) });
    }

    if (row.kind === 'change')
    {
        return locale.t('admin.log.line.change', { ...slots, from: named(row.details.from), to: named(row.details.to) });
    }

    if (row.kind === 'note')
    {
        return locale.t('admin.log.line.note', slots);
    }

    if (row.kind === 'suspend')
    {
        return locale.t('admin.log.line.suspend', {
            ...slots,
            term: locale.t(TERM_WORDS[row.details.days ?? ''] ?? 'admin.suspend.term.good'),
            category: locale.t(CATEGORY_WORDS[row.details.category ?? ''] ?? 'report.category.other')
        });
    }

    if (row.kind === 'lift')
    {
        return locale.t('admin.log.line.lift', slots);
    }

    if (row.kind === 'expire')
    {
        return locale.t('admin.log.line.expire', slots);
    }

    if (row.kind === 'clear')
    {
        return locale.t(CLEAR_LINES[row.details.part ?? ''] ?? 'admin.log.line.clear.picture', slots);
    }

    if (row.kind === 'sign-out')
    {
        return locale.t('admin.log.line.sign-out', slots);
    }

    if (row.kind === 'report')
    {
        return locale.t(row.details.outcome === 'actioned' ? 'admin.log.line.report.actioned' : 'admin.log.line.report.reviewed', { ...slots, reporter: '{reporter}' });
    }

    if (row.kind === 'game')
    {
        const game = GAMES.find((one) => one.id === row.details.game);

        return locale.t(row.details.to === 'available' ? 'admin.log.line.game.on' : 'admin.log.line.game.off', { ...slots, game: game === undefined ? row.details.game ?? '' : locale.t(game.nameKey) });
    }

    if (row.kind === 'minor')
    {
        return locale.t(row.details.to === 'adult' ? 'admin.log.line.adult' : 'admin.log.line.minor', slots);
    }

    if (row.kind === 'notice')
    {
        return row.details.to === 'down'
            ? locale.t('admin.log.line.notice.down', slots)
            : locale.t('admin.log.line.notice.up', { ...slots, term: locale.t(NOTICE_TERMS[row.details.hours ?? ''] ?? 'admin.notice.term.6') });
    }

    if (row.kind === 'check')
    {
        return locale.t(CHECK_LINES[row.details.family ?? ''] ?? 'admin.log.line.check.contract', slots);
    }

    if (row.kind === 'shop-item' && row.details.field === 'every')
    {
        const percent = Number(row.details.percent ?? '0');

        return locale.t('admin.log.line.shop.every', { ...slots, percent: `${ percent > 0 ? '+' : '' }${ locale.n(percent) }%` });
    }

    if (row.kind === 'shop-item')
    {
        const look = itemName(row.details.item ?? '', locale);
        if (row.details.field === 'price')
        {
            return locale.t('admin.log.line.shop.price', { ...slots, look, from: nuraIn(row.details.from, locale), to: nuraIn(row.details.to, locale) });
        }

        if (row.details.field === 'sale')
        {
            return row.details.to === undefined
                ? locale.t('admin.log.line.shop.end', { ...slots, look })
                : locale.t('admin.log.line.shop.sale', { ...slots, look, to: nuraIn(row.details.to, locale), term: locale.t(SALE_TERMS[row.details.hours ?? ''] ?? 'admin.shop.term.24') });
        }

        return locale.t(SHELF_LINES[row.details.to ?? ''] ?? 'admin.log.line.shop.on-sale', { ...slots, look });
    }

    if (row.kind === 'shop-grant' || row.kind === 'shop-revoke')
    {
        return locale.t(row.kind === 'shop-grant' ? 'admin.log.line.shop.grant' : 'admin.log.line.shop.revoke', { ...slots, look: itemName(row.details.item ?? '', locale) });
    }

    if (row.kind === 'shop-refund')
    {
        return locale.t('admin.log.line.shop.refund', { ...slots, look: itemName(row.details.item ?? '', locale), amount: nuraIn(row.details.price, locale) });
    }

    if (row.kind === 'shop-feature')
    {
        const collection = SHOP_COLLECTIONS.find((one) => one === row.details.to);

        return locale.t('admin.log.line.shop.feature', { ...slots, collection: collection === undefined ? row.details.to ?? '' : collectionName(collection, locale) });
    }

    if (row.kind === 'invite-campaign')
    {
        return locale.t(CAMPAIGN_LINES[row.details.to ?? ''] ?? 'admin.log.line.invite.changed', { ...slots, campaign: row.details.name ?? '' });
    }

    if (row.kind === 'minter-grant' || row.kind === 'minter-revoke')
    {
        return locale.t(row.kind === 'minter-grant' ? 'admin.log.line.minter.grant' : 'admin.log.line.minter.revoke', { ...slots, minter: shortAddress(row.details.minter ?? '') });
    }

    if (row.kind === 'season')
    {
        const name = row.details.name ?? '';

        return locale.t(name === '' ? 'admin.log.line.season' : 'admin.log.line.seasonNamed', { ...slots, number: locale.n(Number(row.details.number ?? '0')), name });
    }

    if (row.kind === 'invite-reward')
    {
        return locale.t(REWARD_LINES[row.details.to ?? ''] ?? 'admin.log.line.invite.given', { ...slots, look: itemName(row.details.item ?? '', locale) });
    }

    if (row.kind === 'reward-config' || row.kind === 'reward-freeze')
    {
        return locale.t(row.kind === 'reward-config' ? 'admin.log.line.reward.config' : 'admin.log.line.reward.freeze', { ...slots, reason: row.details.reason ?? '', player: row.person ?? '' });
    }

    if (row.kind === 'rate')
    {
        return row.details.to === undefined
            ? locale.t('admin.log.line.rateOff', slots)
            : locale.t('admin.log.line.rate', { ...slots, amount: nuraIn(row.details.to, locale) });
    }

    if (row.kind === 'gram-grant')
    {
        return locale.t(row.details.grantKind === 'real' ? 'admin.log.line.gramGrantReal' : 'admin.log.line.gramGrantBonus', {
            ...slots,
            amount: gramOf(row.details.amountNano ?? '0')
        });
    }

    if (row.kind === 'delete')
    {
        return locale.t('admin.log.line.delete', slots);
    }

    if (row.kind === 'tournament')
    {
        // A name is what somebody typed; braces in it must not read as somebody else's handle.
        return locale.t(TOURNAMENT_LINES[row.details.did ?? ''] ?? 'admin.log.line.tournament.cancel', { ...slots, name: (row.details.name ?? '').replace(/[{}]/g, '') });
    }

    if (row.kind === 'void' || row.kind === 'close')
    {
        const game = GAMES.find((one) => one.id === row.details.game);

        return locale.t(row.kind === 'void' ? 'admin.log.line.void' : 'admin.log.line.close', { ...slots, table: '{table}', game: game === undefined ? row.details.game ?? '' : locale.t(game.nameKey) });
    }

    return locale.t('admin.log.line.revoke', slots);
};

export const TOURNAMENT_LINES: Record<string, MessageKey> = {
    cancel: 'admin.log.line.tournament.cancel',
    start: 'admin.log.line.tournament.start',
    time: 'admin.log.line.tournament.time',
    remove: 'admin.log.line.tournament.remove',
    feature: 'admin.log.line.tournament.feature',
    unfeature: 'admin.log.line.tournament.unfeature',
    hide: 'admin.log.line.tournament.hide',
    show: 'admin.log.line.tournament.show'
};

export const logParts = (row: LogRow, locale: LocaleApi) => handleParts(said(row, locale), { staff: row.staff ?? '', person: row.person ?? '', reporter: row.details.reporter ?? '', table: (row.details.table ?? '').toUpperCase() });

const DAY_MS = 86_400_000;

const dayKey = (at: number) =>
{
    const day = new Date(at);

    return `${ day.getFullYear() }-${ day.getMonth() + 1 }-${ day.getDate() }`;
};

export const dayGroups = (rows: readonly LogRow[], now: number, locale: LocaleApi) =>
{
    const today = dayKey(now);
    const yesterday = dayKey(now - DAY_MS);
    const days: { key: string; label: string; rows: LogRow[] }[] = [];

    for (const row of rows)
    {
        const at = Date.parse(row.at);
        const key = dayKey(at);
        const last = days.at(-1);

        if (last !== undefined && last.key === key)
        {
            last.rows.push(row);
            continue;
        }

        const label = key === today ? locale.t('admin.log.today') : (key === yesterday ? locale.t('admin.log.yesterday') : locale.date(at, { dateStyle: 'full' }));

        days.push({ key, label, rows: [row] });
    }

    return days;
};
