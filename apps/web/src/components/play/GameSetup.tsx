import { useEffect, useId, useRef, useState } from 'react';
import { estimateMs, formatSeconds, levelAllowed, levelEnabled, levelLabel, PLAYER_LEVELS, seatKindLabel, type SeatKind } from '../../engine/bots';
import type { BotLevel } from '../../engine/EngineClient';
import { capitalize } from '../../engine/ludo';
import { MARK, MNK_LIMITS } from '../../engine/mnk';
import { effectiveParams, hasBots, isBoardGame, isGridGame, SPECS } from '../../engine/specs';
import { symbolOf } from '../../engine/turns';
import type { Locale } from '../../i18n';
import { play } from '../../i18n/play';
import GameBadge from '../ui/GameBadge';
import Icon from '../ui/Icon';
import IconButton from '../ui/IconButton';
import { LevelBars } from '../ui/Meter';
import IconChoice from './IconChoice';
import { GridIcon, seatSymbol } from './icons';
import {
  boardPlayerOptions,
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
  /** Bấm vào hình game: quay lại bước chọn game. */
  onChangeGame: () => void;
  /** Vừa chọn game xong: đưa focus tới nút Bắt đầu. */
  focusOnMount?: boolean;
  locale?: Locale;
  /** Trang luật của game đang chọn. */
  guideHref?: string | undefined;
  /** Thế mở đầu của ván (chỉ ở màn rộng). */
  preview?: React.ReactNode;
}

/** Phần thiết lập của "Ván mới": game đã chọn, rồi biến thể, số người, đối thủ, ai đi trước và nút Bắt đầu. */
export default function GameSetup({ value: s, onChange, onStart, onChangeGame, focusOnMount, locale = 'vi', guideHref, preview }: Props) {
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
  const startRef = useRef<HTMLButtonElement>(null);
  const changeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!focusOnMount) return;
    // Luật tự nhập đang sai thì nút Bắt đầu bị khoá: đưa focus về nút đổi game.
    const target = paramError ? changeRef.current : startRef.current;
    target?.focus({ preventScroll: true });
    // Người chơi có thể đã cuộn xa trong danh sách: về đầu để thấy game và nút Bắt đầu.
    const dialog = target?.closest('dialog');
    if (dialog) dialog.scrollTop = 0;
    else window.scrollTo(0, 0);
  }, []);

  function onSubmit(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!paramError) onStart();
  }

  return (
    <form className="setup" onSubmit={onSubmit} noValidate>
      <div className="setup-main">
        <div className="setup-hero">
          <button ref={changeRef} type="button" className="chosen-game" aria-label={L.changeGame(gameTitle(g, locale))} title={L.changeGameShort} onClick={onChangeGame}>
            <Icon name="chevronLeft" />
            <GameBadge gameId={g} size={48} />
          </button>
          <h2 id={`${uid}-name`} className="chosen-name">{gameTitle(g, locale)}</h2>
          {guideHref && <IconButton icon="book" label={L.rulesOf(gameTitle(g, locale))} href={guideHref} />}
        </div>
        {preview}
      </div>

      <div className="setup-config">
        {g === 'mnk' ? (
          <>
            <IconChoice
              legend={L.boardSize}
              name={`${uid}-preset`}
              value={s.mnkPreset}
              onChange={(p) => update({ mnkPreset: p })}
              options={(['3x3', '15x15', 'custom'] as const).map((p) => {
                const label = p === 'custom' ? L.custom : MNK_PRESETS[p].label;
                return { value: p, label, caption: label, icon: p === 'custom' ? <Icon name="sliders" size={22} /> : <GridIcon n={parseInt(p)} /> };
              })}
            />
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
          <p className="hint">{L.gravityBoard(gravity['m']!, gravity['n']!, gravity['k']!)}</p>
        ) : party ? (
          <>
            <IconChoice
              legend={L.playersLegend}
              name={`${uid}-players`}
              value={partyPlayers}
              onChange={(n) => update(g === 'harvest' ? { harvestPlayers: n } : { ludoPlayers: n })}
              options={[2, 3, 4].map((n) => ({ value: n, label: L.nPlayers(n), icon: <span className="opt-num">{n}</span> }))}
            />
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
          <>
          {boardPlayerOptions(g).length > 1 && (
            <IconChoice
              legend={L.playersLegend}
              name={`${uid}-players`}
              value={players}
              onChange={(n) => update({ boardPlayers: { ...s.boardPlayers, [g]: n } })}
              options={boardPlayerOptions(g).map((n) => ({ value: n, label: L.nPlayers(n), icon: <span className="opt-num">{n}</span> }))}
            />
          )}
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
          </>
        ) : null}

        {!bots && <p className="hint setup-local">{L.localOnly}</p>}

        {bots && (
          <>
            <IconChoice
              legend={L.opponent}
              name={`${uid}-opponent`}
              value={opponent}
              onChange={(o) => (o === 'custom' ? setCustomOpen(true) : setQuick(o))}
              showValue
              describedBy={oppHintId}
              options={[
                { value: 'bot', label: L.oppBot, icon: <Icon name="bot" size={24} /> },
                { value: 'local', label: L.oppLocal, icon: <Icon name="users" size={24} /> },
                { value: 'custom', label: L.oppCustom, icon: <Icon name="sliders" size={24} /> },
              ]}
            />
            <p id={oppHintId} className="sr-only">{L.opponentHint[opponent]}</p>
          </>
        )}

        {bots && opponent === 'bot' && (
          <>
            <IconChoice
              legend={L.botLevel}
              name={`${uid}-level`}
              value={level}
              onChange={(l) => setQuick('bot', l)}
              options={PLAYER_LEVELS.map((l, i) => ({
                value: l,
                label: levelLabel(l, locale),
                caption: levelLabel(l, locale),
                icon: <LevelBars level={i + 1} of={PLAYER_LEVELS.length} />,
                disabled: disabledLevels.includes(l),
              }))}
            />
            <IconChoice
              legend={isGridGame(g) ? L.youMove : L.youHold}
              name={`${uid}-me`}
              value={humanSeat}
              onChange={(i) => setQuick('bot', level, i)}
              showValue
              look="soft"
              options={seats.map((_, i) => ({ value: i, label: isGridGame(g) ? (i === 0 ? L.moveFirst : L.moveSecond) : colorLabel(i), icon: seatSymbol(g, i) }))}
            />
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
          <p className="hint">
            {L.slowHint(
              slowLevels.map((l) => L.botName(levelLabel(l, locale))).join(', '),
              formatSeconds(estimateMs(slowLevels[0]!, g, params, players), locale),
            )}
          </p>
        )}

        <div className="setup-go">
          <button ref={startRef} type="submit" className="btn btn-primary btn-lg" aria-describedby={`${uid}-name`} disabled={!!paramError}>
            <Icon name="play" />
            {L.start}
          </button>
        </div>
      </div>
    </form>
  );
}
