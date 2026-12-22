import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import type L from "leaflet";

test("rotated GL layer keeps container, canvas and offset in sync across rotate, resize, removal and reset", async (t) => {
  const { JSDOM } = createRequire(import.meta.url)("jsdom") as {
    JSDOM: new (
      html: string,
      options: { pretendToBeVisual: boolean },
    ) => { window: Window & typeof globalThis };
  };
  const dom = new JSDOM("<div id=map></div>", { pretendToBeVisual: true });
  const keys = [
    "window",
    "document",
    "navigator",
    "HTMLElement",
    "Element",
  ] as const;
  const saved = keys.map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  );
  for (const key of keys)
    Object.defineProperty(globalThis, key, {
      value: dom.window[key],
      configurable: true,
    });
  t.after(() => {
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
    dom.window.close();
  });

  const leaflet = await import("leaflet");
  const LM = (leaflet.default ?? leaflet) as typeof L;
  const { attachCampusBearing } =
    await import("./campus-bearing");

  const el = document.getElementById("map")!;
  let width = 800,
    height = 600;
  Object.defineProperty(el, "clientWidth", { get: () => width });
  Object.defineProperty(el, "clientHeight", { get: () => height });
  const map = LM.map(el, { zoomAnimation: false }).setView(
    [10.745, 124.7935],
    17,
  );
  try {
    // Mirrors @maplibre/maplibre-gl-leaflet: _update moves the container by the
    // padding offset but only _resizeContainer changes its DOM size.
    const resizes: number[] = [];
    const Gl = LM.Layer.extend({
      options: { padding: 0.1 },
      getContainer(this: { _container: HTMLElement }) { return this._container; },
      onAdd(this: any, m: L.Map) {
        this._container = LM.DomUtil.create("div", "", m.getPane("tilePane"));
        this._glMap = {
          resize: () =>
            resizes.push(Number.parseFloat(this._container.style.width)),
        };
        this._resizeContainer();
        this._update();
      },
      onRemove(this: any) {
        this._container.remove();
        this._glMap = null;
      },
      _resizeContainer(this: any) {
        const size = this._map
          .getSize()
          .multiplyBy(1 + this.options.padding * 2);
        this._container.style.width = `${size.x}px`;
        this._container.style.height = `${size.y}px`;
      },
      _update(this: any) {
        if (!this._map) return;
        const offset = this._map.getSize().multiplyBy(this.options.padding);
        LM.DomUtil.setPosition(
          this._container,
          this._map.containerPointToLayerPoint([0, 0]).subtract(offset),
        );
      },
    });
    const gl = new Gl() as L.Layer & {
      _resizeContainer(): void;
      _update(): void;
      options: { padding: number };
      _container: HTMLElement;
    };
    gl.addTo(map);
    const bearing = attachCampusBearing(map);

    const expectSynced = (label: string) => {
      const size = map.getSize();
      const { style } = gl._container;
      const w = Math.max(parseFloat(style.width), parseFloat(style.minWidth) || 0);
      const h = Math.max(parseFloat(style.height), parseFloat(style.minHeight) || 0);
      const [dx = 0, dy = 0] = style.translate ? style.translate.split(" ").map(parseFloat) : [];
      const centre = LM.DomUtil.getPosition(gl._container).add(LM.point(dx + w / 2, dy + h / 2));
      const viewCentre = map.containerPointToLayerPoint(size.divideBy(2));
      assert.ok(centre.distanceTo(viewCentre) < 1e-6, `${label}: centred`);
      const angle = Number(el.dataset.campusBearing || 0);
      const c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle));
      assert.ok(w >= size.x * c + size.y * s && h >= size.x * s + size.y * c, label);
      const side = Math.ceil(Math.hypot(size.x, size.y)) + 2;
      assert.ok(w <= Math.max(side, size.x * 1.2) && h <= Math.max(side, size.y * 1.2), label);
      assert.equal(gl.options.padding, 0.1, "preserve plugin padding and zoom math");
    };

    bearing.set((8 * Math.PI) / 180);
    assert.equal(
      gl.options.padding,
      0.1,
      "default padding already covers 8deg",
    );
    assert.equal(resizes.length, 0);
    expectSynced("rotate 8deg");

    bearing.set((30 * Math.PI) / 180);
    const wide = gl._container.style.minWidth;
    assert.equal(wide, "1002px");
    assert.equal(resizes.length, 1);
    bearing.set((31 * Math.PI) / 180);
    assert.equal(resizes.length, 1, "nearby heading reuses canvas");
    expectSynced("rotate 30deg");
    bearing.set((10 * Math.PI) / 180);
    assert.equal(gl._container.style.minWidth, wide, "reuse while rotating");

    width = 390;
    height = 844;
    map.invalidateSize();
    expectSynced("resize");

    map.removeLayer(gl);
    assert.equal(gl.options.padding, 0.1, "removed layer restored");
    const count = resizes.length;
    gl.addTo(map);
    assert.ok(gl._container.style.minHeight);
    expectSynced("re-add while rotated");
    assert.equal(resizes.length, count + 1);

    bearing.set(0);
    assert.equal(gl._container.style.minWidth, "");
    assert.equal(gl._container.style.translate, "");
    assert.equal(gl.options.padding, 0.1);
    expectSynced("exit rotation");
    for ([width, height] of [[932, 284], [844, 284], [320, 900], [1368, 798], [3440, 1100]]) {
      map.invalidateSize();
      gl._resizeContainer();
      gl._update();
      for (const degrees of [75, 90, 135, 180, -100, 0, 8, 30, 45, 0]) {
        bearing.set((degrees * Math.PI) / 180);
        expectSynced(`${width}×${height} at ${degrees}°`);
      }
    }
    map.removeLayer(gl);
    bearing.set(0.5);
    bearing.set(0);
    assert.equal(gl.options.padding, 0.1, "detached layer untouched");
  } finally {
    map.remove();
  }
});
