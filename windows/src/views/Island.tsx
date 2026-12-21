import { type CardContent } from "../app";
import { type PrayerEvent, prayerName } from "../core";
import { PrayedButton, ProgressBar, StopButton, TimesStrip, breatheClass } from "./Card";
import { Icon, prayerIcon } from "./icons";
import { currentIslandShape, islandCollapsedSize, isWindows } from "../platform/os";
import { Countdown } from "../app";
import { skyTheme, urgencyColor, urgencyIcon } from "./theme";
import type { ClockHands } from "./analogClock";

/** The island's dimensions. Windows has no notch, so it is a pill that hangs a little below the top edge. */
export const ISLAND = {
  collapsed: { width: 224, height: 30 },
  expandedWidth: 400,
  /** The extra height when open: the details under the bar. */
  detailsHeight: 134,
  detailsHeightRinging: 148,
  /** How far the pill hangs below the top of the screen. */
  gap: 6,
} as const;

/** The height of the bar across the top of the open island, which the details sit under. */
const OPEN_BAR_HEIGHT = 30;
/** Windows: what the details need to be of equal margin all round, which the Mac layout was a little short of. */
const WINDOWS_DETAILS_HEIGHT = { calm: 148, ringing: 158 };

export function islandSize(expanded: boolean, ringing: boolean) {
  if (!expanded) return islandCollapsedSize();
  return {
    width: ISLAND.expandedWidth,
    // Windows gives the details exactly the room they need, so the margin under the strip of times
    // is the same as at its sides.
    height:
      OPEN_BAR_HEIGHT +
      (isWindows() ? (ringing ? WINDOWS_DETAILS_HEIGHT.ringing : WINDOWS_DETAILS_HEIGHT.calm) : ringing ? ISLAND.detailsHeightRinging : ISLAND.detailsHeight),
  };
}

/**
 * A black island at the top of the screen: at rest it shows the next prayer and a countdown, and
 * it opens into the day's timetable when pointed at, or when an alarm rings. While an unprayed
 * prayer's time runs out it shows that prayer instead, counting down to its deadline in the
 * warning's colour.
 */
export function IslandContent({
  content,
  expanded,
  onPrayed = () => {},
  onStop = () => {},
  offset,
  panelTop = 0,
  placing = false,
  clock,
}: {
  content: CardContent;
  expanded: boolean;
  onPrayed?: (event: PrayerEvent) => void;
  onStop?: () => void;
  /** Windows: where the closed island sits within its window, when the window had to be moved back onto the screen. */
  offset?: { x: number; y: number };
  /** Windows: where the top of the open island is in its window, lower than the top when it opens upward from the bottom of the screen. */
  panelTop?: number;
  /** Hidden for an instant while the window is being moved, so the island is never seen out of place. */
  placing?: boolean;
  /** Windows, the analogue clock shape: the hands to draw behind the rest. */
  clock?: ClockHands;
}) {
  const ringing = content.headline.kind === "ringing";
  const size = islandSize(expanded, ringing);
  /** The colour of the part of the day, or of the warning while there is one. */
  const accent = urgencyColor(content.urgency) ?? skyTheme(content.period).glow;
  const warning = content.warning !== null;
  /** Windows: closed, it is the shape the user chose. Open, it is the same island on every system. */
  const closedOnWindows = isWindows() && !expanded;
  const shape = closedOnWindows ? currentIslandShape() : "capsule";
  /** The shapes with room for three lines: icon on top, time left in the middle, prayer at the bottom. */
  const stacked = closedOnWindows && shape !== "capsule";
  const capsule = closedOnWindows && !stacked;
  const next = content.rows.find((row) => row.state === "next");

  return (
    <div
      class={`island ${expanded ? "island-open" : ""} ${capsule ? "island-capsule" : ""} ${stacked ? `island-stacked island-shape-${shape}` : ""} ${placing ? "island-placing" : ""}`}
      style={{
        width: `${size.width}px`,
        height: `${size.height}px`,
        // Closed, it stays where it was in a window that had to move; open, it fills the window.
        // A warning rings the round shapes in its colour, since they have no strip to spill light from.
        ...(stacked && urgencyColor(content.urgency) ? { boxShadow: `inset 0 0 0 2px ${urgencyColor(content.urgency)}` } : {}),
        ...(offset ? { margin: expanded ? `${panelTop}px 0 0 0` : `${offset.y}px 0 0 ${offset.x}px` } : {}),
      }}
    >
      {urgencyColor(content.urgency) && !stacked && (
        // Light spilling from under the island, in the colour of the time left.
        <div
          class={`island-glow ${breatheClass(content.urgency)}`}
          style={{ background: `linear-gradient(to bottom, transparent, ${urgencyColor(content.urgency)}b3)` }}
        />
      )}
      {stacked && <StackedFace content={content} accent={accent} shape={shape} clock={clock} />}
      {!stacked && (
      <div class="island-bar">
        <div class="island-side island-left">
          {content.headline.kind === "upcoming" && (
            <>
              <span style={{ color: accent }} class="island-icon">
                <Icon name={warning ? urgencyIcon(content.urgency) : next ? prayerIcon(next.prayer) : "moonStars"} size={14} />
              </span>
              {/* During a warning, only the prayer's name: the hourglass and the colour say the rest. */}
              <span class="island-title">{warning ? (content.openTitle ?? content.headline.title) : content.headline.title}</span>
            </>
          )}
          {content.headline.kind === "ringing" && (
            <>
              <span style={{ color: accent }} class="island-icon ring-bell">
                <Icon name="bellRinging" size={14} />
              </span>
              <span class="island-title">{content.headline.title}</span>
            </>
          )}
          {content.headline.kind === "unavailable" && <span class="island-title">Namaz</span>}
        </div>
        <div class="island-side island-right">
          {content.headline.kind === "upcoming" && (
            <span class="digits" style={{ color: urgencyColor(content.urgency) ?? "#fff" }}>
              {Countdown.precise(content.remaining)}
            </span>
          )}
          {content.headline.kind === "ringing" && <span>now</span>}
          {content.headline.kind === "unavailable" && <span>No times</span>}
        </div>
      </div>
      )}

      {expanded && (
        <div class="island-details">
          {content.headline.kind === "upcoming" && (
            <>
              <div class="island-caption">
                <span class="dim island-grow">{content.headline.caption}</span>
                <span class="dim">{content.open === null ? `${content.placeName} · ${content.hijriDate}` : content.hijriDate}</span>
                {content.open && (
                  <PrayedButton
                    prayer={content.openTitle ?? prayerName(content.open.prayer)}
                    isUrgent={content.warning !== null}
                    onClick={() => onPrayed(content.open!)}
                  />
                )}
              </div>
              <div class="island-progress">
                <ProgressBar value={content.progress} tint={accent} />
              </div>
            </>
          )}
          {content.headline.kind === "ringing" && (
            <div class="island-ringing">
              <div>
                <div class="island-ring-title">{content.headline.title}</div>
                <div class="dim island-caption-small">{content.headline.caption}</div>
              </div>
              <StopButton onStop={onStop} />
            </div>
          )}
          {content.headline.kind === "unavailable" && (
            <div class="dim island-caption-small">Prayer times can't be worked out here today.</div>
          )}
          {content.rows.length > 0 && (
            <div class="island-strip">
              <TimesStrip rows={content.rows} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}


/**
 * The closed island in a round, square or tall shape: the icon above, the time left in the middle
 * and the prayer's name beneath, all drawn over an analogue clock when that is the shape.
 */
function StackedFace({ content, accent, shape, clock }: { content: CardContent; accent: string; shape: string; clock?: ClockHands }) {
  const next = content.rows.find((row) => row.state === "next");
  const warning = content.warning !== null;
  const kind = content.headline.kind;
  const icon = kind === "ringing" ? "bellRinging" : warning ? urgencyIcon(content.urgency) : next ? prayerIcon(next.prayer) : "moonStars";
  const time = kind === "upcoming" ? Countdown.precise(content.remaining) : kind === "ringing" ? "now" : "No times";
  const name = kind === "unavailable" ? "Namaz" : warning ? (content.openTitle ?? content.headline.title) : content.headline.title;
  return (
    <>
      {shape.startsWith("clock") && clock && <ClockFace hands={clock} accent={accent} shape={shape} />}
      <div class="island-stack">
        <span style={{ color: accent }} class={`island-icon ${kind === "ringing" ? "ring-bell" : ""}`}>
          <Icon name={icon} size={shape === "tall" ? 18 : 16} />
        </span>
        <span class="digits stack-time" style={{ color: urgencyColor(content.urgency) ?? "#fff" }}>
          {time}
        </span>
        <span class="stack-name">{name}</span>
      </div>
    </>
  );
}

/**
 * The clock behind the writing, in one of four designs. The hands are dimmed so the icon, the
 * time left and the prayer's name in front stay the first thing seen, but the hour hand is
 * thick enough to be told from the minute hand at a glance.
 */
function ClockFace({ hands, accent, shape }: { hands: ClockHands; accent: string; shape: string }) {
  const hand = (angle: number, from: number, to: number, width: number, opacity: number, color = "#fff") => (
    <line x1="50" y1={from} x2="50" y2={to} stroke={color} stroke-opacity={opacity} stroke-width={width} stroke-linecap="round" transform={`rotate(${angle} 50 50)`} />
  );
  if (shape === "clockBold") {
    // A plain bright ring and two thick hands, nothing else.
    return (
      <svg class="island-clock" viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="46" fill="none" stroke="#fff" stroke-opacity="0.55" stroke-width="3" />
        {hand(hands.hour, 50, 27, 6, 0.5)}
        {hand(hands.minute, 50, 14, 4.5, 0.42)}
      </svg>
    );
  }
  if (shape === "clockRing") {
    // A ring with a coloured arc that fills as the minute goes by, and two hands.
    const r = 44;
    const length = 2 * Math.PI * r;
    return (
      <svg class="island-clock" viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r={r} fill="none" stroke="#fff" stroke-opacity="0.14" stroke-width="5" />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke={accent}
          stroke-opacity="0.8"
          stroke-width="5"
          stroke-linecap="round"
          stroke-dasharray={`${(hands.second / 360) * length} ${length}`}
          transform="rotate(-90 50 50)"
        />
        {hand(hands.hour, 50, 28, 5.5, 0.5)}
        {hand(hands.minute, 50, 16, 4, 0.42)}
      </svg>
    );
  }
  if (shape === "clockOpen") {
    // An open ring, its gap at the bottom, and hands that end in a round tip.
    const r = 44;
    const length = 2 * Math.PI * r;
    const tip = (angle: number, reach: number, size: number) => <circle cx="50" cy={50 - reach} r={size} fill="#fff" fill-opacity="0.5" transform={`rotate(${angle} 50 50)`} />;
    return (
      <svg class="island-clock" viewBox="0 0 100 100" aria-hidden="true">
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke="#fff"
          stroke-opacity="0.55"
          stroke-width="4.5"
          stroke-linecap="round"
          stroke-dasharray={`${length * 0.85} ${length}`}
          transform="rotate(117 50 50)"
        />
        {hand(hands.hour, 50, 30, 5.5, 0.45)}
        {tip(hands.hour, 30, 4.5)}
        {hand(hands.minute, 50, 18, 4, 0.4)}
        {tip(hands.minute, 18, 3.5)}
      </svg>
    );
  }
  const ticks = Array.from({ length: 12 }, (_, index) => index * 30);
  return (
    <svg class="island-clock" viewBox="0 0 100 100" aria-hidden="true">
      <circle cx="50" cy="50" r="48" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="1.5" />
      {ticks.map((angle) => (
        <line x1="50" y1="5" x2="50" y2={angle % 90 === 0 ? 10 : 8} stroke="rgba(255,255,255,0.34)" stroke-width={angle % 90 === 0 ? 1.8 : 1.1} transform={`rotate(${angle} 50 50)`} />
      ))}
      {hand(hands.hour, 50, 28, 5, 0.46)}
      {hand(hands.minute, 50, 13, 3, 0.4)}
      {hand(hands.second, 58, 10, 1, 0.4, accent)}
    </svg>
  );
}
