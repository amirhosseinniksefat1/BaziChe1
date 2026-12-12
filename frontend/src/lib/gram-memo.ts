/**
 * The deposit memo as a TON text-comment payload, built by hand.
 *
 * This used to be `@ton/core`'s beginCell, and that library reaches for Node's
 * `Buffer` global, which a browser - and Telegram's WebView in particular -
 * does not have. Imported statically it killed the whole Gram panel chunk at
 * evaluation time, so the panel silently never appeared; imported dynamically
 * at deposit time it killed the deposit the same way. A text comment is one
 * small cell, though: a 32-bit zero opcode and the memo's UTF-8 bytes, no
 * references, serialised as a Bag of Cells. That is a dozen lines of byte
 * work with no dependency at all, and the output is byte-for-byte what
 * beginCell produced, CRC32C and all.
 */

const CRC_TABLE = (() =>
{
    const table = new Uint32Array(256);
    for (let index = 0; index < 256; index += 1)
    {
        let crc = index;
        for (let bit = 0; bit < 8; bit += 1)
        {
            crc = (crc & 1) !== 0 ? (crc >>> 1) ^ 0x82f63b78 : crc >>> 1;
        }
        table[index] = crc >>> 0;
    }
    return table;
})();

const crc32c = (bytes: Uint8Array): number =>
{
    let crc = 0xffffffff;
    for (const byte of bytes)
    {
        crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
};

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

const toBase64 = (bytes: Uint8Array): string =>
{
    let out = '';
    for (let index = 0; index < bytes.length; index += 3)
    {
        const rest = bytes.length - index;
        const word = (bytes[index] << 16) | ((rest > 1 ? bytes[index + 1] : 0) << 8) | (rest > 2 ? bytes[index + 2] : 0);
        out += BASE64[(word >> 18) & 63] + BASE64[(word >> 12) & 63]
            + (rest > 1 ? BASE64[(word >> 6) & 63] : '=')
            + (rest > 2 ? BASE64[word & 63] : '=');
    }
    return out;
};

/** Base64 Bag of Cells holding one text-comment cell: opcode 0, then the memo. */
export const memoPayload = (memo: string): string =>
{
    const text = new TextEncoder().encode(memo);
    // Cell data: the 4-byte opcode and the memo, byte-aligned throughout.
    const data = new Uint8Array(4 + text.length);
    data.set(text, 4);
    // Bag of Cells header: magic, flags (CRC32C present, 1-byte sizes),
    // 1-byte offsets, one cell, one root, none absent, the cell's byte size
    // (two descriptor bytes plus the data), root index 0. Then the cell:
    // no references (d1 = 0) and a byte-aligned length (d2 = 2 * bytes).
    const boc = new Uint8Array(13 + data.length + 4);
    boc.set([0xb5, 0xee, 0x9c, 0x72, 0x41, 0x01, 0x01, 0x01, 0x00, data.length + 2, 0x00], 0);
    boc[11] = 0x00;
    boc[12] = data.length * 2;
    boc.set(data, 13);
    const crc = crc32c(boc.subarray(0, 13 + data.length));
    const tail = 13 + data.length;
    boc[tail] = crc & 0xff;
    boc[tail + 1] = (crc >> 8) & 0xff;
    boc[tail + 2] = (crc >> 16) & 0xff;
    boc[tail + 3] = (crc >> 24) & 0xff;
    return toBase64(boc);
};
