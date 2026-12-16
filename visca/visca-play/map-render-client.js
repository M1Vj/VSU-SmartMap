// Keep a single prepared scene between gestures. Only the newest pending
// pose matters. Never queue a history of camera movements on a slower GPU.
const IDLE_RETENTION_MS = 5 * 60 * 1000;
const RENDER_TIMEOUT_MS = 45 * 1000;

function closeBitmap(bitmap) {
  bitmap?.close?.();
}

function snapshotFrame(frame) {
  if (!frame || typeof frame !== 'object') return frame;
  if (frame.player && typeof frame.player === 'object') {
    return { ...frame, player: { ...frame.player } };
  }
  return { ...frame };
}

export function createRenderClient({ url, makeMapView, createMapCamera, env = globalThis }) {
  let worker, active, pending, running, timer, watchdog;
  let ready = false, disabled = false, serial = 0;

  const schedule = (fn, ms) => (typeof env.setTimeout === 'function' ? env.setTimeout(fn, ms) : setTimeout(fn, ms));
  const cancel = (id) => (typeof env.clearTimeout === 'function' ? env.clearTimeout(id) : clearTimeout(id));

  function clearIdle() {
    if (timer == null) return;
    cancel(timer);
    timer = null;
  }

  function clearWatchdog() {
    if (watchdog == null) return;
    cancel(watchdog);
    watchdog = null;
  }

  function stop() {
    clearIdle();
    clearWatchdog();
    worker?.terminate();
    worker = running = pending = null;
    ready = false;
    env.removeEventListener?.('pagehide', stop);
    env.document?.removeEventListener?.('visibilitychange', onVisibility);
  }

  function onVisibility() {
    if (env.document?.hidden && !active) stop();
  }

  function idle() {
    clearIdle();
    if (!worker || active) return;
    if (env.document?.hidden) stop();
    else {
      timer = schedule(() => {
        timer = null;
        stop();
      }, IDLE_RETENTION_MS);
    }
  }

  function fail(error) {
    const job = pending || running;
    stop();
    disabled = true;
    if (!active) return;
    if (job?.owner === active) active.fallback(job, error);
    else if (active.hasContext()) active.error?.(error);
    else active.failure = error;
  }

  function armTimeout() {
    clearWatchdog();
    watchdog = schedule(() => {
      watchdog = null;
      fail(new Error('Campus renderer timed out'));
    }, RENDER_TIMEOUT_MS);
  }

  function pump() {
    if (!worker || !ready || running || !pending) return;
    if (pending.owner !== active || pending.owner.disposed) {
      pending = null;
      return;
    }
    running = pending;
    pending = null;
    armTimeout();
    try {
      worker.postMessage(running.msg);
    } catch (error) {
      fail(error);
    }
  }

  function ensureWorker() {
    if (worker || disabled || !url || !env.Worker || !env.OffscreenCanvas ||
        !env.ImageBitmapRenderingContext || env.document?.hidden) return;
    try {
      const current = worker = new env.Worker(url, { name: 'SmartMap campus' });
      current.onerror = (event) => {
        if (worker === current) fail(new Error(event?.message || 'Campus worker unavailable'));
      };
      current.onmessage = (event) => {
        const data = event?.data;
        if (!data || typeof data !== 'object') return;
        const { bitmap, type, id } = data;
        if (worker !== current) return closeBitmap(bitmap);
        if (type === 'error') return fail(new Error(data.message || 'Campus renderer failed'));
        if (type === 'ready') {
          if (ready) return;
          clearWatchdog();
          ready = true;
        } else if (type === 'frame') {
          if (!running || id !== running.msg.id) return closeBitmap(bitmap);
          clearWatchdog();
          const job = running;
          running = null;
          try {
            if (job.owner === active && !job.owner.disposed) {
              if (!bitmap) throw new Error('Missing campus frame');
              active.present(job, bitmap);
            }
          } catch (error) {
            if (job.owner === active && !job.owner.disposed) job.owner.error?.(error);
          } finally {
            closeBitmap(bitmap);
          }
        }
        pump();
      };
      env.addEventListener?.('pagehide', stop);
      env.document?.addEventListener?.('visibilitychange', onVisibility);
      armTimeout();
      current.postMessage({ type: 'warm', width: env.innerWidth, height: env.innerHeight, dpr: env.devicePixelRatio });
    } catch (error) {
      fail(error);
    }
  }

  function prewarm() {
    ensureWorker();
    if (worker && !active) idle();
  }

  function makeView(canvas, signal) {
    ensureWorker();
    if (!worker || active) return makeMapView(canvas, signal);
    clearIdle();
    const rig = createMapCamera();
    let width = canvas.clientWidth || 1;
    let height = canvas.clientHeight || 1;
    let context, local;
    const owner = active = {
      disposed: false,
      failure: null,
      hasContext: () => Boolean(context),
      present({ msg, done }, bitmap) {
        if (owner.disposed || active !== owner) return;
        context ||= canvas.getContext('bitmaprenderer');
        if (!context) throw new Error('Cannot display campus frame');
        if (canvas.width !== bitmap.width) canvas.width = bitmap.width;
        if (canvas.height !== bitmap.height) canvas.height = bitmap.height;
        context.transferFromImageBitmap(bitmap);
        // Pins and hit testing must match the displayed frame, even if the
        // controller is already processing a newer input.
        rig.setSize(msg.width, msg.height);
        rig.update(msg.frame);
        done?.();
      },
      fallback(job, error) {
        if (owner.disposed || active !== owner) return;
        if (context) {
          owner.error?.(error);
          return;
        }
        let nextLocal;
        try {
          nextLocal = makeMapView(canvas, signal);
          nextLocal.resize?.();
          nextLocal.render(job.msg.frame);
          if (owner.disposed || active !== owner) {
            nextLocal.dispose?.();
            return;
          }
          local = nextLocal;
          job.done?.();
        } catch (cause) {
          if (local !== nextLocal) nextLocal?.dispose?.();
          if (!owner.disposed && active === owner) owner.error?.(cause);
        }
      },
    };
    function dispose() {
      if (owner.disposed) return;
      owner.disposed = true;
      signal?.removeEventListener?.('abort', dispose);
      if (active === owner) {
        active = null;
        if (pending?.owner === owner) pending = null;
      }
      const activeLocal = local;
      local = null;
      activeLocal?.dispose?.();
      if (worker && !active) {
        if (env.document?.hidden) {
          stop();
        } else {
          try {
            worker.postMessage({ type: 'reset' });
            idle();
          } catch {
            stop();
          }
        }
      }
    }
    if (signal?.aborted) dispose();
    else signal?.addEventListener?.('abort', dispose, { once: true });
    return {
      async: true,
      resize() {
        if (owner.disposed) return;
        width = canvas.clientWidth || 1;
        height = canvas.clientHeight || 1;
        local?.resize?.();
      },
      render(frame, done, error) {
        if (owner.disposed) return false;
        if (local) return local.render(frame);
        owner.error = error;
        const job = {
          owner,
          done,
          msg: { type: 'render', id: ++serial, width, height, dpr: env.devicePixelRatio, frame: snapshotFrame(frame) },
        };
        if (!worker) {
          owner.fallback(job, owner.failure || new Error('Campus renderer unavailable'));
          return false;
        }
        pending = job;
        pump();
        return false;
      },
      project: (...args) => (local || rig).project(...args),
      unproject: (...args) => (local || rig).unproject(...args),
      dispose,
    };
  }
  return { makeView, prewarm, stop };
}
