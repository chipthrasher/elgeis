// Writes a PNG a few rows at a time, so it can be bigger than any canvas a
// browser will make: a whole map at the closest zoom is ~44,000 pixels a side.

export function pngWriter(width: number, height: number) {
    const header = new DataView(new ArrayBuffer(13))
    header.setUint32(0, width)
    header.setUint32(4, height)
    header.setUint8(8, 8) // 8 bits per channel
    header.setUint8(9, 6) // RGBA
    const parts: BlobPart[] = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', new Uint8Array(header.buffer))]

    // The rows, compressed as they come, each piece in a chunk of its own.
    const deflate = new CompressionStream('deflate')
    const writer = deflate.writable.getWriter()
    const reader = deflate.readable.getReader()
    const compressed = (async () => {
        for (let r = await reader.read(); !r.done; r = await reader.read()) parts.push(chunk('IDAT', r.value)) // eslint-disable-line no-await-in-loop
    })()

    return {
        // Rows of RGBA pixels, `width` wide, top first.
        async add(rgba: Uint8ClampedArray) {
            const stride = width * 4, rows = rgba.length / stride
            // Each row starts with its filter type: 0, none.
            const data = new Uint8Array(rows * (stride + 1))
            for (let y = 0; y < rows; y++) data.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1)
            await writer.write(data)
        },
        async finish(): Promise<Blob> {
            await writer.close()
            await compressed
            parts.push(chunk('IEND', new Uint8Array()))
            return new Blob(parts, { type: 'image/png' })
        },
    }
}

function chunk(type: string, data: Uint8Array): Uint8Array<ArrayBuffer> {
    const out = new Uint8Array(12 + data.length)
    const view = new DataView(out.buffer)
    view.setUint32(0, data.length)
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
    out.set(data, 8)
    view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
    return out
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
    return n >>> 0
})

function crc32(bytes: Uint8Array) {
    let c = 0xffffffff
    for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
}
