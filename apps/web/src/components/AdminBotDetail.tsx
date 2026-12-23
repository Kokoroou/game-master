import { useEffect, useRef, useState } from 'react';
import { fmt, type Locale } from '../i18n';
import { account } from '../i18n/account';
import { adminBotDetail } from '../i18n/adminBotDetail';
import { AdminApiError, adminFetch, formatTime, type BotDetail } from '../lib/admin';
import { REGISTRY, type BotRow } from '../lib/botRatings';

interface Props {
  locale: Locale;
  /** Mọi phiên bản của cùng thang điểm. */
  versions: BotRow[];
  version: string;
  onSelect: (version: string) => void;
  onBack: () => void;
}

/** Chi tiết một bot, chỉ đọc: các phiên bản cùng thang, điểm qua các lần tải và kết quả đối đầu. */
export default function AdminBotDetail({ locale, versions, version, onSelect, onBack }: Props) {
  const t = account[locale];
  const d = adminBotDetail[locale];
  const row = versions.find((r) => r.version === version)!;
  const bots = REGISTRY.games.find((g) => g.id === row.scaleId)!.bots;
  const config = bots.find((b) => b.version === version)!.bot;
  /** Tên theo phiên bản đã đăng ký; cấu hình không còn đăng ký thì giữ nguyên chuỗi cấu hình. */
  const nameOf = (bot: string) => {
    const known = bots.find((b) => b.bot === bot);
    return known ? `GM Bot ${known.version}` : bot;
  };
  const [loaded, setLoaded] = useState<{ config: string; data?: BotDetail; error?: string } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // Bỏ kết quả của phiên bản trước trong lúc chờ phiên bản mới.
  const current = loaded?.config === config ? loaded : null;

  useEffect(() => {
    let cancelled = false;
    heading.current?.focus();
    const params = new URLSearchParams({ scale: row.scaleId, bot: config });
    adminFetch<BotDetail>(`/api/admin/bot-detail?${params}`, { locale })
      .then((data) => !cancelled && setLoaded({ config, data }))
      .catch((e: unknown) => !cancelled && setLoaded({ config, error: e instanceof AdminApiError ? e.message : t.adminGenericError }));
    return () => {
      cancelled = true;
    };
  }, [row.scaleId, config]);

  const elo = (value: number | null, bound: string) => (value === null ? t.unmeasured : `${bound === 'at_least' ? '≥ ' : ''}${Math.round(value)}`);

  return (
    <>
      <p>
        <button type="button" className="btn btn-sm" onClick={onBack}>{d.back}</button>
      </p>
      <h2 className="section-title" ref={heading} tabIndex={-1}>{row.name}</h2>

      <h3 className="section-title">{d.versions}</h3>
      <div className="table-scroll" tabIndex={0} role="region" aria-label={d.versions}>
        <table className="admin-table admin-compact">
          <thead>
            <tr>
              <th scope="col">{t.colVersion}</th>
              <th scope="col">{t.colAlgorithm}</th>
              <th scope="col">{t.colIterations}</th>
              <th scope="col">Elo</th>
            </tr>
          </thead>
          <tbody>
            {[...versions]
              .sort((a, b) => b.version.localeCompare(a.version, 'en', { numeric: true }))
              .map((r) => (
                <tr key={r.key}>
                  <th scope="row">
                    <button type="button" className="admin-botlink" aria-current={r.version === version ? 'true' : undefined} onClick={() => onSelect(r.version)}>
                      {r.version}
                    </button>
                  </th>
                  <td>{t.algorithms[r.algorithm]}</td>
                  <td>{r.iterations || '—'}</td>
                  <td>{elo(r.elo, r.bound)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {current?.error && <p className="error" role="alert">{current.error}</p>}
      {!current && <p role="status">{t.loading}</p>}
      {current?.data && (
        <>
          <h3 className="section-title">{d.vs}</h3>
          <p className="muted">
            {d.vsNote}
            {current.data.otherRulesGames > 0 && ` ${fmt(d.otherRules, { n: current.data.otherRulesGames })}`}
          </p>
          {current.data.opponents.length === 0 ? (
            <p>{d.noVs}</p>
          ) : (
            <div className="table-scroll" tabIndex={0} role="region" aria-label={d.vs}>
              <table className="admin-table admin-compact">
                <thead>
                  <tr>
                    <th scope="col">{d.colOpponent}</th>
                    <th scope="col">{d.colWdl}</th>
                    <th scope="col">{d.colScore}</th>
                  </tr>
                </thead>
                <tbody>
                  {current.data.opponents.map((o) => (
                    <tr key={o.bot}>
                      <th scope="row">{nameOf(o.bot)}</th>
                      <td>{`${o.wins} / ${o.draws} / ${o.losses}`}</td>
                      <td>{`${Math.round(((o.wins + o.draws / 2) / (o.wins + o.draws + o.losses)) * 100)}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3 className="section-title">{d.history}</h3>
          {current.data.history.length === 0 ? (
            <p>{d.noHistory}</p>
          ) : (
            <div className="table-scroll" tabIndex={0} role="region" aria-label={d.history}>
              <table className="admin-table admin-compact">
                <thead>
                  <tr>
                    <th scope="col">{d.colUploaded}</th>
                    <th scope="col">Elo</th>
                    <th scope="col">OpenSkill</th>
                    <th scope="col">{t.colRatedGames}</th>
                  </tr>
                </thead>
                <tbody>
                  {current.data.history.map((h) => (
                    <tr key={h.uploadedAt}>
                      <th scope="row">{formatTime(h.uploadedAt, locale)}</th>
                      <td>{elo(h.elo, h.bound)}</td>
                      <td>{h.ordinal === null || h.games === 0 ? '—' : h.ordinal.toFixed(1)}</td>
                      <td>{h.games}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </>
  );
}
