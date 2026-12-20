import { useId, useState } from 'react';
import { estimateMs, formatSeconds, levelAllowed, levelEnabled, levelLabel, LEVELS, seatKindLabel, type SeatKind } from '../../engine/bots';
import type { BotLevel } from '../../engine/EngineClient';
import { capitalize, colorName } from '../../engine/ludo';
import { MARK, MNK_LIMITS } from '../../engine/mnk';
import { GAME_IDS, SPECS, type GameId } from '../../engine/specs';
import type { Locale } from '../../i18n';
import { play } from '../../i18n/play';
import type { Thumb } from '../../lib/lineageDetails';
import LineageThumb from '../guide/LineageThumb';
import { seatSymbol } from './icons';
import {
  describeSeats,
  gameTitle,
  ludoPresetDesc,
  ludoPresetLabel,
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
  locale?: Locale;
  /** Hàng công cụ phụ ở trên cùng (ví dụ ván đã lưu, mở tệp ván). */
  tools?: React.ReactNode;
}

/** Hình đại diện của từng game (cùng kiểu thumbnail với sơ đồ phả hệ). */
const GAME_THUMB: Record<GameId, Thumb> = {
  mnk: { kind: 'grid', rows: 7, cols: 7, line: 5 },
  ludo: { kind: 'race', seats: 4, pieces: 4 },
};

/** Bước "trước ván": chọn game, biến thể, số người, đối thủ và ai đi trước. */
export default function GameSetup({ value: s, onChange, onStart, locale = 'vi', tools }: Props) {
  const L = play[locale];
  const uid = useId();
  const g = s.gameId;
  const players = playersOf(s);
  const params = setupParams(s);
  const paramError = paramErrorOf(s, g, locale);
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
  const oppHintId = `${uid}-opp-hint`;
  const colorLabel = (i: number) => capitalize(colorName(i, locale));
  const seatLabel = (i: number) => (g === 'mnk' ? `${MARK[i]}${i === 0 ? L.firstSuffix : ''}` : colorLabel(i));

  function onSubmit(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!paramError) onStart();
  }

  return (
    <form className="setup" onSubmit={onSubmit} noValidate>
      {tools && (
        <div className="setup-tools" role="group" aria-label={L.setupTools}>
          {tools}
        </div>
      )}

      <fieldset className="game-pick">
        <legend>{L.game}</legend>
        <div className="game-cards">
          {GAME_IDS.map((id) => (
            <label key={id} className="game-card">
              <input type="radio" name={`${uid}-game`} value={id} checked={g === id} onChange={() => update({ gameId: id })} />
              <span className="game-card-body">
                <LineageThumb thumb={GAME_THUMB[id]} size={72} />
                <span className="game-card-name">{gameTitle(id, locale)}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {g === 'mnk' ? (
        <>
          <fieldset className="seg">
            <legend>{L.boardSize}</legend>
            {(['3x3', '15x15', 'custom'] as const).map((p) => (
              <label key={p}>
                <input type="radio" name={`${uid}-preset`} checked={s.mnkPreset === p} onChange={() => update({ mnkPreset: p })} />
                <span>{p === 'custom' ? L.custom : MNK_PRESETS[p].label}</span>
              </label>
            ))}
          </fieldset>
          {s.mnkPreset === 'custom' && (
            <div className="setup-block">
              <div className="field-row">
                {(['m', 'n', 'k'] as const).map((key) => (
                  <div className="field" key={key}>
                    <label htmlFor={`${uid}-${key}`}>{key === 'm' ? L.rowsLabel : key === 'n' ? L.colsLabel : L.inRowLabel}</label>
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
                {paramError ?? L.sizeHint(MNK_LIMITS.minSize, MNK_LIMITS.maxSize, MNK_LIMITS.minK)}
              </p>
            </div>
          )}
        </>
      ) : (
        <>
          <fieldset className="seg">
            <legend>{L.playersLegend}</legend>
            {[2, 3, 4].map((n) => (
              <label key={n}>
                <input type="radio" name={`${uid}-players`} checked={s.ludoPlayers === n} onChange={() => update({ ludoPlayers: n })} />
                <span>{L.nPlayers(n)}</span>
              </label>
            ))}
          </fieldset>
          <div className="field setup-block setup-select">
            <label htmlFor={`${uid}-variant`}>{L.rules}</label>
            <select id={`${uid}-variant`} value={s.ludoPreset} aria-describedby={`${uid}-variant-desc`} onChange={(e) => update({ ludoPreset: e.target.value })}>
              {Object.keys(SPECS.ludo.presets).map((name) => (
                <option key={name} value={name}>
                  {ludoPresetLabel(name, locale)}
                </option>
              ))}
            </select>
            <p id={`${uid}-variant-desc`} className="hint">{ludoPresetDesc(s.ludoPreset, locale)}</p>
          </div>
        </>
      )}

      <fieldset className="seg seg-opponent" aria-describedby={oppHintId}>
        <legend>{L.opponent}</legend>
        {(
          [
            ['bot', L.oppBot],
            ['local', L.oppLocal],
            ['online', L.oppOnline],
            ['custom', L.oppCustom],
          ] as const
        ).map(([o, label]) => (
          <label key={o} className={o === 'online' ? 'is-disabled' : undefined}>
            <input
              type="radio"
              name={`${uid}-opponent`}
              checked={opponent === o}
              disabled={o === 'online'}
              onChange={() => {
                if (o === 'custom') setCustomOpen(true);
                else if (o !== 'online') setQuick(o);
              }}
            />
            <span>
              {label}
              {o === 'online' && <small className="soon-badge">{L.comingSoon}</small>}
            </span>
          </label>
        ))}
      </fieldset>
      <p id={oppHintId} className="hint setup-hint">
        {L.opponentHint[opponent]}
      </p>

      {opponent === 'bot' && (
        <>
          <fieldset className="seg">
            <legend>{L.botLevel}</legend>
            {LEVELS.map((l) => (
              <label key={l}>
                <input
                  type="radio"
                  name={`${uid}-level`}
                  checked={level === l}
                  disabled={disabledLevels.includes(l)}
                  onChange={() => setQuick('bot', l)}
                />
                <span>{levelLabel(l, locale)}</span>
              </label>
            ))}
          </fieldset>
          <fieldset className="seg">
            <legend>{g === 'mnk' ? L.youMove : L.youHold}</legend>
            {seats.map((_, i) => (
              <label key={i}>
                <input type="radio" name={`${uid}-me`} checked={humanSeat === i} onChange={() => setQuick('bot', level, i)} />
                <span>
                  {g === 'mnk' ? (i === 0 ? L.moveFirst : L.moveSecond) : <>{seatSymbol(g, i)}&nbsp;{colorLabel(i)}</>}
                </span>
              </label>
            ))}
          </fieldset>
        </>
      )}

      {opponent === 'custom' && (
        <fieldset className="seats">
          <legend>
            {L.seatsLegend} {g === 'ludo' ? L.redFirst : ''}
          </legend>
          {seats.map((k, i) => (
            <div className="seat-row" key={i}>
              <label htmlFor={`${uid}-seat-${i}`}>
                {seatSymbol(g, i)}
                <span>{seatLabel(i)}</span>
              </label>
              <select
                id={`${uid}-seat-${i}`}
                value={k}
                onChange={(e) => setSeats(seats.map((x, j) => (j === i ? (e.target.value as SeatKind) : x)))}
              >
                <option value="human">{L.human}</option>
                {LEVELS.map((l) => (
                  <option key={l} value={l} disabled={disabledLevels.includes(l)}>
                    {seatKindLabel(l, locale)}
                    {disabledLevels.includes(l) ? (levelEnabled(l, g) ? L.tooSlow : L.turnedOff) : ''}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </fieldset>
      )}

      {opponent !== 'local' && slowLevels.length > 0 && (
        <p className="hint setup-hint">
          {L.slowHint(
            slowLevels.map((l) => L.botName(levelLabel(l, locale))).join(', '),
            formatSeconds(estimateMs(slowLevels[0]!, g, params, players), locale),
          )}
        </p>
      )}

      <div className="form-actions setup-actions">
        <button type="submit" className="btn btn-primary btn-lg" disabled={!!paramError}>
          {L.start}
        </button>
      </div>
    </form>
  );
}
