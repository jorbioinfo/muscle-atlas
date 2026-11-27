/** Where the start-up failed: creating the 3D view (and its first compile), or loading the model. */
export type FailureStage = 'start' | 'model';

export interface FailureText {
  title: string;
  detail: string;
}

const isNetworkError = (err: unknown) =>
  // fetch() rejects with a TypeError on a refused / dropped connection: "Failed to fetch" (Chrome),
  // "Load failed" (Safari), "NetworkError when attempting to fetch resource." (Firefox).
  err instanceof TypeError && /fetch|network|load failed/i.test(err.message);

/** three's FileLoader rejects a non-2xx answer with an HttpError carrying the Response (not exported). */
const httpStatus = (err: unknown): number | null => {
  const status = (err as { response?: { status?: unknown } } | null)?.response?.status;
  return err instanceof Error && typeof status === 'number' ? status : null;
};

/**
 * Pure: the overlay text for a start-up or model-load failure. Every error goes through here, so
 * the page always says what happened in Traditional Chinese and never shows the raw (English)
 * message; the raw error is only logged to the console.
 */
export function describeFailure(stage: FailureStage, err: unknown, modelUrl: string): FailureText {
  if (stage === 'start') {
    const webgl = err instanceof Error && /webgl/i.test(err.message);
    return {
      title: '無法啟動 3D 顯示',
      detail: webgl
        ? '這個瀏覽器或裝置現在無法使用 WebGL（3D 繪圖）。請改用最新版的 Chrome、Edge 或 Safari，並確認瀏覽器設定裡的硬體加速已開啟。'
        : '3D 顯示初始化時發生錯誤。請重新整理頁面；如果一直出現，請改用最新版的 Chrome、Edge 或 Safari。',
    };
  }
  const title = '模型載入失敗';
  const status = httpStatus(err);
  if (status === 404) return { title, detail: `找不到模型檔（HTTP 404）：${modelUrl}` };
  if (status !== null) return { title, detail: `伺服器無法提供模型檔（HTTP ${status}）：${modelUrl}` };
  if (isNetworkError(err)) {
    return { title, detail: '連不上伺服器，模型檔沒有下載成功。請確認 npm run dev（或 npm run preview）還在執行，再重新整理頁面。' };
  }
  // The dev server answers a missing file with index.html, which fails to parse as a glb.
  if (err instanceof SyntaxError) return { title, detail: `找不到模型檔，或檔案不是有效的 glb：${modelUrl}` };
  return { title, detail: `模型檔無法讀取，可能已損毀：${modelUrl}` };
}
