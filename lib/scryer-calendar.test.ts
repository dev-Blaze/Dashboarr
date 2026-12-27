import { BAR_KIND_COLOR } from "@/lib/arr-poster-status";
import { toScryerCalendar } from "@/lib/scryer-calendar";
import { getDateOffset } from "@/lib/utils";
import type { ScryerCalendarRow } from "@/services/scryer-api";

const row = (over: Partial<ScryerCalendarRow> = {}): ScryerCalendarRow => ({
  id: "e1",
  titleId: "t1",
  titleName: "Frieren",
  titleFacet: "anime",
  seasonNumber: "2",
  episodeNumber: "1",
  episodeTitle: "Shall We Go",
  imageUrl: "/images/media/tok/w300",
  titleBackgroundUrl: "/images/media/bg/w1280",
  airDate: getDateOffset(1),
  airDateEstimated: false,
  monitored: true,
  mediaAvailability: { state: "MISSING" },
  ...over,
});
const one = (over?: Partial<ScryerCalendarRow>) => toScryerCalendar([row(over)], "i1", true)[0];

describe("toScryerCalendar", () => {
  it("maps an episode, its premiere and its route", () => {
    expect(one()).toMatchObject({
      kind: "episode",
      subtitle: "S02E01 — Shall We Go",
      premiere: true,
      route: "/scryer-title/t1?instanceId=i1&facet=ANIME",
    });
    expect(one({ seasonNumber: "0" }).premiere).toBe(false);
  });

  it("maps a movie, which has no numbers", () => {
    const movie = { titleFacet: "movie", seasonNumber: null, episodeNumber: null, episodeTitle: null };
    expect(one(movie)).toMatchObject({ kind: "movie", subtitle: "Movie", premiere: false });
    expect(one({ ...movie, airDateEstimated: true }).subtitle).toBe("Movie • Estimated date");
  });

  it("never prints NaN for a text episode number", () => {
    expect(one({ episodeNumber: "SP1" }).subtitle).toBe("SP1 — Shall We Go");
    expect(one({ seasonNumber: null, episodeNumber: null }).subtitle).toBe("Shall We Go");
  });

  it("drops unmonitored entries unless asked, and undated ones always", () => {
    const rows = [row({ monitored: false }), row({ airDate: null })];
    expect(toScryerCalendar(rows, "i1")).toEqual([]);
    expect(toScryerCalendar(rows, "i1", true)).toHaveLength(1);
  });

  it("calls an entry late only once its day is over", () => {
    expect(one({ airDate: getDateOffset(0) }).barColor).toBe(BAR_KIND_COLOR.primary);
    expect(one({ airDate: getDateOffset(-1) }).barColor).toBe(BAR_KIND_COLOR.danger);
    expect(one({ mediaAvailability: { state: "AVAILABLE" } }).barColor).toBe(BAR_KIND_COLOR.success);
    expect(one({ monitored: false }).barColor).toBe(BAR_KIND_COLOR.default);
  });
});
