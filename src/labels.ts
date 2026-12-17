// Names drawn inside polygons. Each name sits at the point deepest inside its
// polygon, wrapped onto several lines if need be, at the largest font size
// (between --label-max and --label-min in style.css) that fits in the polygon
// and the world border without overlapping another name. Roomier polygons pick
// first, and names that fit at no size are hidden. Names are fitted when the zoom or
// the layers change, not when the map pans, so they stay put; panning only
// hides the names that would run off the screen.

import L from 'leaflet'
import polylabel from 'polylabel'
import { DIMENSION_SCALE, type Position } from '../shared/layer.ts'
import { el } from './dom.ts'
import { paneFor, type MapObject } from './layers.ts'
import { MAP_SIZE, toLatLng } from './map.ts'

interface Label {
    span: HTMLElement
    latLng: L.LatLng
    // Radius of the largest circle inside the polygon, in blocks.
    room: number
    // Where the name was fitted, in pixels, if it was.
    box?: L.Bounds
}

// Returns a function that stops refitting them; they're removed with their objects.
export function addLabels(map: L.Map, objects: MapObject[], labelOf: (o: MapObject) => string) {
    const labels: Label[] = []

    for (const o of objects) {
        const geometry = o.object.geometry
        const title = labelOf(o)
        if (!o.drawn || !title || (geometry?.type !== 'Polygon' && geometry?.type !== 'MultiPolygon')) continue

        // For a MultiPolygon, label the part with the most room.
        const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
        const pole = polygons.map(p => polylabel(p as Position[][], 1)).reduce((a, b) => b.distance > a.distance ? b : a)
        const scale = DIMENSION_SCALE[o.layer.dimension]

        const span = el('span', {}, title)
        // Added to the object's own group, so it shares the object's toggling,
        // hover card, highlighting, and search classes.
        const latLng = toLatLng(pole[0] * scale, pole[1] * scale)
        o.drawn.addLayer(L.marker(latLng, {
            icon: L.divIcon({ className: 'polygon-label', html: span }),
            interactive: false,
            keyboard: false,
            // Above its layer's polygons and lines, below its points.
            pane: paneFor(o.layer.id, 'labels'),
        }))
        labels.push({ span, latLng, room: pole.distance * scale })
    }

    labels.sort((a, b) => b.room - a.room)

    function fit() {
        const zoom = map.getZoom()
        // Settings from style.css.
        const css = getComputedStyle(document.documentElement)
        const [max, min, step, gap, overflow] = ['max', 'min', 'step', 'gap', 'overflow'].map(name => parseFloat(css.getPropertyValue(`--label-${name}`)))
        // Names stay inside the world border.
        const world = L.bounds(map.project(toLatLng(-MAP_SIZE, -MAP_SIZE), zoom), map.project(toLatLng(MAP_SIZE, MAP_SIZE), zoom))
        const placed: L.Bounds[] = []
        for (const label of labels) {
            const { span, latLng, room } = label
            label.box = undefined
            // Labels in hidden layers aren't in the page and can't be measured.
            if (!span.offsetParent) continue
            const center = map.project(latLng, zoom)
            // A name fits in the square around the polygon's largest circle,
            // grown by --label-overflow.
            const width = 2 * room * map.getZoomScale(zoom, 0) * overflow
            span.style.maxWidth = `${width}px`
            let box: L.Bounds | undefined
            for (let size = max; size >= min && !box; size -= step) {
                span.style.fontSize = `${size}px`
                const half = L.point(span.offsetWidth + gap, span.offsetHeight + gap).divideBy(2)
                const b = L.bounds(center.subtract(half), center.add(half))
                // scrollWidth is past the width when a word is too long to wrap.
                if (span.scrollWidth <= width && span.offsetHeight <= width && world.contains(b) && !placed.some(p => p.overlaps(b))) box = b
            }
            span.classList.toggle('crowded', !box)
            if (box) placed.push(label.box = box)
        }
        clip()
    }

    function clip() {
        const screen = map.getPixelBounds()
        for (const { span, box } of labels) span.classList.toggle('offscreen', !!box && !screen.contains(box))
    }

    // zoomend comes before the moveend of the same zoom.
    map.on('zoomend overlayadd overlayremove', fit)
    map.on('moveend', clip)
    fit()
    return () => {
        map.off('zoomend overlayadd overlayremove', fit)
        map.off('moveend', clip)
    }
}
