export type V1Status = 400 | 401 | 403 | 404 | 409 | 413 | 422 | 429 | 500;

export class V1Error extends Error {
  constructor(
    readonly status: V1Status,
    readonly code: string,
    message: string,
    /** `index`: mục sai trong `moves`; `ply`: ply hiện tại của máy chủ. */
    readonly extra: { index?: number; ply?: number } = {},
  ) {
    super(message);
  }
}
