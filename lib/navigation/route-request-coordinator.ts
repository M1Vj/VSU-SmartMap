interface RouteRequestCallbacks<Result> {
  clear: () => void;
  publish: (result: Result, requestId?: number) => void;
  loading: (message: string, id: string) => void;
  success: (message: string, id: string) => void;
  error: (message: string, id: string) => void;
  dismiss: (id: string) => void;
  reportError?: (error: unknown, requestId?: number) => void;
  requestStarted?: (requestId: number) => void;
}

interface StartRouteRequest<Result> {
  loadingMessage?: string;
  loadingDelayMs?: number;
  successMessage?: string;
  errorMessage?: string | ((error: unknown) => string);
  sessionId?: number;
  isSuccessAnnounced?: () => boolean;
  shouldAnnounceSuccess?: () => boolean;
  onSuccess?: (id: string) => void;
  onError?: () => void;
  resolve?: (signal: AbortSignal) => Promise<Result>;
  requestId?: number;
}

interface ActiveRequest {
  controller: AbortController;
  id: string;
  sessionId?: number;
  toastVisible: boolean;
  toastType: "loading" | "success" | "error" | null;
  successToastTracked: boolean;
  isSuccessAnnounced?: () => boolean;
  requestId: number;
  loadingTimer: ReturnType<typeof setTimeout> | null;
  settled: boolean;
}

let nextToastId = 0;
let nextRequestId = 0;

export function createRouteRequestCoordinator<Result>(
  callbacks: RouteRequestCallbacks<Result>,
) {
  let active: ActiveRequest | null = null;

  const clearLoadingTimer = (request: ActiveRequest) => {
    if (request.loadingTimer !== null) {
      clearTimeout(request.loadingTimer);
      request.loadingTimer = null;
    }
  };

  const cancel = (request: ActiveRequest) => {
    request.settled = true;
    clearLoadingTimer(request);
    request.controller.abort();
    if (request.toastVisible) {
      const preserveSuccess =
        request.toastType === "success" &&
        (request.successToastTracked ||
          (request.sessionId !== undefined && request.isSuccessAnnounced?.() === true));
      if (preserveSuccess) {
        request.toastVisible = false;
        return;
      }

      callbacks.dismiss(request.id);
      request.toastVisible = false;
    }
  };

  return {
    start(options: StartRouteRequest<Result>): () => void {
      if (active) cancel(active);

      const request: ActiveRequest = {
        controller: new AbortController(),
        id: `navigation-status-${++nextToastId}`,
        sessionId: options.sessionId,
        toastVisible: false,
        toastType: null,
        successToastTracked: false,
        isSuccessAnnounced: options.isSuccessAnnounced,
        requestId: options.requestId ?? ++nextRequestId,
        loadingTimer: null,
        settled: false,
      };
      active = request;
      if (options.resolve) callbacks.requestStarted?.(request.requestId);
      callbacks.clear();

      const isSuccessAnnounced = options.isSuccessAnnounced?.() === true;
      const loadingDelayMs = options.loadingDelayMs ?? 0;
      if (options.loadingMessage && !isSuccessAnnounced) {
        if (loadingDelayMs > 0) {
          const message = options.loadingMessage;
          request.loadingTimer = setTimeout(() => {
            request.loadingTimer = null;
            if (active !== request || request.controller.signal.aborted || request.settled) return;
            callbacks.loading(message, request.id);
            request.toastVisible = true;
            request.toastType = "loading";
          }, loadingDelayMs);
        } else {
          callbacks.loading(options.loadingMessage, request.id);
          request.toastVisible = true;
          request.toastType = "loading";
        }
      }

      if (options.resolve) {
        void (async () => {
          await Promise.resolve();
          if (active !== request || request.controller.signal.aborted) return;
          const result = await options.resolve!(request.controller.signal);
          if (active !== request || request.controller.signal.aborted) return;
          request.settled = true;
          clearLoadingTimer(request);
          callbacks.publish(result, request.requestId);
          if (options.shouldAnnounceSuccess && !options.shouldAnnounceSuccess()) {
            if (request.toastVisible) {
              callbacks.dismiss(request.id);
              request.toastVisible = false;
            }
            return;
          }

          callbacks.success(options.successMessage ?? "Route found!", request.id);
          request.toastVisible = true;
          request.toastType = "success";
          request.successToastTracked = options.onSuccess !== undefined;
          options.onSuccess?.(request.id);
        })()
          .catch((error: unknown) => {
            if (active !== request || request.controller.signal.aborted) return;
            request.settled = true;
            clearLoadingTimer(request);
            options.onError?.();
            callbacks.reportError?.(error, request.requestId);
            callbacks.clear();
            const resolvedErrorMessage =
              typeof options.errorMessage === "function"
                ? options.errorMessage(error)
                : options.errorMessage;
            callbacks.error(
              resolvedErrorMessage ?? "No route found. External routing may be unavailable.",
              request.id,
            );
            request.toastVisible = true;
            request.toastType = "error";
          });
      }

      return () => {
        if (active !== request) return;
        cancel(request);
        active = null;
      };
    },
  };
}
