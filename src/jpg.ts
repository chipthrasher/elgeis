// Writes a JPG through a canvas, with the same calls as pngWriter (see
// png.ts). Unlike a PNG it can be no bigger than the browser's biggest canvas,
// as browsers only encode JPGs from canvases.

// Safari's biggest canvas side, and Chrome's and Safari's biggest area.
const MAX_SIDE = 16384, MAX_AREA = 2 ** 28

export function jpgWriter(width: number, height: number) {
    if (width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_AREA)
        throw new Error(`At ${width}×${height} pixels it's too big for a JPG. Pick PNG, a smaller size, or zoom out.`)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')!
    let top = 0

    return {
        // Rows of RGBA pixels, `width` wide, top first.
        async add(rgba: Uint8ClampedArray<ArrayBuffer>) {
            const rows = rgba.length / (width * 4)
            context.putImageData(new ImageData(rgba, width, rows), 0, top)
            top += rows
        },
        finish: () => new Promise<Blob>((resolve, reject) => canvas.toBlob(
            blob => blob ? resolve(blob) : reject(new Error("The browser couldn't make a JPG that big. Pick PNG or a smaller size.")),
            'image/jpeg', 0.9)),
    }
}
