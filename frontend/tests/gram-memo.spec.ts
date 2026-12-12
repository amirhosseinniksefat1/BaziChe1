import { describe, it, expect } from 'vitest';

import { memoPayload } from '../src/lib/gram-memo.ts';

describe('the deposit memo payload', () =>
{
    it('is byte-for-byte the text-comment cell @ton/core built', () =>
    {
        // beginCell().storeUint(0, 32).storeStringTail(memo).endCell().toBoc()
        // for this memo, captured before @ton/core left the frontend: it needs
        // Node's Buffer global, which Telegram's WebView does not have.
        expect(memoPayload('baziche-UYAEA8W8DFQP'))
            .toBe('te6cckEBAQEAGgAAMAAAAABiYXppY2hlLVVZQUVBOFc4REZRUHxyIX4=');
    });

    it('carries the memo as UTF-8 after a zero opcode', () =>
    {
        const bytes = Buffer.from(memoPayload('baziche-ABC123'), 'base64');
        expect(bytes.subarray(0, 4).toString('hex')).toBe('b5ee9c72');
        expect(bytes.subarray(17, 17 + 14).toString()).toBe('baziche-ABC123');
    });
});
