"use client";

export const VISCA_BUNDLE_SRC = "/visca-play/game.js";

export type ViscaCustomElementTag = "visca-game" | "visca-map";

const pendingBundles = new WeakMap<Document, Promise<void>>();
const loadedDocuments = new WeakSet<Document>();

function missingElementMessage(tagName: ViscaCustomElementTag): string {
  return tagName === "visca-map"
    ? "3D map mode did not register."
    : "Play mode did not register.";
}

function loadFailedMessage(tagName: ViscaCustomElementTag): string {
  return tagName === "visca-map"
    ? "3D map mode failed to load."
    : "Play mode failed to load.";
}

/**
 * Lazily loads `/visca-play/game.js` once per document and verifies that the
 * requested custom element (`<visca-game>` or `<visca-map>`) registered.
 */
export function loadViscaBundle(tagName: ViscaCustomElementTag): Promise<void> {
  if (typeof document === "undefined" || typeof customElements === "undefined") {
    return Promise.reject(new Error(loadFailedMessage(tagName)));
  }

  if (customElements.get(tagName)) {
    return Promise.resolve();
  }

  const doc = document;
  let pending = pendingBundles.get(doc);

  if (!pending) {
    if (loadedDocuments.has(doc)) {
      return Promise.reject(new Error(missingElementMessage(tagName)));
    }

    pending = new Promise<void>((resolve, reject) => {
      const script = doc.createElement("script");
      script.src = VISCA_BUNDLE_SRC;
      script.onload = () => {
        script.remove();
        loadedDocuments.add(doc);
        resolve();
      };
      script.onerror = () => {
        script.remove();
        reject(new Error(loadFailedMessage(tagName)));
      };
      doc.head.append(script);
    }).finally(() => {
      if (pendingBundles.get(doc) === pending) {
        pendingBundles.delete(doc);
      }
    });

    pendingBundles.set(doc, pending);
  }

  return pending.then(() => {
    if (customElements.get(tagName)) return;
    throw new Error(missingElementMessage(tagName));
  });
}
