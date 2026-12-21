import type { Prayer } from "../core";
import { SkyBackground, StopButton } from "./Card";
import { Icon } from "./icons";

export const BANNER_WIDTH = 430;

/** The alarm itself: a banner at the top of the screen that stays until stopped. */
export function AlarmBanner({
  title,
  detail,
  period,
  onStop,
  motion,
}: {
  title: string;
  detail: string;
  period: Prayer | null;
  onStop: () => void;
  /** Windows: "left" opens out of the left edge, "bottom" rises out of a taskbar below, "top" drops out of one above, "wait" is not shown yet. */
  motion?: "left" | "bottom" | "top" | "wait";
}) {
  return (
    <div class={`banner ${motion ? `banner-${motion}` : ""}`} style={{ width: `${BANNER_WIDTH}px` }}>
      <SkyBackground period={period} />
      <div class="banner-body">
        <span class="banner-icon ring-bell">
          <Icon name="bellRinging" size={26} />
        </span>
        <div class="banner-text">
          <div class="banner-title">{title}</div>
          <div class="banner-detail">{detail}</div>
        </div>
        <StopButton onStop={onStop} />
      </div>
    </div>
  );
}
