import { useId, useState } from 'react';
import { estimateMs, formatSeconds, LEVEL_LABEL, LEVELS, levelAllowed, levelEnabled, seatKindLabel, type SeatKind } from '../../engine/bots';
import type { BotLevel } from '../../engine/EngineClient';
import { capitalize, colorName } from '../../engine/ludo';
import { MARK, MNK_LIMITS } from '../../engine/mnk';
import { SPECS, type GameId } from '../../engine/specs';
import { seatSymbol } from './icons';
import {
  describeSeats,
  LUDO_PRESET_LABEL,
  MNK_PRESETS,
  paramErrorOf,
  playersOf,
  quickSeats,
  seatsOf,
  setupParams,
  withSeats,
  type Opponent,
  type Settings,
} from './settings';

interface Props {
  value: Settings;
  onChange: (s: Settings) => void;
  onStart: () => void;
  onCancel?: () => void;
  /** Nút phụ cạnh nút bắt đầu (ví dụ mở ván từ tệp). */
  extra?: React.ReactNode;
}

const seatLabel = (g: GameId, i: number) => (g === 'mnk' ? `${MARK[i]}${i === 0 ? ' (đi trước)' : ''}` : capitalize(colorName(i)));

/** Bước "trước ván": chọn game, biến thể, số người, đối thủ và ai đi trước. */
export default function GameSetup({ value: s, onChange, onStart, onCancel, extra }: Props) {
  const uid = useId();
  const g = s.gameId;
  const players = playersOf(s);
  const params = setupParams(s);
  const paramError = paramErrorOf(s);
  const seats = seatsOf(s);
  const detected = describeSeats(seats, g);
  const [customOpen, setCustomOpen] = useState(detected.opponent === 'custom');
  const opponent: Opponent = customOpen ? 'custom' : detected.opponent;
  const { level, humanSeat } = detected;
  const disabledLevels = paramError ? LEVELS.filter((l) => !levelEnabled(l, g)) : LEVELS.filter((l) => !levelAllowed(l, g, params, players));
  const slowLevels = disabledLevels.filter((l) => levelEnabled(l, g));
  const update = (patch: Partial<Settings>) => onChange({ ...s, ...patch });
  const setSeats = (next: SeatKind[]) => onChange(withSeats(s, next));
  const setQuick = (o: Exclude<Opponent, 'custom'>, l: BotLevel = level, h: number = humanSeat) => {
    setCustomOpen(false);
    setSeats(quickSeats(players, o, l, h));
  };
  const errId = `${uid}-param-err`;

  function onSubmit(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!paramError) onStart();
  }

  return (
    <form className="setup" onSubmit={onSubmit} noValidate>
      <fieldset className="seg">
        <legend>Trò chơi</legend>
        {(['mnk', 'ludo'] as const).map((id) => (
          <label key={id}>
            <input type="radio" name={`${uid}-game`} checked={g === id} onChange={() => update({ gameId: id })} />
            <span>{id === 'mnk' ? 'Cờ caro' : 'Cờ cá ngựa'}</span>
          </label>
        ))}
      </fieldset>

      {g === 'mnk' ? (
        <>
          <fieldset className="seg">
            <legend>Cỡ bàn</legend>
            {(['3x3', '15x15', 'custom'] as const).map((p) => (
              <label key={p}>
                <input type="radio" name={`${uid}-preset`} checked={s.mnkPreset === p} onChange={() => update({ mnkPreset: p })} />
                <span>{p === 'custom' ? 'Tuỳ chọn' : MNK_PRESETS[p].label}</span>
              </label>
            ))}
          </fieldset>
          {s.mnkPreset === 'custom' && (
            <div className="setup-block">
              <div className="field-row">
                {(['m', 'n', 'k'] as const).map((key) => (
                  <div className="field" key={key}>
                    <label htmlFor={`${uid}-${key}`}>{key === 'm' ? 'Hàng (m)' : key === 'n' ? 'Cột (n)' : 'Nối (k)'}</label>
                    <input
                      id={`${uid}-${key}`}
                      name={key}
                      autoComplete="off"
                      type="number"
                      inputMode="numeric"
                      min={key === 'k' ? MNK_LIMITS.minK : MNK_LIMITS.minSize}
                      max={MNK_LIMITS.maxSize}
                      value={s.custom[key]}
                      aria-invalid={paramError ? true : undefined}
                      aria-describedby={errId}
                      onChange={(e) => update({ custom: { ...s.custom, [key]: Number(e.target.value) } })}
                    />
                  </div>
                ))}
              </div>
              <p id={errId} className={paramError ? 'error' : 'hint'}>
                {paramError ?? `Cạnh bàn từ ${MNK_LIMITS.minSize} đến ${MNK_LIMITS.maxSize}; k từ ${MNK_LIMITS.minK} đến cạnh lớn nhất.`}
              </p>
            </div>
          )}
        </>
      ) : (
        <>
          <fieldset className="seg">
            <legend>Số người</legend>
            {[2, 3, 4].map((n) => (
              <label key={n}>
                <input type="radio" name={`${uid}-players`} checked={s.ludoPlayers === n} onChange={() => update({ ludoPlayers: n })} />
                <span>{n} người</span>
              </label>
            ))}
          </fieldset>
          <div className="field setup-block">
            <label htmlFor={`${uid}-variant`}>Luật</label>
            <select id={`${uid}-variant`} value={s.ludoPreset} aria-describedby={`${uid}-variant-desc`} onChange={(e) => update({ ludoPreset: e.target.value })}>
              {Object.keys(SPECS.ludo.presets).map((name) => (
                <option key={name} value={name}>
                  {LUDO_PRESET_LABEL[name] ?? name}
                </option>
              ))}
            </select>
            <p id={`${uid}-variant-desc`} className="hint">{SPECS.ludo.presets[s.ludoPreset]?.description}</p>
          </div>
        </>
      )}

      <fieldset className="seg">
        <legend>Đối thủ</legend>
        {(
          [
            ['bot', 'Bot'],
            ['local', 'Người cùng máy'],
            ['custom', 'Tuỳ chỉnh'],
          ] as const
        ).map(([o, label]) => (
          <label key={o}>
            <input
              type="radio"
              name={`${uid}-opponent`}
              checked={opponent === o}
              onChange={() => (o === 'custom' ? setCustomOpen(true) : setQuick(o))}
            />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>

      {opponent === 'bot' && (
        <>
          <fieldset className="seg">
            <legend>Mức bot</legend>
            {LEVELS.map((l) => (
              <label key={l}>
                <input
                  type="radio"
                  name={`${uid}-level`}
                  checked={level === l}
                  disabled={disabledLevels.includes(l)}
                  onChange={() => setQuick('bot', l)}
                />
                <span>{LEVEL_LABEL[l]}</span>
              </label>
            ))}
          </fieldset>
          <fieldset className="seg">
            <legend>{g === 'mnk' ? 'Bạn đi' : 'Bạn cầm'}</legend>
            {seats.map((_, i) => (
              <label key={i}>
                <input type="radio" name={`${uid}-me`} checked={humanSeat === i} onChange={() => setQuick('bot', level, i)} />
                <span>
                  {g === 'mnk' ? (i === 0 ? 'Trước (X)' : 'Sau (O)') : <>{seatSymbol(g, i)}&nbsp;{capitalize(colorName(i))}</>}
                </span>
              </label>
            ))}
          </fieldset>
        </>
      )}

      {opponent === 'custom' && (
        <fieldset className="seats">
          <legend>Từng ghế {g === 'ludo' ? '(đỏ đi trước)' : ''}</legend>
          {seats.map((k, i) => (
            <div className="seat-row" key={i}>
              <label htmlFor={`${uid}-seat-${i}`}>
                {seatSymbol(g, i)}
                <span>{seatLabel(g, i)}</span>
              </label>
              <select
                id={`${uid}-seat-${i}`}
                value={k}
                onChange={(e) => setSeats(seats.map((x, j) => (j === i ? (e.target.value as SeatKind) : x)))}
              >
                <option value="human">Người</option>
                {LEVELS.map((l) => (
                  <option key={l} value={l} disabled={disabledLevels.includes(l)}>
                    {seatKindLabel(l)}
                    {disabledLevels.includes(l) ? (levelEnabled(l, g) ? ' (quá chậm)' : ' (đang tắt)') : ''}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </fieldset>
      )}

      {opponent !== 'local' && slowLevels.length > 0 && (
        <p className="hint">
          {slowLevels.map((l) => `Bot ${LEVEL_LABEL[l]}`).join(', ')} tắt với thiết lập này: bot chạy trên máy bạn, mỗi nước sẽ mất{' '}
          {formatSeconds(estimateMs(slowLevels[0]!, g, params, players))} trở lên.
        </p>
      )}

      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={!!paramError}>
          Bắt đầu
        </button>
        {onCancel && (
          <button type="button" className="btn" onClick={onCancel}>
            Huỷ
          </button>
        )}
        {extra}
      </div>
    </form>
  );
}
