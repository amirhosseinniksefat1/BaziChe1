/** What the casino answers when it will not take or move a bet: one word each, with its status. The browser reads the same list. */
export const CASINO_REFUSALS = {
    'casino-unavailable': 409,
    'casino-not-eligible': 409,
    'casino-bet-too-small': 422,
    'casino-bet-too-large': 422,
    'casino-insufficient': 409,
    'casino-house-limit': 409,
    'casino-invalid-bet': 422,
    'casino-request': 409,
    'casino-round-not-found': 404,
    'casino-round-closed': 409,
    'casino-action-invalid': 422,
    'casino-client-seed': 422
} as const satisfies Record<string, 404 | 409 | 422>;

export type CasinoRefusal = keyof typeof CASINO_REFUSALS;

export const isCasinoRefusal = (value: string): value is CasinoRefusal => Object.hasOwn(CASINO_REFUSALS, value);
