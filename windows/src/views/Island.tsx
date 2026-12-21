import { type CardContent } from "../app";
import { type PrayerEvent, prayerName } from "../core";
import { PrayedButton, ProgressBar, StopButton, TimesStrip, breatheClass } from "./Card";
import { Icon, prayerIcon } from "./icons";
import { currentIslandShape, islandCollapsedSize, isWindows } from "../platform/os";
import { Countdown } from "../app";
import { skyTheme, urgencyColor, urgencyIcon } from "./theme";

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
}) {
  const ringing = content.headline.kind === "ringing";
  const size = islandSize(expanded, ringing);
  /** The colour of the part of the day, or of the warning while there is one. */
  const accent = urgencyColor(content.urgency) ?? skyTheme(content.period).glow;
  const warning = content.warning !== null;
  /** Windows: closed, it is a small capsule, a smaller one, or a circle, as chosen. */
  const capsule = isWindows() && !expanded;
  const shape = capsule ? currentIslandShape() : "capsule";
  const showName = shape === "capsule";
  const showDigits = shape !== "circle";
  const next = content.rows.find((row) => row.state === "next");

  return (
    <div
      class={`island ${expanded ? "island-open" : ""} ${capsule ? "island-capsule" : ""} ${shape === "circle" ? "island-circle" : ""} ${placing ? "island-placing" : ""}`}
      style={{
        width: `${size.width}px`,
        height: `${size.height}px`,
        // Closed, it stays where it was in a window that had to move; open, it fills the window.
        ...(offset ? { margin: expanded ? `${panelTop}px 0 0 0` : `${offset.y}px 0 0 ${offset.x}px` } : {}),
      }}
    >
      {urgencyColor(content.urgency) && (
        // Light spilling from under the island, in the colour of the time left.
        <div
          class={`island-glow ${breatheClass(content.urgency)}`}
          style={{ background: `linear-gradient(to bottom, transparent, ${urgencyColor(content.urgency)}b3)` }}
        />
      )}
      <div class="island-bar">
        <div class="island-side island-left">
          {content.headline.kind === "upcoming" && (
            <>
              <span style={{ color: accent }} class="island-icon">
                <Icon name={warning ? urgencyIcon(content.urgency) : next ? prayerIcon(next.prayer) : "moonStars"} size={14} />
              </span>
              {/* During a warning, only the prayer's name: the hourglass and the colour say the rest. */}
              {showName && <span class="island-title">{warning ? (content.openTitle ?? content.headline.title) : content.headline.title}</span>}
            </>
          )}
          {content.headline.kind === "ringing" && (
            <>
              <span style={{ color: accent }} class="island-icon ring-bell">
                <Icon name="bellRinging" size={14} />
              </span>
              {showName && <span class="island-title">{content.headline.title}</span>}
            </>
          )}
          {content.headline.kind === "unavailable" && (showName || !capsule) && <span class="island-title">Namaz</span>}
        </div>
        {showDigits && (
        <div class="island-side island-right">
          {content.headline.kind === "upcoming" && (
            <span class="digits" style={{ color: urgencyColor(content.urgency) ?? "#fff" }}>
              {Countdown.precise(content.remaining)}
            </span>
          )}
          {content.headline.kind === "ringing" && <span>now</span>}
          {content.headline.kind === "unavailable" && <span>No times</span>}
        </div>
        )}
      </div>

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

