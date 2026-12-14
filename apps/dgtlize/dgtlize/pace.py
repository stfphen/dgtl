"""The paces. A pace is a cutting rhythm, not a look: how long shots run, how hard the cut
length follows the song's energy, how the edit accelerates into the drop and how long it
holds there. Every pace cuts clean (no transitions, flashes or grades) so the edit is
carried by the in and out points, the order, and how each camera move hands on to the next.

Shot lengths are given in beats and bounded in seconds, so a song the tracker hears in
double time still cuts at a sensible speed.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Pace:
    key: str
    name: str
    tagline: str
    beats: tuple[float, ...]        # shot lengths that read as musical, in beats
    seconds: tuple[float, float]    # hard floor and ceiling on a shot, whatever the tempo
    energy_follow: float            # 0 = steady rhythm, 1 = loud bars cut at the floor
    build_bars: float               # bars before the drop that accelerate into it
    drop_hold: float                # beats the drop shot holds for
    phrase_bias: float              # pull to land cuts on downbeats and 4-bar phrases
    match: float                    # weight of camera-move continuity across a cut
    slow_motion: bool               # may play 50 fps+ footage below real time


PACES: dict[str, Pace] = {
    "drive": Pace(
        key="drive", name="Driving",
        tagline="A cut every beat or two, quicker as the song builds, then a held hit on the drop.",
        beats=(1.0, 2.0), seconds=(0.34, 1.4), energy_follow=0.8, build_bars=2.0,
        drop_hold=2.0, phrase_bias=0.5, match=1.0, slow_motion=False,
    ),
    "flow": Pace(
        key="flow", name="Flowing",
        tagline="Two-beat to bar-long shots, each camera move carried into the next.",
        beats=(2.0, 4.0), seconds=(0.75, 2.8), energy_follow=0.55, build_bars=2.0,
        drop_hold=4.0, phrase_bias=0.8, match=1.4, slow_motion=True,
    ),
    "slow": Pace(
        key="slow", name="Slow burn",
        tagline="Bar-long shots that let each move breathe, tightening only into the drop.",
        beats=(4.0, 8.0), seconds=(1.5, 4.8), energy_follow=0.35, build_bars=2.0,
        drop_hold=8.0, phrase_bias=1.1, match=1.6, slow_motion=True,
    ),
}

DEFAULT = "drive"
LENGTHS = (10.0, 15.0, 30.0, 60.0)


def get(key: str) -> Pace:
    try:
        return PACES[key]
    except KeyError:
        raise ValueError(f"Unknown pace {key!r}. Pick one of: {', '.join(PACES)}") from None


def catalogue() -> list[dict]:
    return [{"key": p.key, "name": p.name, "tagline": p.tagline} for p in PACES.values()]
