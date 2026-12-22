/**
 * Bàn của game Mùa vụ: làng của từng người (kho, công trình, điểm), xúc xắc mùa vụ và các việc có thể làm.
 * Mọi con số đọc từ State của engine; danh sách việc (và tác dụng của từng việc) do PlayApp lấy từ engine.
 */
import Dice from './Dice';
import { SeatIcon } from './play/icons';
import { BUILDINGS, harvestView, RESOURCES, varName, type HarvestPlayer } from '../engine/harvest';
import type { Move } from '../engine/EngineClient';
import type { Snapshot } from '../engine/WasmEngine';
import type { Locale } from '../i18n';
import { play } from '../i18n/play';

export interface HarvestOption {
  move: Move;
  /** "Xây ruộng", "Đổi 3 lúa lấy 1 cá"… */
  label: string;
  /** Tác dụng do engine tính: "−1 gỗ, −1 cá, +1 ruộng, +1 điểm". */
  effect: string;
  group: 'build' | 'trade';
}

/** Việc người chơi chọn được ở lượt này (rỗng khi không tới lượt người). */
export interface HarvestChoices {
  roll: Move | null;
  end: Move | null;
  options: HarvestOption[];
}

interface Props {
  snap: Snapshot;
  params: Record<string, number>;
  /** Tên hiển thị của từng ghế. */
  names: readonly string[];
  choices: HarvestChoices | null;
  onChoose: (move: Move) => void;
  rolling: boolean;
  locale?: Locale;
}

function Village({ p, seat, name, active, target, locale }: { p: HarvestPlayer; seat: number; name: string; active: boolean; target: number; locale: Locale }) {
  const L = play[locale];
  const pct = Math.min(100, Math.round((p.points / Math.max(1, target)) * 100));
  return (
    <li className={`hv-village${active ? ' is-active' : ''}`} style={{ ['--seat' as string]: `var(--p${seat + 1})` }} aria-current={active ? 'true' : undefined}>
      <div className="hv-head">
        <SeatIcon seat={seat} />
        <span className="hv-name">{name}</span>
        <span className="hv-points num">{L.harvestPoints(p.points)}</span>
      </div>
      <div className="hv-meter" role="meter" aria-valuemin={0} aria-valuemax={target} aria-valuenow={p.points} aria-label={`${name}: ${L.harvestPoints(p.points)} / ${target}`}>
        <span style={{ width: `${pct}%` }} />
      </div>
      <dl className="hv-stats">
        <div>
          <dt>{L.harvestStore}</dt>
          <dd>
            {RESOURCES.map((r) => (
              <span key={r} className={`hv-chip hv-${r}`}>
                <span className="num">{p[r]}</span> {varName(r, locale)}
              </span>
            ))}
          </dd>
        </div>
        <div>
          <dt>{L.harvestBuildings}</dt>
          <dd>
            {BUILDINGS.map((b) => (
              <span key={b} className={`hv-chip hv-${b}`}>
                <span className="num">{p[b]}</span> {varName(b, locale)}
              </span>
            ))}
          </dd>
        </div>
      </dl>
    </li>
  );
}

export default function HarvestBoard({ snap, params, names, choices, onChoose, rolling, locale = 'vi' }: Props) {
  const L = play[locale];
  const v = harvestView(snap);
  const active = snap.terminal ? null : snap.current_player;
  const target = params['target'] ?? 10;
  const maxRounds = params['max_rounds'] ?? 30;
  const perTurn = params['actions_per_turn'] ?? 3;
  const builds = choices?.options.filter((o) => o.group === 'build') ?? [];
  const trades = choices?.options.filter((o) => o.group === 'trade') ?? [];
  const inBuild = choices !== null && choices.roll === null;

  return (
    <div className="harvest">
      <div className="dice-row">
        <Dice face={v.roll > 0 ? v.roll : null} rolling={rolling} seat={active} />
        <button type="button" className="btn btn-primary" disabled={!choices?.roll} onClick={() => choices?.roll && onChoose(choices.roll)}>
          {L.roll}
        </button>
        <p className="dice-text">
          {v.roll > 0 ? L.harvestRolled(v.roll) : L.notRolled} · {L.harvestRound(Math.min(v.round, maxRounds), maxRounds)} · {L.harvestTarget(target)}
          {v.phase === 'build' && !snap.terminal ? ` · ${L.harvestActions(v.actions, perTurn)}` : ''}
        </p>
      </div>

      <ul className="hv-villages" aria-label={L.harvestPlayersLabel}>
        {v.players.map((p, i) => (
          <Village key={i} p={p} seat={i} name={names[i] ?? String(i + 1)} active={active === i} target={target} locale={locale} />
        ))}
      </ul>

      {inBuild && (
        <section className="hv-actions" aria-label={L.harvestActionsLabel}>
          {builds.length > 0 && (
            <div className="hv-group" role="group" aria-label={L.harvestBuild}>
              <h3>{L.harvestBuild}</h3>
              {builds.map((o) => (
                <button key={JSON.stringify(o.move)} type="button" className="btn hv-option" onClick={() => onChoose(o.move)}>
                  <span>{o.label}</span>
                  <span className="hv-effect">{o.effect}</span>
                </button>
              ))}
            </div>
          )}
          {trades.length > 0 && (
            <div className="hv-group" role="group" aria-label={L.harvestTrade}>
              <h3>{L.harvestTrade}</h3>
              {trades.map((o) => (
                <button key={JSON.stringify(o.move)} type="button" className="btn btn-sm hv-option" onClick={() => onChoose(o.move)}>
                  <span>{o.label}</span>
                </button>
              ))}
            </div>
          )}
          {builds.length === 0 && trades.length === 0 && <p className="hint">{L.harvestNothing}</p>}
          {choices.end && (
            <div className="hv-end">
              <button type="button" className="btn btn-primary" onClick={() => choices.end && onChoose(choices.end)}>
                {L.harvestEnd}
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
