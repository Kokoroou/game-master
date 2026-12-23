import { defineDict } from './index';

/** Chuỗi của trang chi tiết một bot trên /admin. */
export const adminBotDetail = defineDict({
  vi: {
    back: 'Về bảng xếp hạng',
    versions: 'Các phiên bản',
    colScore: 'Tỉ lệ điểm',
    history: 'Điểm qua các lần tải lên',
    noHistory: 'Chưa có bản tải lên nào chứa bot này.',
    vs: 'Đối đầu',
    vsNote: 'Ván đã tải lên máy chủ, theo bộ luật mới nhất. Hoà tính nửa điểm.',
    noVs: 'Chưa có ván đối đầu nào được tải lên.',
    otherRules: 'Không gộp {n} ván của bộ luật cũ.',
    colOpponent: 'Đối thủ',
    colWdl: 'Thắng / hoà / thua',
    colUploaded: 'Tải lên',
  },
  en: {
    back: 'Back to the ratings',
    versions: 'Versions',
    colScore: 'Score',
    history: 'Ratings across uploads',
    noHistory: 'No upload contains this bot yet.',
    vs: 'Head to head',
    vsNote: 'Games uploaded to the server, under the latest rules. A draw counts as half a point.',
    noVs: 'No head-to-head games have been uploaded.',
    otherRules: 'Not included: {n} games under older rules.',
    colOpponent: 'Opponent',
    colWdl: 'Won / drawn / lost',
    colUploaded: 'Uploaded',
  },
});
