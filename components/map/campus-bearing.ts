import L from "leaflet";
import { normalizeCampusBearing } from "./campus-camera";

type Drag = L.Evented & { _startPos: L.Point; _newPos: L.Point };
type Grid = L.Layer & {
  _getTiledPixelBounds?: (center: L.LatLng) => L.Bounds;
  _update?: () => void;
  _resizeContainer?: () => void;
  _glMap?: { resize(): void } | null;
  getContainer?: () => HTMLElement;
  getCanvas?: () => HTMLCanvasElement;
  options: { padding?: number };
};

function turn(p: L.Point, angle: number) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return L.point(c * p.x - s * p.y, s * p.x + c * p.y);
}

// Leave the adapter's uniform padding and Leaflet translation intact. Once
// its normal buffer would clip, extend only the axes shorter than the
// viewport diagonal. That size covers every heading until the next resize.
function vectorBuffer(layer: Grid, element: HTMLElement, padding: number) {
  const style = element.style;
  const canvas = layer.getCanvas?.();
  const original = { minWidth: style.minWidth, minHeight: style.minHeight, translate: style.translate };
  const origin = canvas?.style.transformOrigin ?? "";
  let expanded = false;

  function fit(size: L.Point, angle: number, resized = false) {
    if (expanded && angle && !resized) return;
    const w = size.x * (1 + 2 * padding), h = size.y * (1 + 2 * padding);
    const c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle));
    const expand = angle !== 0 && (size.x * c + size.y * s + 2 > w || size.x * s + size.y * c + 2 > h);
    if (!expand && !expanded) return;
    if (expand) {
      const side = Math.ceil(Math.hypot(size.x, size.y)) + 2;
      const dx = Math.max(0, side - w) / 2, dy = Math.max(0, side - h) / 2;
      style.minWidth = style.minHeight = `${side}px`;
      style.translate = `${-dx}px ${-dy}px`;
      // The adapter scales the canvas around its original top-left on zoom.
      if (canvas) canvas.style.transformOrigin = `${dx}px ${dy}px`;
    } else {
      Object.assign(style, original);
      if (canvas) canvas.style.transformOrigin = origin;
    }
    expanded = expand;
    if (!layer._glMap) return;
    if (resized) layer._resizeContainer?.();
    layer._glMap.resize();
    layer._update?.();
  }
  return fit;
}

export function flatBearing(map: L.Map) {
  return Number(map.getContainer().dataset.campusBearing) || 0;
}

// Leaflet's mapPane translates in map pixels. CSS rotate runs outside that
// translation. Undo it for pointers, including the anchor of a wheel zoom.
export function attachCampusBearing(map: L.Map) {
  const pane = map.getPane("mapPane")!;
  const container = map.getContainer();
  const pointer = map.mouseEventToContainerPoint;
  const drag = (map.dragging as unknown as { _draggable?: Drag })._draggable;
  const restore = new Map<Grid, () => void>();
  const vectors = new Map<Grid, ReturnType<typeof vectorBuffer>>();
  let angle = 0;
  function predrag() {
    if (!angle || !drag) return;
    drag._newPos = drag._startPos.add(turn(drag._newPos.subtract(drag._startPos), angle));
  }
  function addGrid(layer: Grid) {
    if (!angle || restore.has(layer)) return;
    const bounds = layer._getTiledPixelBounds;
    if (bounds) {
      // A diagonal square covers the corners at every heading. Reuse the
      // same tile range while rotating rather than loading on each tick.
      layer._getTiledPixelBounds = function (center) {
        const original = bounds.call(this, center);
        const size = original.getSize();
        const radius = Math.hypot(size.x, size.y) / 2;
        const half = L.point(radius, radius);
        return L.bounds(original.getCenter().subtract(half), original.getCenter().add(half));
      };
      restore.set(layer, () => { layer._getTiledPixelBounds = bounds; });
      layer._update?.();
    } else if (layer._glMap && layer.getContainer && typeof layer.options.padding === "number") {
      const fit = vectorBuffer(layer, layer.getContainer(), layer.options.padding);
      vectors.set(layer, fit);
      restore.set(layer, () => {
        vectors.delete(layer);
        fit(map.getSize(), 0);
      });
      fit(map.getSize(), angle);
    }
  }
  function onResize() {
    const size = map.getSize();
    pane.style.transformOrigin = `${size.x / 2}px ${size.y / 2}px`;
    vectors.forEach(fit => fit(size, angle, true));
  }
  function onLayer(event: L.LayerEvent) { addGrid(event.layer as Grid); }
  function onLayerRemove(event: L.LayerEvent) {
    const layer = event.layer as Grid;
    restore.get(layer)?.();
    restore.delete(layer);
  }
  function set(value: number) {
    const next = normalizeCampusBearing(value);
    const before = angle;
    angle = Math.abs(next) < 0.001 ? 0 : next;
    if (angle === before) return;
    if (angle && !before) {
      const size = map.getSize();
      pane.style.transformOrigin = `${size.x / 2}px ${size.y / 2}px`;
      map.mouseEventToContainerPoint = function (event) {
        const center = map.getSize().divideBy(2);
        return center.add(turn(pointer.call(map, event).subtract(center), angle));
      };
      drag?.on("predrag", predrag);
      map.on("resize", onResize);
      map.on("layeradd", onLayer);
      map.on("layerremove", onLayerRemove);
      map.eachLayer((layer) => addGrid(layer as Grid));
    } else if (angle) {
      vectors.forEach(fit => fit(map.getSize(), angle));
    }
    pane.style.rotate = angle ? `${-angle}rad` : "";
    if (angle) {
      container.dataset.campusBearing = String(angle);
      container.style.setProperty("--campus-bearing", `${angle}rad`);
    } else {
      delete container.dataset.campusBearing;
      container.style.removeProperty("--campus-bearing");
      pane.style.transformOrigin = "";
      map.mouseEventToContainerPoint = pointer;
      drag?.off("predrag", predrag);
      map.off("resize", onResize);
      map.off("layeradd", onLayer);
      map.off("layerremove", onLayerRemove);
      restore.forEach((undo) => undo());
      restore.clear();
    }
  }
  return { set, dispose() { set(0); } };
}
