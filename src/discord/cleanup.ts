export const actionNoticeMs = 15_000;
export const errorNoticeMs = 30_000;

/** Schedule deletion only for a response the caller identified as disposable. */
export function expireReply(remove: () => Promise<unknown>, delay: number) {
  const timer = setTimeout(() => {
    void Promise.resolve()
      .then(remove)
      .catch(() => {});
  }, delay);
  timer.unref();
}
