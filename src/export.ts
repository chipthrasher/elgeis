// "Export image" (bottom-right, beside the date): saves the map inside the
// world border as a PNG or JPG, as it's shown now (the layers turned on, their
// order, highlights, and so on) and at the zoom it's at, so the image looks
// like the screen, at the size picked (see askOptions). Only the view is ever
// drawn, so it pans across the map a screenful at a time, snapping each, and
// writes them into one image, a band of rows at a time.

import L from 'leaflet'
import { domToCanvas } from 'modern-screenshot'
import { el } from './dom.ts'
import { MAP_SIZE, toLatLng } from './map.ts'
import { jpgWriter } from './jpg.ts'
import { pngWriter } from './png.ts'
import { getParam, setParam, setPath } from './url.ts'

// How far a line can stick out of its shape, in pixels: half the widest line.
const LINE_ROOM = 16
// Pixels in the image for each on screen: the most and least that can be
// picked. 2 is sharp when zoomed in.
const MIN_SCALE = 0.5, MAX_SCALE = 4
const WRITERS = { png: pngWriter, jpg: jpgWriter }
type Format = keyof typeof WRITERS
// Most a band of rows may hold, in pixels, as it's kept in memory whole.
const BAND_PIXELS = 2 ** 25

// Returns a function that opens the export, as /export does (see main.ts).
export function addExportButton(map: L.Map) {
    const open = () => exportImage(map).catch(error => alert(`Couldn't export the map: ${(error as Error).message}`))
    // A box like the date's beside it (see map.ts).
    const button = el('a', { href: '#', role: 'button', class: 'map-box', title: 'Export image' }, 'Export')
    L.DomEvent.disableClickPropagation(button)
    button.addEventListener('click', e => {
        e.preventDefault()
        open()
    })
    const Export = L.Control.extend({ onAdd: () => button })
    new Export({ position: 'bottomright' }).addTo(map)
    return open
}

// What to export. While the export is open, it's in the URL, so it can be
// shared along with the view and layers in the rest of it:
// /export?format=jpg&scale=2&from=-1000,-500&to=1000,500
interface Options {
    format: Format
    scale: number
    // Opposite corners of the area, as x,z: the top-left and bottom-right.
    from: number[]
    to: number[]
}
// What was picked last time, for what's missing from the URL.
let last: Options = { format: 'png', scale: 2, from: [-MAP_SIZE, -MAP_SIZE], to: [MAP_SIZE, MAP_SIZE] }
const PARAMS = ['format', 'scale', 'from', 'to'] as const

// Asks, in the cover, what to export, starting from the URL. Resolves to
// undefined if cancelled.
function askOptions(cover: HTMLElement) {
    return new Promise<Options | undefined>(resolve => {
        const format = el('select', { name: 'format' }, Object.keys(WRITERS).map(f => el('option', { value: f }, f.toUpperCase())))
        const scale = el('input', { name: 'scale', type: 'number', min: String(MIN_SCALE), max: String(MAX_SCALE), step: '0.5', required: true })
        const coordinate = (name: string) => el('input', { name, type: 'number', step: '1', required: true })
        const from = [coordinate('fromX'), coordinate('fromZ')], to = [coordinate('toX'), coordinate('toZ')]
        const read = (): Options => ({
            format: format.value as Format,
            scale: scale.valueAsNumber,
            from: from.map(i => i.valueAsNumber),
            to: to.map(i => i.valueAsNumber),
        })

        format.value = getParam('format') ?? last.format
        if (!format.value) format.value = last.format
        scale.value = getParam('scale') ?? String(last.scale)
        const corner = (inputs: HTMLInputElement[], name: 'from' | 'to') => {
            const values = getParam(name)?.split(',') ?? []
            inputs.forEach((input, i) => { input.value = values[i] ?? String(last[name][i]) })
        }
        corner(from, 'from')
        corner(to, 'to')
        // Keeps the URL in step with the form.
        const save = () => {
            setParam('format', format.value)
            setParam('scale', scale.value)
            setParam('from', from.map(i => i.value).join(','))
            setParam('to', to.map(i => i.value).join(','))
        }
        save()

        const cancel = el('button', { type: 'button' }, 'Cancel')
        cancel.addEventListener('click', () => resolve(undefined))
        const pair = (label: string, inputs: HTMLInputElement[]) => el('label', { class: 'field' }, [el('span', {}, label), el('div', { class: 'row' }, inputs)])
        const form = el('form', { class: 'panel' }, [
            el('label', { class: 'field' }, [el('span', {}, `Size, ${MIN_SCALE}× to ${MAX_SCALE}× the screen`), scale]),
            el('label', { class: 'field' }, [el('span', {}, 'Format'), format]),
            pair('Top-left corner (x, z)', from),
            pair('Bottom-right corner (x, z)', to),
            el('div', { class: 'row' }, [el('button', { type: 'submit', class: 'primary' }, 'Export'), cancel]),
        ])
        form.addEventListener('input', save)
        form.addEventListener('submit', e => {
            e.preventDefault()
            // The browser has checked they're numbers, and the scale is in
            // range and a multiple of 0.5.
            resolve(last = read())
        })
        cover.replaceChildren(form)
        scale.select()
    })
}

async function exportImage(map: L.Map) {
    const cover = el('div', { class: 'exporting' })
    document.body.append(cover)
    // Opened from /export itself, it goes back to the map.
    const before = location.pathname === '/export' ? '/' : location.pathname
    setPath('/export')
    try {
        const options = await askOptions(cover)
        if (options) await snapMap(map, options, cover)
    } finally {
        cover.remove()
        if (location.pathname === '/export') setPath(before)
        for (const name of PARAMS) setParam(name, null)
    }
}

async function snapMap(map: L.Map, { scale, format, from, to }: Options, cover: HTMLElement) {
    const zoom = map.getZoom(), view = map.getSize(), home = map.getCenter()
    const container = map.getContainer()
    // Dragging the map can leave it between pixels, which would put every
    // shot between pixels too. Redrawing it from scratch (`true`) puts it
    // back on them, and it's only ever moved by whole pixels after that.
    map.setView(home, zoom, true as unknown as L.ZoomPanOptions)
    // The map's top-left corner, in pixels at this zoom.
    const corner = () => map.containerPointToLayerPoint([0, 0]).add(map.getPixelOrigin()).round()

    // The area, cut to the world border, in pixels at this zoom. The corners
    // can come in any order.
    const inside = (n: number) => Math.min(MAP_SIZE, Math.max(-MAP_SIZE, n))
    const pixel = ([x, z]: number[]) => map.project(toLatLng(inside(x), inside(z)), zoom).round()
    const area = L.bounds(pixel(from), pixel(to))
    const min = area.getTopLeft(), max = area.getBottomRight()
    if (min.x === max.x || min.y === max.y) throw new Error('There’s nothing inside the world border between those corners.')
    // The image's size, rounded, as are other sizes and places in it, since
    // the scale may be a half. Everything else is in pixels on screen.
    const px = (n: number) => Math.round(n * scale)
    const width = px(max.x - min.x), height = px(max.y - min.y)
    // Even, so each band but the last has a whole number of rows at any scale.
    const bandHeight = 2 * Math.max(1, Math.floor(Math.min(view.y, BAND_PIXELS / width / scale) / 2))

    // Covers the map while it jumps about, and says how far along it is.
    let cancelled = false
    const status = el('p', {}, 'Exporting…')
    const cancel = el('button', { type: 'button' }, 'Cancel')
    cancel.addEventListener('click', () => { cancelled = true })
    cover.replaceChildren(el('div', { class: 'panel' }, [status, cancel]))

    // The hatching of disputed areas is defined outside the map (see colorObjects).
    const patterns = document.querySelector('svg.patterns')
    const background = getComputedStyle(document.body).backgroundColor
    // Snaps the map's top `rows` rows as they're shown now. The background
    // images are drawn as they are: snapping them is slow, and big ones often
    // come out blank.
    async function snap(rows: number) {
        const { left, top } = container.getBoundingClientRect()
        const box = new DOMRect(left, top, view.x, rows)
        const canvas = el('canvas', { width: String(px(view.x)), height: String(px(rows)) })
        const context = canvas.getContext('2d')!
        context.scale(scale, scale)
        // The map is see-through; what shows through it is the page's.
        context.fillStyle = background
        context.fillRect(0, 0, view.x, rows)
        for (const image of container.querySelectorAll<HTMLImageElement>('.leaflet-tile-pane img')) {
            if (!image.naturalWidth) continue
            const at = image.getBoundingClientRect()
            context.globalAlpha = opacity(image, container)
            context.drawImage(image, at.left - box.left, at.top - box.top, at.width, at.height)
        }
        context.globalAlpha = 1
        context.drawImage(await domToCanvas(container, {
            width: view.x, height: rows, scale: scale,
            // Leaves out the controls and background, and, to save time,
            // what's out of the shot. Labels stick out of their markers, and
            // lines out of their shapes, so they count if any of them is in.
            filter: node => !(node instanceof Element && (node.matches('.leaflet-control-container, .crosshair, .leaflet-tile-pane')
                || node.matches('path, .leaflet-marker-icon') && ![node, ...node.querySelectorAll('*')].some(e => overlaps(e.getBoundingClientRect(), box, LINE_ROOM)))),
            onCloneNode: clone => {
                const copy = patterns?.cloneNode(true) as SVGSVGElement | undefined
                if (copy) copy.style.cssText = 'position: absolute; width: 0; height: 0'
                if (copy) (clone as Element).prepend(copy)
            },
        }), 0, 0, view.x, rows)
        return context.getImageData(0, 0, px(view.x), px(rows)).data
    }

    try {
        const image = WRITERS[format](width, height)
        const across = Math.ceil((max.x - min.x) / view.x), total = across * Math.ceil((max.y - min.y) / bandHeight)
        let done = 0
        /* eslint-disable no-await-in-loop -- the map can only show one screenful at a time */
        for (let top = min.y; top < max.y; top += bandHeight) {
            const rows = Math.min(bandHeight, max.y - top)
            const band = new Uint8ClampedArray(width * px(rows) * 4)
            for (let left = min.x; left < max.x; left += view.x) {
                if (cancelled) return
                status.textContent = `Exporting… ${Math.floor(100 * done++ / total)}%`
                // Put (left, top) at the top-left corner, in whole pixels.
                map.panBy(L.point(left, top).subtract(corner()), { animate: false })
                await drawn(map)
                // Where it landed, in case the map wouldn't pan that far.
                const { x, y } = corner()
                const shot = await snap(rows)
                copyInto(band, width, px(rows), shot, px(view.x), px(rows), px(x - min.x), px(y - top))
            }
            await image.add(band)
        }
        /* eslint-enable no-await-in-loop */
        status.textContent = 'Saving…'
        const url = URL.createObjectURL(await image.finish())
        // Sweden writes dates and times as ISO does, but in local time.
        const now = new Date().toLocaleString('sv-SE').replace(' ', '_').replaceAll(':', '-')
        el('a', { href: url, download: `elgeis-map-zoom${zoom}@${scale}x-${now}.${format}` }).click()
        setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } finally {
        map.setView(home, zoom, { animate: false })
    }
}

// Waits for the map to finish drawing where it's just been moved to.
async function drawn(map: L.Map) {
    const loading: Promise<unknown>[] = []
    map.eachLayer(l => { if (l instanceof L.GridLayer && l.isLoading()) loading.push(new Promise(r => l.once('load', r))) })
    await Promise.all(loading)
    // New tiles fade in, over 200ms.
    if (loading.length) await new Promise(r => setTimeout(r, 250))
    await new Promise(requestAnimationFrame)
    await new Promise(requestAnimationFrame)
}

// Copies a shot into the band, with the shot's top-left at (x, y) in the band.
function copyInto(band: Uint8ClampedArray, bandWidth: number, bandRows: number,
    shot: Uint8ClampedArray, shotWidth: number, shotHeight: number, x: number, y: number) {
    const x0 = Math.max(x, 0), x1 = Math.min(bandWidth, x + shotWidth)
    if (x1 <= x0) return
    for (let row = Math.max(0, y); row < Math.min(bandRows, y + shotHeight); row++) {
        const source = ((row - y) * shotWidth + (x0 - x)) * 4
        band.set(shot.subarray(source, source + (x1 - x0) * 4), (row * bandWidth + x0) * 4)
    }
}

// Whether two boxes overlap, or come within `room` of it.
const overlaps = (a: DOMRect, b: DOMRect, room = 0) =>
    a.left < b.right + room && b.left < a.right + room && a.top < b.bottom + room && b.top < a.bottom + room

// How see-through an element is, all told, within `outer`.
function opacity(element: Element, outer: Element) {
    let total = 1
    for (let e: Element | null = element; e && e !== outer; e = e.parentElement) total *= Number(getComputedStyle(e).opacity)
    return total
}
