import { useId, useState } from 'react';
import { estimateMs, formatSeconds, levelAllowed, levelEnabled, levelLabel, PLAYER_LEVELS, seatKindLabel, type SeatKind } from '../../engine/bots';
import type { BotLevel } from '../../engine/EngineClient';
import { capitalize } from '../../engine/ludo';
import { MARK, MNK_LIMITS } from '../../engine/mnk';
import { effectiveParams, GAME_IDS, hasBots, isBoardGame, isGridGame, SPECS, type GameId } from '../../engine/specs';
import { symbolOf } from '../../engine/turns';
import type { Locale } from '../../i18n';
import { play } from '../../i18n/play';
import type { Thumb } from '../../lib/lineageDetails';
import LineageThumb from '../guide/LineageThumb';
import { seatSymbol } from './icons';
import {
  boardPresetDesc,
  boardPresetLabel,
  describeSeats,
  gameTitle,
  GRAVITY_PRESET,
  harvestPresetDesc,
  harvestPresetLabel,
  isPartyGame,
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
  'mnk-gravity': { kind: 'grid', rows: 6, cols: 7, line: 4, mark: 'gravity' },
  ludo: { kind: 'race', seats: 4, pieces: 4 },
  harvest: { kind: 'dice', badge: 10 },
  kalah: { kind: 'glyph', glyph: 'kalah' },
  'o-an-quan': { kind: 'glyph', glyph: 'o-an-quan' },
  'dots-and-boxes': { kind: 'glyph', glyph: 'dots-and-boxes' },
  'nine-mens-morris': { kind: 'glyph', glyph: 'nine-mens-morris' },
  reversi: { kind: 'glyph', glyph: 'reversi' },
  draughts: { kind: 'glyph', glyph: 'draughts' },
  'co-ganh': { kind: 'glyph', glyph: 'co-ganh' },
  oware: { kind: 'glyph', glyph: 'oware' },
  breakthrough: { kind: 'glyph', glyph: 'breakthrough' },
  'fox-and-hounds': { kind: 'glyph', glyph: 'fox-and-hounds' },
  chess: { kind: 'glyph', glyph: 'chess' },
  xiangqi: { kind: 'glyph', glyph: 'xiangqi' },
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
  const disabledLevels = paramError ? PLAYER_LEVELS.filter((l) => !levelEnabled(l, g)) : PLAYER_LEVELS.filter((l) => !levelAllowed(l, g, params, players));
  const slowLevels = disabledLevels.filter((l) => levelEnabled(l, g));
  const update = (patch: Partial<Settings>) => onChange({ ...s, ...patch });
  const setSeats = (next: SeatKind[]) => onChange(withSeats(s, next));
  const setQuick = (o: Exclude<Opponent, 'custom'>, l: BotLevel = level, h: number = humanSeat) => {
    setCustomOpen(false);
    setSeats(quickSeats(players, o, l, h));
  };
  const errId = `${uid}-param-err`;
  const oppHintId = `${uid}-opp-hint`;
  const colorLabel = (i: number) => `${capitalize(symbolOf(g, i, locale))}${isBoardGame(g) && i === 0 ? L.firstSuffix : ''}`;
  const seatLabel = (i: number) => (isGridGame(g) ? `${MARK[i]}${i === 0 ? L.firstSuffix : ''}` : colorLabel(i));
  const party = isPartyGame(g);
  const presetLabel = (name: string) => (g === 'harvest' ? harvestPresetLabel(name, locale) : ludoPresetLabel(name, locale));
  const presetDesc = (name: string) => (g === 'harvest' ? harvestPresetDesc(name, locale) : ludoPresetDesc(name, locale));
  const partyPlayers = g === 'harvest' ? s.harvestPlayers : s.ludoPlayers;
  const partyPreset = g === 'harvest' ? s.harvestPreset : s.ludoPreset;
  const gravity = g === 'mnk-gravity' ? effectiveParams('mnk-gravity', { preset: GRAVITY_PRESET }) : null;
  // Game chưa bật bot (GAME_FEATURES): ẩn phần chọn đối thủ, mọi ghế là người.
  const bots = hasBots(g);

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
      ) : gravity ? (
        <p className="hint setup-hint">{L.gravityBoard(gravity['m']!, gravity['n']!, gravity['k']!)}</p>
      ) : party ? (
        <>
          <fieldset className="seg">
            <legend>{L.playersLegend}</legend>
            {[2, 3, 4].map((n) => (
              <label key={n}>
                <input
                  type="radio"
                  name={`${uid}-players`}
                  checked={partyPlayers === n}
                  onChange={() => update(g === 'harvest' ? { harvestPlayers: n } : { ludoPlayers: n })}
                />
                <span>{L.nPlayers(n)}</span>
              </label>
            ))}
          </fieldset>
          <div className="field setup-block setup-select">
            <label htmlFor={`${uid}-variant`}>{L.rules}</label>
            <select
              id={`${uid}-variant`}
              value={partyPreset}
              aria-describedby={`${uid}-variant-desc`}
              onChange={(e) => update(g === 'harvest' ? { harvestPreset: e.target.value } : { ludoPreset: e.target.value })}
            >
              {Object.keys(SPECS[g].presets).map((name) => (
                <option key={name} value={name}>
                  {presetLabel(name)}
                </option>
              ))}
            </select>
            <p id={`${uid}-variant-desc`} className="hint">{presetDesc(partyPreset)}</p>
          </div>
        </>
      ) : isBoardGame(g) && Object.keys(SPECS[g].presets).length > 0 ? (
        <div className="field setup-block setup-select">
          <label htmlFor={`${uid}-variant`}>{L.rules}</label>
          <select
            id={`${uid}-variant`}
            value={s.boardPresets[g]}
            aria-describedby={`${uid}-variant-desc`}
            onChange={(e) => update({ boardPresets: { ...s.boardPresets, [g]: e.target.value } })}
          >
            {Object.keys(SPECS[g].presets).map((name) => (
              <option key={name} value={name}>
                {boardPresetLabel(g, name, locale)}
              </option>
            ))}
          </select>
          <p id={`${uid}-variant-desc`} className="hint">{boardPresetDesc(g, s.boardPresets[g], locale)}</p>
        </div>
      ) : null}

      {!bots && <p className="hint setup-hint setup-local">{L.localOnly}</p>}

      {bots && (
        <>
          <fieldset className="seg seg-opponent" aria-describedby={oppHintId}>
            <legend>{L.opponent}</legend>
            {(
              [
                ['bot', L.oppBot],
                ['local', L.oppLocal],
                ['custom', L.oppCustom],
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
          <p id={oppHintId} className="hint setup-hint">
            {L.opponentHint[opponent]}
          </p>
        </>
      )}

      {bots && opponent === 'bot' && (
        <>
          <fieldset className="seg">
            <legend>{L.botLevel}</legend>
            {PLAYER_LEVELS.map((l) => (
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
            <legend>{isGridGame(g) ? L.youMove : L.youHold}</legend>
            {seats.map((_, i) => (
              <label key={i}>
                <input type="radio" name={`${uid}-me`} checked={humanSeat === i} onChange={() => setQuick('bot', level, i)} />
                <span>
                  {isGridGame(g) ? (i === 0 ? L.moveFirst : L.moveSecond) : <>{seatSymbol(g, i)}&nbsp;{colorLabel(i)}</>}
                </span>
              </label>
            ))}
          </fieldset>
        </>
      )}

      {bots && opponent === 'custom' && (
        <fieldset className="seats">
          <legend>
            {L.seatsLegend} {party ? L.redFirst : ''}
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
                {PLAYER_LEVELS.map((l) => (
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

      {bots && opponent !== 'local' && slowLevels.length > 0 && (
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
