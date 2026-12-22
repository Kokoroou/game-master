/** Trần chung cho body mọi request /api/* (byte). Để ngoài `index.ts`: điểm vào Worker chỉ được export handler. */
export const MAX_REQUEST_BODY_BYTES = 1024 * 1024;
