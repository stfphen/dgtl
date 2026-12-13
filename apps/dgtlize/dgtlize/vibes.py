"""The three vibes. Each one is a full edit style: how fast it cuts, what it looks for in
a shot, how it joins shots together, how the picture reacts to the music, and how the
optional waveform overlay is drawn.

Pace is set in seconds, not beats, so a song the tracker hears in double time still
cuts at the right speed. Effect sizes are in pixels at 1080 px wide and scale with
the output.
"""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass(frozen=True)
class Vibe:
    key: str
    name: str
    tagline: str
    cut_seconds: tuple[float, float]      # shortest (loud) to longest (quiet) shot
    downbeat_bias: float                  # pull cuts onto bar lines
    stutter: float                        # chance of a re-trigger burst in loud bars
    speed: str                            # velocity | slow | normal
    transition: str                       # cut | dissolve | glitch
    temperature: float                    # how adventurous the shot order is
    continuity: str                       # match | contrast | clash
    prefer: dict = field(default_factory=dict)   # what it looks for in a shot
    fx: dict = field(default_factory=dict)       # picture reactions, see render.py
    grade: dict = field(default_factory=dict)
    visualizer: str = "bars"              # bars | line | scope


VIBES: dict[str, Vibe] = {
    "hype": Vibe(
        key="hype", name="Hype",
        tagline="Velocity ramps, punch-ins and flashes on every hit.",
        cut_seconds=(0.38, 1.05), downbeat_bias=0.35, stutter=0.22,
        speed="velocity", transition="cut", temperature=0.35, continuity="contrast",
        prefer={"motion": 0.32, "action": 0.28, "composition": 0.15, "quality": 0.2,
                "stability": 0.0, "colorfulness": 0.05},
        fx={"punch": 0.11, "pulse": 0.045, "flash": 0.6, "rgb": 9.0, "shake": 16.0,
            "drift": 0.0, "bloom": 0.0, "echo": 0.0, "grain": 5.0, "glitch": 0.0,
            "fade_in": 0, "fade_out": 0},
        grade={"contrast": 1.16, "saturation": 1.22, "warmth": 0.02, "lift": 0.0,
               "vignette": 0.28},
        visualizer="bars",
    ),
    "cinematic": Vibe(
        key="cinematic", name="Cinematic",
        tagline="Bar-long shots, motion-matched cuts, slow push-ins and a film grade.",
        cut_seconds=(1.25, 3.3), downbeat_bias=1.0, stutter=0.0,
        speed="slow", transition="dissolve", temperature=0.2, continuity="match",
        prefer={"motion": 0.1, "action": 0.08, "composition": 0.34, "quality": 0.3,
                "stability": 0.18, "colorfulness": 0.0},
        fx={"punch": 0.0, "pulse": 0.012, "flash": 0.0, "rgb": 0.0, "shake": 0.0,
            "drift": 0.06, "bloom": 0.35, "echo": 0.0, "grain": 7.0, "glitch": 0.0,
            "fade_in": 10, "fade_out": 14},
        grade={"contrast": 1.06, "saturation": 0.88, "warmth": 0.07, "lift": 0.035,
               "vignette": 0.38},
        visualizer="line",
    ),
    "glitch": Vibe(
        key="glitch", name="Glitch",
        tagline="Stutters, datamosh slices, RGB tears and echo trails on the bass.",
        cut_seconds=(0.27, 0.95), downbeat_bias=0.4, stutter=0.45,
        speed="normal", transition="glitch", temperature=0.5, continuity="clash",
        prefer={"motion": 0.25, "action": 0.3, "composition": 0.2, "quality": 0.15,
                "stability": 0.0, "colorfulness": 0.1},
        fx={"punch": 0.05, "pulse": 0.03, "flash": 0.25, "rgb": 16.0, "shake": 9.0,
            "drift": 0.0, "bloom": 0.0, "echo": 0.65, "grain": 11.0, "glitch": 1.0,
            "fade_in": 0, "fade_out": 0},
        grade={"contrast": 1.3, "saturation": 0.22, "warmth": -0.05, "lift": 0.0,
               "vignette": 0.22, "scanlines": 0.16},
        visualizer="scope",
    ),
}

LENGTHS = (10.0, 15.0, 30.0, 60.0)


def get(key: str) -> Vibe:
    try:
        return VIBES[key]
    except KeyError:
        raise ValueError(f"Unknown vibe {key!r}. Pick one of: {', '.join(VIBES)}") from None


def catalogue() -> list[dict]:
    return [{"key": v.key, "name": v.name, "tagline": v.tagline} for v in VIBES.values()]
