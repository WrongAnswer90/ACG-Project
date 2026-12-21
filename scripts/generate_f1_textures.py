"""Generate lived-in, tileable PBR textures for the F1 interior."""
from pathlib import Path
import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parents[1] / "src/assets/textures"
N = 1024
Y, X = np.mgrid[:N, :N].astype(np.float32) + .5
rng = np.random.default_rng(781)


def noise(cells):
    """Smooth periodic value noise with matching image edges."""
    grid = rng.random((cells, cells), dtype=np.float32)
    x, y = X * cells / N, Y * cells / N
    i, j = x.astype(int), y.astype(int)
    u, v = x - i, y - j
    u, v = u*u*(3-2*u), v*v*(3-2*v)
    return ((1-v)*((1-u)*grid[j, i] + u*grid[j, (i+1) % cells])
            + v*((1-u)*grid[(j+1) % cells, i] + u*grid[(j+1) % cells, (i+1) % cells]))


def save(name, channel, pixels):
    Image.fromarray(np.clip(pixels, 0, 255).astype(np.uint8)).save(OUT / f"f1_{name}_{channel}.png")


def smoothstep(edge0, edge1, x):
    t = np.clip((x - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def generate(name, base, roughness, seam=True, tracks=False):
    grain = noise(1024)
    grit = noise(256)
    med = noise(64)
    soft = noise(32)
    broad = noise(10)
    fine = (grain - .5)
    # Four modular panels per repeat. Separate the dark joint from its two lips.
    joint = bevel = wear = scratches = track_mask = rust_spot = smudge_spot = np.zeros_like(X)
    if seam:
        dx, dy = (X + 256) % 512 - 256, (Y + 256) % 512 - 256
        signed = np.where(abs(dx) < abs(dy), dx, dy)
        edge = abs(signed)
        joint = np.exp(-(edge / 1.5) ** 4)
        bevel = np.exp(-((edge - 2.8) / 1.1) ** 2)

        # Restrained cool-grey micro dust along seams (no repeating rust border or corner halos).
        seam_dust = np.exp(-edge / 14.0) * (0.18 + 0.38 * soft + 0.20 * med)
        seam_tight = np.exp(-edge / 5.0) * (0.24 + 0.34 * grit)
        broad_haze = smoothstep(0.54, 0.96, broad) * 0.16

        # Fine micro-scratches across panels (subtle realistic wear).
        for cx, cy, angle, length in rng.uniform([0, 0, 0, 10], [N, N, np.pi, 48], (28, 4)):
            u, v = (X-cx+N/2) % N-N/2, (Y-cy+N/2) % N-N/2
            along = u*np.cos(angle) + v*np.sin(angle)
            across = v*np.cos(angle) - u*np.sin(angle)
            scratches += np.exp(-(along/length)**2 - (across/.72)**2)
        scratches = np.clip(scratches, 0.0, 1.0)

        wear = 0.20 * (
            (seam_dust * 0.68 + seam_tight * 0.42 + broad_haze)
            * (0.55 + 0.30 * grit + 0.15 * grain)
            + 0.38 * scratches
        )

        # Only 2 sparse, asymmetric, very faint stains/specks in the entire 1024x1024 repeat
        # (never on every sub-panel and not locked to seams/corners).
        spot_noise = smoothstep(0.32, 0.88, noise(48)) * (0.55 + 0.45 * grit)
        for sx, sy, rx, ry, amp in [
            (rng.uniform(120, 410), rng.uniform(90, 400), 42.0, 28.0, 0.24),
            (rng.uniform(610, 900), rng.uniform(580, 880), 26.0, 38.0, 0.18),
        ]:
            u, v = (X - sx + N / 2) % N - N / 2, (Y - sy + N / 2) % N - N / 2
            smudge_spot += np.exp(-((u / rx) ** 2 + (v / ry) ** 2)) * spot_noise * amp
        # One tiny, very subtle oxide freckle cluster off-center in the repeat.
        fx, fy = rng.uniform(560, 890), rng.uniform(140, 420)
        u, v = (X - fx + N / 2) % N - N / 2, (Y - fy + N / 2) % N - N / 2
        rust_spot = (
            np.exp(-((u / 20.0) ** 2 + (v / 14.0) ** 2))
            * smoothstep(0.45, 0.90, noise(128))
            * 0.22
        )
        bevel *= np.sign(signed)
    else:
        # Smooth molded equipment: clean bright finish with ultra-light service dust.
        broad_haze = smoothstep(0.50, 0.94, broad) * 0.18
        patches = smoothstep(0.62, 0.94, noise(14)) * (0.24 + 0.32 * soft)
        for cx, cy, angle, length in rng.uniform([0, 0, 0, 10], [N, N, np.pi, 36], (14, 4)):
            u, v = (X-cx+N/2) % N-N/2, (Y-cy+N/2) % N-N/2
            along = u*np.cos(angle) + v*np.sin(angle)
            across = v*np.cos(angle) - u*np.sin(angle)
            scratches += np.exp(-(along/length)**2 - (across/.78)**2)
        scratches = np.clip(scratches, 0.0, 0.8)
        wear = 0.14 * ((broad_haze + patches * 0.42) * (0.60 + 0.40 * grit) + 0.32 * scratches)

    if tracks:
        # Soft organic light-grey wheel wear lanes on the clean resin floor.
        drift = (soft - 0.5) * 14.0
        v_mask = (
            np.exp(-((X - (196.0 + drift)) / 30.0) ** 2)
            + np.exp(-((X - (316.0 + drift)) / 30.0) ** 2)
            + np.exp(-((X - (708.0 - drift)) / 30.0) ** 2)
            + np.exp(-((X - (828.0 - drift)) / 30.0) ** 2)
        )
        h_mask = (
            np.exp(-((Y - 256.0 + (med - 0.5) * 12.0) / 42.0) ** 2) * 0.32
            + np.exp(-((Y - 768.0 + (soft - 0.5) * 12.0) / 46.0) ** 2) * 0.28
        )
        irregular = 0.35 + 0.45 * noise(24) + 0.20 * grit
        tread_tex = 0.82 + 0.18 * np.sin((Y / N) * 2.0 * np.pi * 64.0 + med * 3.8 + grit * 1.6)
        track_mask = np.clip(v_mask * 0.24 * irregular * tread_tex + h_mask * 0.20 * irregular, 0.0, 0.35)
        wear = np.clip(wear + track_mask * 0.28, 0.0, 0.65)

    # Clean, restrained cool-grey panel seam line and subtle bevel highlight.
    tone = fine * 2.4 + (grit - .5) * 1.6 + (soft - .5) * 1.8 + (broad - .5) * 1.8 + bevel * 7.5 - joint * 34.0
    rgb = np.array(base, dtype=np.float32) + tone[..., None]
    # Cool neutral light-grey micro-dust subtraction + sparse light smudge.
    rgb -= wear[..., None] * np.array([14, 13, 12], dtype=np.float32)
    rgb -= smudge_spot[..., None] * np.array([20, 22, 25], dtype=np.float32)
    rgb -= track_mask[..., None] * np.array([11, 10, 9], dtype=np.float32)
    # Very subtle muted oxide tint only on the single sparse micro-spot.
    rust_tint = np.array([154.0, 118.0, 92.0], dtype=np.float32)
    rgb = rgb * (1.0 - rust_spot[..., None]) + rust_tint * rust_spot[..., None]
    save(name, "color", rgb)

    # Subtle matte roughness shift along seams, micro-dust, and track lanes.
    rough = (
        roughness
        + fine * .020
        + (grit - .5) * .018
        + (soft - .5) * .024
        + joint * .14
        + wear * .22
        + smudge_spot * .20
        + rust_spot * .24
        + track_mask * .16
    )
    save(name, "roughness", 255 * np.clip(rough, .28, .88))
    bump = (
        148
        + fine * 2.2
        + (grit - .5) * 1.8
        + (soft - .5) * 1.4
        - joint * 62
        + abs(bevel) * 6.0
        - scratches * 7
        + rust_spot * 6
        - track_mask * 2.5
    )
    save(name, "bump", bump)


def brushed_metal():
    # Long milling strokes with fine cross-grain variation.
    grain = rng.normal(0, 1, (N, 1)) + (noise(1024) - .5) * 2
    save("brushed", "color", 223 + grain * 8)
    save("brushed", "roughness", 235 - abs(grain) * 10)
    save("brushed", "bump", 128 + grain * 15)


if __name__ == "__main__":
    # Keep bright white polymer / light grey resin base while showing clear dust, scuffs & edge rust.
    generate("light_equipment", (237, 240, 243), .36, seam=False)
    generate("white_polymer", (238, 241, 245), .33)
    generate("clean_resin", (234, 238, 242), .48, tracks=True)
    brushed_metal()
