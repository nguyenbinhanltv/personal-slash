"""Persona-Slash headless asset build.

    blender -b --factory-startup -P scripts/blender/build_assets.py -- [--out DIR] [--only NAME --report FILE]
    python  scripts/blender/build_assets.py [...]            # with the `bpy` wheel installed

Normally driven by `pnpm assets:build`, which exports each GLB in its own process.
"""
import argparse
import hashlib
import json
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

from geo import BASIS_INV, Materials, Part, R, Rig, S, T  # noqa: E402

# name: (sRGB hex, mask tint 0..1, emissive, gloss)
MATS = {
    # protagonist
    "coat": ("#20263d", 0.0, 0.0, 0.25),
    "coat_dark": ("#121627", 0.0, 0.0, 0.2),
    "lining": ("#c9d3d8", 0.92, 0.12, 0.2),
    "trim": ("#d9b66a", 0.0, 0.0, 0.9),
    "glow": ("#ffffff", 1.0, 1.0, 0.0),
    "shirt": ("#ece7da", 0.0, 0.0, 0.1),
    "skin": ("#f5d3bd", 0.0, 0.0, 0.05),
    "lip": ("#b5695f", 0.0, 0.0, 0.0),
    "hair": ("#dfe2ec", 0.0, 0.0, 0.35),
    "hair_dark": ("#9aa0b8", 0.12, 0.0, 0.3),
    "hair_tip": ("#e8f0f4", 0.8, 0.12, 0.3),
    "pants": ("#171a29", 0.0, 0.0, 0.1),
    "boot": ("#0e1019", 0.0, 0.0, 0.6),
    "glove": ("#15171f", 0.0, 0.0, 0.4),
    "eye_white": ("#f7f7f5", 0.0, 0.25, 0.0),
    "eye_dark": ("#11131c", 0.0, 0.0, 0.0),
    # masks + weapons
    "parchment": ("#f3e8cd", 0.0, 0.06, 0.1),
    "parchment_shade": ("#d8c79f", 0.0, 0.0, 0.1),
    "jade": ("#2fae86", 0.0, 0.18, 0.5),
    "jade_glow": ("#5dffc4", 0.0, 1.0, 0.0),
    "seal_red": ("#d2382f", 0.0, 0.25, 0.1),
    "wood": ("#4a2f22", 0.0, 0.0, 0.3),
    "midnight": ("#1a2140", 0.0, 0.0, 0.6),
    "silver": ("#cfd8ea", 0.0, 0.05, 1.0),
    "silver_glow": ("#a9c8ff", 0.0, 1.0, 0.0),
    "wrap": ("#2b3560", 0.0, 0.0, 0.1),
    "obsidian": ("#1b1418", 0.0, 0.0, 0.8),
    "obsidian_edge": ("#5a2a30", 0.0, 0.0, 1.0),
    "crimson": ("#b3152a", 0.0, 0.2, 0.6),
    "crimson_glow": ("#ff3b30", 0.0, 1.0, 0.0),
    "bone": ("#e9dcc6", 0.0, 0.0, 0.3),
    # enemies
    "void": ("#191527", 0.0, 0.0, 0.5),
    "void_cloth": ("#2c2444", 0.0, 0.0, 0.1),
    "mirror": ("#bccbe6", 0.0, 0.08, 1.0),
    "mirror_dark": ("#5e6c93", 0.0, 0.0, 1.0),
    "enemy_glow": ("#c79bff", 0.0, 1.0, 0.0),
    "enemy_core": ("#ff4fa0", 0.0, 1.0, 0.0),
    "brass": ("#a88a4d", 0.0, 0.0, 0.9),
    "porcelain": ("#e4e2ee", 0.0, 0.0, 0.5),
    # stage
    "floor_base": ("#2a3138", 0.0, 0.0, 0.3),
    "stone": ("#4c5361", 0.10, 0.0, 0.15),
    "stone_dark": ("#2d323e", 0.10, 0.0, 0.15),
    "stone_light": ("#7f8592", 0.12, 0.0, 0.15),
    "stage_glow": ("#ffffff", 1.0, 0.85, 0.0),
    "wall": ("#a39c8f", 0.08, 0.0, 0.05),
    "wall_dark": ("#665f5a", 0.08, 0.0, 0.05),
    "desk_wood": ("#a3704a", 0.0, 0.0, 0.2),
    "metal": ("#6a7180", 0.0, 0.0, 0.6),
    "board": ("#1f3d35", 0.0, 0.0, 0.1),
    "chalk": ("#e9efe6", 0.0, 0.45, 0.0),
    "glass": ("#c6d8e6", 0.35, 0.3, 1.0),
    "bark": ("#2b2327", 0.0, 0.0, 0.1),
    "leaf": ("#e9e0d8", 0.85, 0.12, 0.0),
    "leaf_light": ("#ffffff", 0.65, 0.3, 0.0),
    "clock_face": ("#d9d2c2", 0.45, 0.35, 0.0),
}


def V(*a):
    return Vector(a)


# ===========================================================================
# Protagonist
# ===========================================================================
def shoe(p, cx, mat, sole, k=1.0):
    """Boot foot: vertical loft whose rings slide forward toward the toe."""
    p.loft([(0.0, 0.043 * k, 0.128 * k, cx, 0.040 * k, 2.6), (0.022 * k, 0.046 * k, 0.132 * k, cx, 0.040 * k, 2.6)], sole, seg=18, sub=1)
    p.loft(
        [
            (0.022 * k, 0.043 * k, 0.126 * k, cx, 0.038 * k, 2.4),
            (0.050 * k, 0.043 * k, 0.112 * k, cx, 0.030 * k, 2.2),
            (0.080 * k, 0.041 * k, 0.078 * k, cx, 0.010 * k, 2.1),
            (0.110 * k, 0.040 * k, 0.055 * k, cx, -0.004 * k, 2.0),
            (0.150 * k, 0.041 * k, 0.050 * k, cx, -0.008 * k, 2.0),
        ],
        mat,
        seg=18,
    )


def fist(p, cx, y, mat, cuff, sx):
    p.loft([(y + 0.085, 0.030, 0.031, cx, 0), (y + 0.05, 0.029, 0.036, cx, 0.004), (y + 0.01, 0.027, 0.043, cx, 0.008, 2.6), (y - 0.025, 0.026, 0.041, cx, 0.012, 2.8), (y - 0.042, 0.020, 0.030, cx, 0.012, 2.4)], mat, seg=14)
    p.tube([(cx - sx * 0.022, y + 0.035, 0.028), (cx - sx * 0.034, y + 0.005, 0.044), (cx - sx * 0.024, y - 0.022, 0.050)], [0.013, 0.012, 0.009], mat, seg=8)
    p.loft([(y + 0.062, 0.034, 0.036, cx, 0), (y + 0.078, 0.037, 0.039, cx, 0)], cuff, seg=14, sub=1)


def build_protagonist(mats):
    g = Rig("prot", mats)
    g.node("prot", extras={"height": 1.75, "kind": "character"})

    g.node("hips", "prot", (0, 0.97, 0))
    g.node("spine", "hips", (0, 1.05, 0))
    # -- torso: a single smooth mesh skinned hips -> spine -> chest
    t = Part()
    t.loft([(0.83, 0.075, 0.066, 0, -0.004), (0.88, 0.122, 0.090, 0, -0.004), (0.94, 0.130, 0.097, 0, -0.004), (1.00, 0.118, 0.088, 0, 0)], "pants", seg=22)
    t.loft(
        [
            (0.965, 0.142, 0.110, 0, 0, 2.1),
            (1.03, 0.121, 0.092, 0, 0, 2.1),
            (1.09, 0.114, 0.087, 0, 0.002, 2.1),
            (1.17, 0.127, 0.098, 0, 0.006, 2.2),
            (1.26, 0.146, 0.110, 0, 0.008, 2.3),
            (1.34, 0.155, 0.107, 0, 0.002, 2.4),
            (1.395, 0.142, 0.089, 0, -0.006, 2.3),
            (1.43, 0.092, 0.066, 0, -0.010, 2.0),
            (1.455, 0.056, 0.052, 0, -0.008, 2.0),
        ],
        "coat",
        seg=28,
        bands=[(0.965, 0.978, "trim")],
    )
    # open collar: shirt V, tie, lapels
    zf = lambda y: 0.115 - max(0, y - 1.28) * 0.27 - max(0, 1.18 - y) * 0.11
    t.sheet(lambda u, v: ((u - 0.5) * 0.115 * (1 - v) ** 0.9 + 0.0, 1.435 - 0.225 * v, zf(1.435 - 0.225 * v) + 0.007 - 0.25 * ((u - 0.5) * 0.115 * (1 - v)) ** 2 * 8), 6, 10, 0.006, "shirt", away=(0, 1.3, -1))
    t.sheet(lambda u, v: ((u - 0.5) * (0.026 + 0.022 * min(v * 1.6, 1) * (1 if v < 0.86 else (1 - v) / 0.14)), 1.415 - 0.24 * v, zf(1.415 - 0.24 * v) + 0.018), 2, 12, 0.008, "lining", away=(0, 1.3, -1))
    t.box((0, 1.418, zf(1.418) + 0.018), (0.032, 0.026, 0.018), "lining", bevel=0.006)
    for s in (-1, 1):
        lap = lambda u, v, s=s: (
            s * (0.010 + 0.062 * (1 - v) ** 0.85 + 0.040 * u * math.sin(math.pi * min(1, v * 0.9 + 0.1)) ** 0.7),
            1.445 - 0.27 * v,
            zf(1.445 - 0.27 * v) + 0.016 - 0.035 * u - 0.020 * (1 - v) * u,
        )
        t.sheet(lap, 4, 12, 0.010, "coat_dark", mat_rim="trim", away=(0, 1.3, -1), rim_u=0.0)
        # shoulder guards
        t.ellipsoid((s * 0.168, 1.395, -0.006), (0.060, 0.050, 0.064), "coat", seg=16, rings=9)
        t.loft([(1.383, 0.064, 0.068, s * 0.170, -0.006), (1.392, 0.064, 0.068, s * 0.170, -0.006)], "trim", seg=18, sub=1)
        # double-breasted buttons
        for k in range(3):
            y = 1.15 - 0.045 * k
            t.ellipsoid((s * 0.043, y, zf(y) + 0.004 - 0.007), (0.009, 0.009, 0.006), "trim", seg=8, rings=6)
    # belt + diagonal strap
    t.loft([(1.012, 0.126, 0.097, 0, 0, 2.1), (1.048, 0.123, 0.094, 0, 0, 2.1)], "boot", seg=26, sub=1)
    t.box((0, 1.030, 0.098), (0.052, 0.044, 0.014), "trim", bevel=0.006)
    t.box((0, 1.030, 0.104), (0.030, 0.022, 0.012), "glow", bevel=0.003)
    for side in (1, -1):
        t.sheet(
            lambda u, v, side=side: (
                -0.128 + 0.262 * v + (u - 0.5) * 0.020,
                1.385 - 0.325 * v + (u - 0.5) * 0.022,
                side * (0.128 * math.sqrt(max(0.02, 1 - ((-0.128 + 0.262 * v) / 0.166) ** 2)) - 0.10 * max(0, 1.17 - (1.385 - 0.325 * v)) - 0.16 * max(0, 1.385 - 0.325 * v - 1.31)),
            ),
            2, 18, 0.008, "boot", mat_rim="trim", away=(0, 1.2, 0),
        )
    # shirt collar, then the high coat collar around it
    t.loft([(1.418, 0.060, 0.058, 0, -0.008), (1.445, 0.054, 0.054, 0, -0.006), (1.482, 0.050, 0.050, 0, -0.003)], "shirt", seg=20)
    def collar(u, v):
        a = math.radians(38 + 284 * u)
        back = 0.5 - 0.5 * math.cos(2 * math.pi * u)
        h = 0.040 + 0.062 * back
        r = 1 + 0.42 * v
        return (0.066 * r * math.sin(a), 1.425 + h * v, -0.008 + 0.060 * r * math.cos(a) - 0.012 * v)
    t.sheet(collar, 26, 4, 0.008, "coat", "lining", "trim", away=(0, 1.46, -0.008))
    # emissive spine sigil (reads from the default third-person camera)
    bz = lambda y: -0.108 + 0.02 * abs(y - 1.27)
    t.prism([(0, 0.080), (0.020, 0.024), (0.060, 0.0), (0.020, -0.024), (0, -0.100), (-0.020, -0.024), (-0.060, 0.0), (-0.020, 0.024)], 0.010, "glow", T(0, 1.275, bz(1.27)))
    t.prism([(0, 0.050), (0.012, 0.014), (0.036, 0.0), (0.012, -0.014), (0, -0.062), (-0.012, -0.014), (-0.036, 0.0), (-0.012, 0.014)], 0.014, "coat_dark", T(0, 1.275, bz(1.27)))
    g.node("torso", "hips", (0, 0.97, 0), t, skin=[("hips", 0.99), ("spine", 1.09), ("chest", 1.22)])
    g.node("chest", "spine", (0, 1.19, 0))
    g.node("socket_trail_back", "chest", (0, 1.27, -0.16), socket=True)

    # -- neck + head
    n = Part()
    n.loft([(1.405, 0.047, 0.046, 0, -0.008), (1.45, 0.041, 0.042, 0, -0.004), (1.53, 0.042, 0.046, 0, 0.0)], "skin", seg=14)
    g.node("neck", "chest", (0, 1.44, -0.006), n)
    h = Part()
    face = [
        (1.498, 0.016, 0.016, 0, 0.066),
        (1.505, 0.030, 0.034, 0, 0.056),
        (1.522, 0.049, 0.062, 0, 0.034),
        (1.548, 0.067, 0.083, 0, 0.016),
        (1.585, 0.078, 0.094, 0, 0.004),
        (1.630, 0.083, 0.098, 0, 0.000),
        (1.675, 0.078, 0.094, 0, -0.004),
        (1.710, 0.058, 0.072, 0, -0.008),
        (1.730, 0.026, 0.034, 0, -0.010),
    ]
    h.loft(face, "skin", seg=28, sub=4)
    h.shard((0, 1.568, 0.100), 0.026, 0.008, "skin", axis=(0, 1, 0.55), seg=4, flat=1.0)
    h.tube([(-0.017, 1.5385, 0.0935), (0, 1.5370, 0.0985), (0.017, 1.5395, 0.0935)], [0.0008, 0.0022, 0.0008], "lip", seg=6)
    for s in (-1, 1):
        h.ellipsoid((s * 0.083, 1.590, -0.002), (0.010, 0.024, 0.014), "skin", seg=8, rings=6)
        ez = lambda x, y: 0.0985 * math.sqrt(max(0.05, 1 - (x / 0.0835) ** 2)) - abs(y - 1.62) * 0.05
        h.sheet(lambda u, v, s=s: (s * (0.016 + 0.040 * u), 1.614 + (0.5 - v) * 0.028 * math.sin(math.pi * (0.12 + 0.76 * u)) + 0.004 * u, ez(0.016 + 0.040 * u, 1.614) + 0.002), 8, 4, 0.002, "eye_white", away=(0, 1.6, -1))
        h.sheet(lambda u, v, s=s: (s * (0.028 + 0.018 * u), 1.615 + (0.5 - v) * 0.027 * math.sin(math.pi * (0.15 + 0.7 * u)), ez(0.028 + 0.018 * u, 1.614) + 0.0035), 5, 4, 0.002, "glow", away=(0, 1.6, -1))
        h.tube([(s * 0.013, 1.624, ez(0.013, 1.62) + 0.003), (s * 0.034, 1.634, ez(0.034, 1.62) + 0.004), (s * 0.060, 1.628, ez(0.060, 1.62) + 0.004)], [0.0014, 0.0032, 0.0014], "eye_dark", seg=6)
    # scalp cap, pulled clear of the face opening
    def cap_warp(v):
        if v.z > 0.02 and v.y < 1.675:
            k = min(1.0, (1.675 - v.y) / 0.03)
            v.z = v.z * (1 - k) + min(v.z, 0.02) * k
        return v
    h.ellipsoid((0, 1.640, -0.012), (0.096, 0.112, 0.114), "hair", seg=28, rings=18, warp=cap_warp)
    rnd = random.Random(7)
    # layered crown + back spikes
    for ring_y, r_scale, count, length, droop, rad in (
        (1.735, 0.55, 7, 0.105, 0.03, 0.026),
        (1.700, 0.92, 11, 0.120, 0.055, 0.029),
        (1.650, 1.04, 11, 0.120, 0.075, 0.029),
        (1.595, 0.98, 9, 0.105, 0.080, 0.025),
    ):
        for i in range(count):
            a = math.radians(-125 + 250 * i / (count - 1)) + rnd.uniform(-0.06, 0.06)
            dx, dz = math.sin(a), -math.cos(a)
            L = length * rnd.uniform(0.85, 1.18)
            x0, z0 = 0.088 * r_scale * dx, -0.012 + 0.104 * r_scale * dz
            h.tube(
                [
                    (x0 * 0.72, ring_y + 0.012, z0 * 0.72),
                    (x0 + dx * L * 0.30, ring_y - droop * 0.25 + 0.012, z0 + dz * L * 0.30),
                    (x0 + dx * L * 0.50, ring_y - droop * 1.15, z0 + dz * L * 0.52),
                    (x0 + dx * L * 0.86, ring_y - droop * 1.95, z0 + dz * L * 0.92),
                ],
                [rad * 0.9, rad * 1.05, rad * 0.55, 0.0008],
                "hair" if (i + count) % 3 else "hair_dark",
                seg=6, sub=5, flat=0.36, up=(dx, 0.2, dz),
            )
    # bangs sweep across the brow; side locks frame the jaw
    for x0, x1, y1, r in ((-0.060, -0.078, 1.598, 0.017), (-0.040, -0.058, 1.612, 0.018), (-0.018, -0.030, 1.622, 0.018), (0.006, 0.004, 1.606, 0.019), (0.030, 0.044, 1.616, 0.018), (0.050, 0.068, 1.606, 0.017), (0.066, 0.086, 1.588, 0.015)):
        zt = 0.098 * math.sqrt(max(0.05, 1 - (x0 / 0.095) ** 2))
        ze = 0.112 * math.sqrt(max(0.05, 1 - (x1 / 0.100) ** 2))
        h.tube([(x0 * 0.55, 1.738, zt * 0.45), (x0, 1.712, zt * 0.93), (0.5 * (x0 + x1) + 0.004, 1.668, ze * 1.05), (x1, y1, ze)], [r * 0.7, r, r * 0.80, 0.001], "hair", seg=6, sub=4, flat=0.40, up=(x0 * 4, 0.1, 1))
    for s in (-1, 1):
        h.tube([(s * 0.078, 1.700, 0.036), (s * 0.097, 1.640, 0.050), (s * 0.095, 1.560, 0.050), (s * 0.080, 1.478, 0.058)], [0.015, 0.020, 0.011, 0.0008], "hair", seg=6, sub=5, flat=0.38, up=(s, 0, 0.4), tip_mat="hair_tip", tip_from=0.72)
    for x1, y1, z1, r in ((0.052, 1.806, -0.020, 0.011), (-0.034, 1.798, -0.040, 0.012), (0.014, 1.796, 0.030, 0.009)):
        h.tube([(x1 * 0.1, 1.738, -0.005), (x1 * 0.45, 1.776, z1 * 0.6), (x1, y1, z1 * 1.7)], [r * 0.9, r, 0.0006], "hair", seg=5, sub=5, flat=0.4, up=(1, 0, 0.3))
    g.node("head", "neck", (0, 1.505, 0.0), h)
    g.node("socket_mask", "head", (0, 1.612, 0.100), socket=True)
    # tail of hair + mask ribbons (secondary motion chains)
    tail = Part()
    tail.tube([(0, 1.600, -0.105), (0, 1.555, -0.150), (0.004, 1.42, -0.170), (-0.004, 1.24, -0.168), (0.002, 1.08, -0.158), (0, 0.93, -0.150)], [0.016, 0.027, 0.030, 0.027, 0.019, 0.001], "hair", seg=8, sub=4, flat=0.55, tip_mat="hair_tip", tip_from=0.70)
    tail.loft([(1.546, 0.024, 0.022, 0, -0.152), (1.566, 0.025, 0.023, 0, -0.148)], "lining", seg=10, sub=1)
    g.node("hair_tail", "head", (0, 1.575, -0.120), tail, skin=[("hair_tail", 1.40), ("hair_tail_low", 1.18)])
    g.node("hair_tail_low", "hair_tail", (0, 1.30, -0.168))
    for s, side in ((-1, "R"), (1, "L")):
        rb = Part()
        rb.sheet(lambda u, v, s=s: (s * (0.020 + 0.050 * v) + (u - 0.5) * 0.034 * (1 - 0.15 * v), 1.625 - 0.46 * v + 0.012 * (u - 0.5) * (1 if v < 0.98 else 2), -0.122 - 0.055 * math.sin(math.pi * v * 0.9)), 2, 12, 0.004, "lining", away=(0, 1.4, 0))
        g.node(f"ribbon_{side}", "head", (s * 0.020, 1.625, -0.120), rb, skin=[(f"ribbon_{side}", 1.47), (f"ribbon_{side}_low", 1.32)])
        g.node(f"ribbon_{side}_low", f"ribbon_{side}", (s * 0.044, 1.40, -0.17))

    # -- arms
    for s, side in ((-1, "R"), (1, "L")):
        cx = s * 0.198
        a = Part()
        a.loft([(1.425, 0.030, 0.034, cx - s * 0.012, -0.006), (1.40, 0.050, 0.053, cx - s * 0.006, -0.006), (1.35, 0.052, 0.054, cx, -0.006), (1.25, 0.046, 0.048, cx, -0.006), (1.15, 0.042, 0.044, cx, -0.006), (1.08, 0.043, 0.046, cx, -0.004), (0.99, 0.050, 0.053, cx, 0), (0.925, 0.060, 0.063, cx, 0)], "coat", seg=18, bands=[(0.920, 0.938, "trim"), (0.962, 0.972, "glow")])
        a.loft([(0.922, 0.055, 0.058, cx, 0), (0.930, 0.050, 0.053, cx, 0)], "lining", seg=18, sub=1)
        a.box((cx + s * 0.049, 1.29, -0.006), (0.010, 0.055, 0.040), "trim", bevel=0.004)
        a.box((cx + s * 0.054, 1.29, -0.006), (0.008, 0.036, 0.022), "glow", bevel=0.003)
        g.node(f"upperarm_{side}", "chest", (cx, 1.395, -0.006), a, skin=[(f"upperarm_{side}", 1.185), (f"forearm_{side}", 1.105)])
        g.node(f"forearm_{side}", f"upperarm_{side}", (cx, 1.145, -0.006))
        hd = Part()
        fist(hd, cx, 0.835, "glove", "boot", s)
        g.node(f"hand_{side}", f"forearm_{side}", (cx, 0.905, 0.0), hd)
    g.node("socket_weapon_R", "hand_R", (-0.198, 0.825, 0.018), rot=R(90, 0, 0), socket=True)
    g.node("socket_weapon_L", "hand_L", (0.198, 0.825, 0.018), rot=R(90, 0, 0), socket=True)

    # -- legs
    for s, side in ((-1, "R"), (1, "L")):
        cx = s * 0.078
        l = Part()
        l.loft([(0.965, 0.050, 0.062, cx, -0.004), (0.90, 0.078, 0.086, cx, -0.004), (0.80, 0.075, 0.082, cx, -0.002), (0.66, 0.061, 0.068, cx, 0.002), (0.53, 0.050, 0.056, cx, 0.004), (0.46, 0.047, 0.054, cx, 0.000), (0.36, 0.049, 0.058, cx, -0.010), (0.28, 0.044, 0.050, cx, -0.010)], "pants", seg=18)
        l.loft([(0.400, 0.061, 0.069, cx, -0.008), (0.38, 0.059, 0.067, cx, -0.010), (0.30, 0.055, 0.062, cx, -0.013), (0.20, 0.044, 0.050, cx, -0.011), (0.12, 0.041, 0.048, cx, -0.007)], "boot", seg=18, bands=[(0.390, 0.401, "trim")])
        l.box((cx, 0.352, 0.056), (0.050, 0.075, 0.018), "coat_dark", bevel=0.008, rot=R(-8))
        l.box((cx, 0.352, 0.064), (0.012, 0.050, 0.012), "glow", bevel=0.003, rot=R(-8))
        for k in range(2):
            l.loft([(0.225 - 0.05 * k, 0.050 - 0.003 * k, 0.056 - 0.003 * k, cx, -0.011), (0.238 - 0.05 * k, 0.050 - 0.003 * k, 0.057 - 0.003 * k, cx, -0.011)], "trim" if k == 0 else "coat_dark", seg=16, sub=1)
        l.loft([(0.735, 0.080, 0.086, cx, 0), (0.755, 0.081, 0.088, cx, 0)], "boot", seg=18, sub=1)
        g.node(f"thigh_{side}", "hips", (cx, 0.915, 0.0), l, skin=[(f"thigh_{side}", 0.535), (f"shin_{side}", 0.445)])
        g.node(f"shin_{side}", f"thigh_{side}", (cx, 0.490, 0.0))
        f = Part()
        shoe(f, cx, "boot", "coat_dark")
        g.node(f"foot_{side}", f"shin_{side}", (cx, 0.095, -0.004), f)

    # -- coat tails: six overlapping panels, two joints each
    panels = {
        "coat_BL": (128, 184, 0.62, 0.30, 0.10),
        "coat_BR": (176, 232, 0.62, 0.30, 0.10),
        "coat_SL": (72, 134, 0.50, 0.24, 0.05),
        "coat_SR": (226, 288, 0.50, 0.24, 0.05),
        "coat_FL": (24, 78, 0.40, 0.17, 0.10),
        "coat_FR": (282, 336, 0.40, 0.17, 0.10),
    }
    for name, (a0, a1, length, flare, point) in panels.items():
        am = math.radians((a0 + a1) / 2)
        top = 1.035
        def pan(u, v, a0=a0, a1=a1, length=length, flare=flare, point=point):
            c = (u - 0.5) * 2
            a = math.radians(a0 + (a1 - a0) * u)
            k = 1 + flare * 2.6 * v**1.25
            y = top - length * v - point * v * (1 - abs(c)) ** 1.2 * 0.9
            fold = 0.010 * v * math.sin(u * math.pi * 3)
            return ((0.128 * k + fold) * math.sin(a), y, (0.100 * k + fold) * math.cos(a) - 0.05 * v * (1 if 90 < a0 < 270 or 90 < a1 < 270 else 0) * v)
        p = Part()
        p.sheet(pan, 10, 14, 0.010, "coat", "lining", "trim", away=(0, 0.8, 0), rim_v=0.05)
        px, pz = 0.126 * math.sin(am), 0.098 * math.cos(am)
        mid = top - length * 0.5
        g.node(name, "hips", (px, 1.02, pz), p, skin=[(name, mid + 0.10), (name + "_low", mid - 0.10)])
        g.node(name + "_low", name, (px * (1 + flare), mid, pz * (1 + flare)))
    return [g]


# ===========================================================================
# Masks + weapons
# ===========================================================================
def mask_shell(p, mat, y0, y1, half_deg, lower=None, upper=None, mat_in="eye_dark", rim="trim", snout=0.0, r=(0.095, 0.113), nu=26, nv=16):
    """Curved half-shell over the face; lower/upper(u) offset the silhouette, u in -1..1."""
    def fn(u, v):
        c = u * 2 - 1
        a = math.radians(half_deg) * c
        lo = y0 + (lower(c) if lower else 0)
        hi = y1 + (upper(c) if upper else 0)
        y = hi + (lo - hi) * v
        shrink = 1 - 1.9 * max(0, abs(y) - 0.035) ** 1.5
        nose = snout * math.exp(-((c / 0.26) ** 2)) * math.exp(-(((y + 0.022) / 0.030) ** 2))
        return (r[0] * shrink * math.sin(a), y, -0.100 + r[1] * shrink * math.cos(a) + nose)
    p.sheet(fn, nu, nv, 0.006, mat, mat_in, rim, away=(0, 0, -0.3))
    return fn


def eye_slit(p, fn_z, mat, x0, x1, y, tilt, thick, z=0.0):
    for s in (-1, 1):
        def f(u, v, s=s):
            x = x0 + (x1 - x0) * u
            yy = y + tilt * u + (0.5 - v) * thick * math.sin(math.pi * min(1, 0.10 + 0.9 * u)) ** 0.8
            return (s * x, yy, fn_z(x) + z)
        p.sheet(f, 8, 2, 0.004, mat, away=(0, 0, -1))


def eye_socket(p, x0, x1, y, tilt, thick):
    """Dark recess behind a glowing slit so the eyes read on pale masks too."""
    eye_slit(p, face_z, "eye_dark", x0 - 0.006, x1 + 0.007, y - 0.001, tilt * 1.15, thick * 2.1, z=-0.0022)


def face_z(x, r=(0.095, 0.113)):
    return -0.100 + r[1] * math.sqrt(max(0.04, 1 - (x / r[0]) ** 2)) + 0.004


def build_masks_and_weapons(mats):
    out = []
    # ---- I. Paper crane -------------------------------------------------
    g = Rig("mask_jade", mats)
    p = Part()
    mask_shell(p, "parchment", -0.030, 0.052, 82, lower=lambda c: 0.014 * abs(c) ** 1.4 - 0.022 * math.exp(-((c / 0.16) ** 2)), upper=lambda c: 0.020 * math.exp(-((c / 0.22) ** 2)) + 0.010 * abs(c) ** 2, rim="jade", snout=0.012)
    p.shard((0, -0.034, 0.040), 0.082, 0.014, "parchment_shade", axis=(0, -0.62, 1), seg=4, belt=0.12, flat=0.7)
    p.shard((0, -0.050, 0.064), 0.036, 0.0066, "jade", axis=(0, -0.72, 1), seg=4, belt=0.12, flat=0.8)
    p.shard((0, 0.052, 0.018), 0.046, 0.011, "seal_red", axis=(0, 1, -0.25), seg=6, belt=0.45, flat=0.55)
    eye_socket(p, 0.018, 0.058, 0.010, 0.012, 0.012)
    eye_slit(p, face_z, "jade_glow", 0.018, 0.058, 0.010, 0.012, 0.012)
    for s in (-1, 1):
        p.tube([(s * 0.012, 0.030, face_z(0.012) + 0.003), (s * 0.040, 0.038, face_z(0.040) + 0.003), (s * 0.072, 0.052, face_z(0.072) + 0.002)], [0.0012, 0.0030, 0.0006], "jade", seg=5)
        for k, (ang, ln, mt) in enumerate(((68, 0.150, "parchment"), (48, 0.128, "jade"), (28, 0.100, "parchment"), (8, 0.074, "jade"))):
            a = math.radians(ang)
            base = V(s * 0.082, 0.004 + 0.014 * (3 - k) * 0.7, -0.060)
            d = V(s * math.cos(a) * 0.80, math.sin(a), -0.55).normalized()
            p.shard(base + d * ln * 0.45, ln, 0.017, mt, axis=d, seg=4, belt=0.38, flat=0.20)
    g.node("mask_jade", None, (0, 0, 0), p, extras={"kind": "mask", "mask": 0})
    out.append(g)
    # ---- II. Night-shade kitsune -----------------------------------------
    g = Rig("mask_katana", mats)
    p = Part()
    mask_shell(p, "midnight", -0.046, 0.056, 80, lower=lambda c: 0.034 * abs(c) ** 1.2 - 0.010 * math.exp(-((c / 0.2) ** 2)), upper=lambda c: 0.016 * abs(c) ** 1.5 - 0.004, rim="silver", snout=0.030)
    eye_slit(p, face_z, "silver_glow", 0.017, 0.064, 0.006, 0.020, 0.011)
    for s in (-1, 1):
        ear = [(-0.030, 0.0), (0.030, 0.0), (0.014, 0.100)]
        p.prism([(s * x, y) for x, y in ear], 0.014, "midnight", T(s * 0.056, 0.046, -0.030) @ R(-14, s * 24, s * -10), "silver")
        p.prism([(s * x * 0.58, y * 0.72 + 0.008) for x, y in ear], 0.018, "silver_glow", T(s * 0.056, 0.046, -0.029) @ R(-14, s * 24, s * -10))
        for k in range(3):
            x0, y0 = 0.034, -0.014 - 0.009 * k
            p.tube([(s * x0, y0, face_z(x0) + 0.006), (s * 0.058, y0 + 0.004 - 0.003 * k, face_z(0.058) + 0.003), (s * 0.080, y0 + 0.012 - 0.006 * k, face_z(0.080) + 0.001)], [0.0008, 0.0020, 0.0004], "silver", seg=5)
    p.shard((0, 0.040, 0.021), 0.052, 0.010, "silver", axis=(0, 1, -0.22), seg=4, belt=0.45, flat=0.5)
    p.ellipsoid((0, -0.022, 0.044), (0.009, 0.006, 0.006), "silver", seg=8, rings=6)
    g.node("mask_katana", None, (0, 0, 0), p, extras={"kind": "mask", "mask": 1})
    out.append(g)
    # ---- III. Crimson oni -------------------------------------------------
    g = Rig("mask_crimson", mats)
    p = Part()
    mask_shell(p, "obsidian", -0.092, 0.058, 84, lower=lambda c: 0.052 * abs(c) ** 1.6, upper=lambda c: 0.010 * abs(c) ** 2, rim="crimson", snout=0.016, nv=20)
    eye_socket(p, 0.016, 0.060, 0.000, 0.022, 0.012)
    eye_slit(p, face_z, "crimson_glow", 0.016, 0.060, 0.000, 0.022, 0.012)
    for s in (-1, 1):
        p.tube([(s * 0.008, 0.012, face_z(0.008) + 0.012), (s * 0.034, 0.026, face_z(0.034) + 0.010), (s * 0.074, 0.050, face_z(0.074) + 0.004)], [0.005, 0.008, 0.002], "crimson", seg=6, flat=0.7)
        p.tube([(s * 0.050, 0.052, -0.004), (s * 0.074, 0.092, 0.014), (s * 0.082, 0.142, 0.010), (s * 0.062, 0.196, -0.022)], [0.017, 0.014, 0.009, 0.0008], "obsidian", seg=8, sub=5, tip_mat="crimson_glow", tip_from=0.62)
        p.shard((s * 0.022, -0.058, 0.010), 0.036, 0.0052, "bone", axis=(s * 0.12, 1, 0.12), seg=5, belt=0.15, flat=1)
        p.shard((s * 0.036, -0.070, 0.000), 0.024, 0.0042, "bone", axis=(s * 0.15, -1, 0.1), seg=5, belt=0.15, flat=1)
        p.tube([(s * 0.066, -0.004, face_z(0.066) + 0.002), (s * 0.058, -0.026, face_z(0.058) + 0.002), (s * 0.066, -0.046, face_z(0.066) - 0.004)], [0.0028, 0.0022, 0.0004], "crimson_glow", seg=5)
    p.sheet(lambda u, v: ((u - 0.5) * 0.074, -0.050 - 0.010 * v - 0.012 * (1 - (2 * u - 1) ** 2), face_z(abs(u - 0.5) * 0.074) + 0.000), 10, 2, 0.004, "crimson_glow", away=(0, 0, -1))
    g.node("mask_crimson", None, (0, 0, 0), p, extras={"kind": "mask", "mask": 2})
    out.append(g)

    # ---- I. Talisman fan --------------------------------------------------
    g = Rig("weapon_fan", mats)
    p = Part()
    n, spread = 13, 64.0
    for i in range(n):
        a0 = math.radians(-spread + 2 * spread * i / n)
        a1 = math.radians(-spread + 2 * spread * (i + 1) / n)
        am = (a0 + a1) / 2
        pol = lambda a, r, x: (x, r * math.cos(a), r * math.sin(a))
        for r0, r1, mt, w in ((0.200, 0.360, "parchment", 0.0), (0.360, 0.480, "jade" if i % 2 else "parchment", 0.0), (0.480, 0.505, "jade_glow", 0.0), (0.505, 0.560, "parchment", 0.030)):
            p.sheet(lambda u, v, r0=r0, r1=r1, w=w: pol(a0 + (a1 - a0) * u, r0 + (r1 - r0) * v + (w * math.sin(math.pi * u) if v > 0.99 else 0), 0.020 * (1 - abs(2 * u - 1)) - 0.010), 2, 1, 0.004, mt, away=(-1, 0.3, 0), smooth=False)
        p.box((0, 0, 0), (0.007, 0.500, 0.014), "wood", m=R(math.degrees(am)) @ T(0.0, 0.250, 0))
        if i % 3 == 1:
            p.box((0, 0, 0), (0.026, 0.110, 0.030), "seal_red", m=R(math.degrees(am)) @ T(0.006, 0.300, 0), bevel=0.002)
    for i in (0, n - 1):
        am = math.radians(-spread if i == 0 else spread)
        p.box((0, 0, 0), (0.018, 0.560, 0.022), "jade", m=R(math.degrees(am)) @ T(0, 0.265, 0), bevel=0.004)
    p.ellipsoid((0, 0, 0), (0.022, 0.018, 0.018), "trim", seg=12, rings=8)
    p.box((0, -0.055, 0), (0.020, 0.13, 0.026), "wood", bevel=0.005)
    for k in range(3):
        p.sheet(lambda u, v, k=k: (0.004 * math.sin(v * 5 + k), -0.115 - 0.20 * v + 0.01 * k, (k - 1) * 0.030 + (u - 0.5) * 0.024), 1, 5, 0.003, "parchment" if k != 1 else "seal_red", away=(-1, 0, 0), smooth=False)
    g.node("weapon_fan", None, (0, 0, 0), p, extras={"kind": "weapon", "mask": 0, "length": 0.59})
    g.node("base", "weapon_fan", (0, 0.24, 0), socket=True)
    g.node("tip", "weapon_fan", (0, 0.60, 0), socket=True)
    out.append(g)

    # ---- II. Katana -------------------------------------------------------
    g = Rig("weapon_katana", mats)
    p = Part()
    p.loft([(-0.150, 0.012, 0.018, 0, 0, 2.6), (0.0, 0.0125, 0.0175, 0, 0, 2.6), (0.150, 0.013, 0.019, 0, 0, 2.6)], "wrap", seg=12, sub=2)
    for i in range(9):
        y = -0.128 + 0.032 * i
        for s in (-1, 1):
            p.box((s * 0.012, y, 0), (0.006, 0.017, 0.017), "silver", rot=R(45), bevel=0.0)
    p.loft([(-0.166, 0.014, 0.020, 0, 0, 2.6), (-0.148, 0.016, 0.022, 0, 0, 2.6)], "silver", seg=12, sub=1)
    p.loft([(0.150, 0.044, 0.052, 0, 0, 3.4), (0.160, 0.044, 0.052, 0, 0, 3.4)], "midnight", seg=20, sub=1)
    p.loft([(0.146, 0.034, 0.041, 0, 0, 3.4), (0.164, 0.034, 0.041, 0, 0, 3.4)], "silver", seg=20, sub=1)
    p.loft([(0.164, 0.010, 0.020), (0.196, 0.009, 0.018)], "trim", seg=10, sub=1)
    st = []
    N = 22
    for i in range(N + 1):
        t = i / N
        y = 0.180 + 0.900 * t
        c = -0.100 * t * t
        w = 0.036 - 0.008 * t
        if t > 0.90:
            k = (t - 0.90) / 0.10
            st.append((y, c - 0.5 * w, c - 0.5 * w + w * (1 - k**1.6)))
        else:
            st.append((y, c - 0.5 * w, c + 0.5 * w))
    p.blade(st, 0.014, 0.0050, "midnight", "silver")
    edge = [(y, zf - 0.0030, zf + 0.0030) for y, _, zf in st]
    p.blade(edge, 0.002, 0.0022, "silver_glow", "silver_glow")
    p.tube([(0, -0.160, 0), (0.01, -0.215, -0.02), (0.0, -0.29, -0.03), (0.01, -0.36, -0.02)], [0.004, 0.006, 0.010, 0.002], "silver", seg=6, tip_mat="silver_glow", tip_from=0.5)
    g.node("weapon_katana", None, (0, 0, 0), p, extras={"kind": "weapon", "mask": 1, "length": 1.08})
    g.node("base", "weapon_katana", (0, 0.24, 0), socket=True)
    g.node("tip", "weapon_katana", (0, 1.08, -0.10), socket=True)
    out.append(g)

    # ---- III. Greatsword ---------------------------------------------------
    g = Rig("weapon_greatsword", mats)
    p = Part()
    p.loft([(-0.300, 0.017, 0.019), (0.0, 0.016, 0.018), (0.160, 0.018, 0.021)], "wood", seg=12, sub=2)
    for i in range(9):
        p.loft([(-0.27 + 0.046 * i, 0.021, 0.023), (-0.252 + 0.046 * i, 0.021, 0.023)], "obsidian", seg=10, sub=1)
    p.shard((0, -0.335, 0), 0.110, 0.034, "crimson", seg=6, belt=0.5, flat=1)
    p.box((0, 0.185, 0), (0.060, 0.060, 0.360), "obsidian", bevel=0.014)
    p.box((0, 0.185, 0), (0.068, 0.026, 0.300), "crimson", bevel=0.004)
    for s in (-1, 1):
        p.shard((0, 0.215, s * 0.200), 0.200, 0.036, "obsidian_edge", axis=(0, 0.9, s * 1.0), seg=4, belt=0.3, flat=0.7)
    prof = [(0.20, -0.100, 0.100), (0.30, -0.118, 0.128), (0.42, -0.102, 0.150), (0.44, -0.128, 0.128), (0.62, -0.122, 0.150), (0.80, -0.108, 0.164), (0.82, -0.136, 0.138), (1.02, -0.130, 0.160), (1.20, -0.112, 0.172), (1.22, -0.142, 0.146), (1.40, -0.128, 0.160), (1.52, -0.090, 0.140), (1.66, -0.010, 0.060), (1.74, 0.020, 0.020)]
    p.blade(prof, 0.050, 0.024, "obsidian", "obsidian_edge", back_edge=True)
    core = [(0.24, 0.0, 0.004), (0.32, -0.020, 0.026), (0.70, -0.016, 0.034), (0.74, -0.030, 0.020), (1.12, -0.018, 0.034), (1.16, -0.028, 0.022), (1.42, -0.006, 0.026), (1.56, 0.010, 0.012)]
    for s in (-1, 1):
        p.prism([(zf, y) for y, zb, zf in core] + [(zb, y) for y, zb, zf in reversed(core)], 0.006, "crimson_glow", T(s * 0.025, 0, 0) @ R(0, -90, 0))
    edge = [(y, zf - 0.007, zf + 0.004) for y, _, zf in prof[:-1]]
    p.blade(edge, 0.004, 0.003, "crimson_glow", "crimson_glow")
    g.node("weapon_greatsword", None, (0, 0, 0), p, extras={"kind": "weapon", "mask": 2, "length": 1.74})
    g.node("base", "weapon_greatsword", (0, 0.32, 0), socket=True)
    g.node("tip", "weapon_greatsword", (0, 1.70, 0), socket=True)
    out.append(g)
    return out


# ===========================================================================
# Enemies
# ===========================================================================
def humanoid(g, d, limbs):
    """Joint skeleton shared by every enemy so one animator drives them all."""
    g.node("hips", d["root"], (0, d["hip"], 0))
    g.node("spine", "hips", (0, d["spine"], 0))
    g.node("chest", "spine", (0, d["chest"], d.get("cz", 0)))
    g.node("torso", "hips", (0, d["hip"], 0), limbs["torso"], skin=[("hips", d["hip"]), ("spine", (d["spine"] + d["chest"]) / 2), ("chest", d["chest"] + 0.02)])
    g.node("neck", "chest", (0, d["neck"], d.get("hz", 0)))
    g.node("head", "neck", (0, d["head"], d.get("hz", 0)), limbs["head"])
    for s, side in ((-1, "R"), (1, "L")):
        ax, lx = s * d["ax"], s * d["lx"]
        b = d["bend"]
        g.node(f"upperarm_{side}", "chest", (ax, d["shoulder"], d.get("cz", 0)), limbs[f"arm_{side}"], skin=[(f"upperarm_{side}", d["elbow"] + b), (f"forearm_{side}", d["elbow"] - b)])
        g.node(f"forearm_{side}", f"upperarm_{side}", (ax, d["elbow"], d.get("cz", 0)))
        g.node(f"hand_{side}", f"forearm_{side}", (ax, d["wrist"], d.get("cz", 0)), limbs[f"hand_{side}"])
        g.node(f"thigh_{side}", "hips", (lx, d["hip"] - 0.04, 0), limbs[f"leg_{side}"], skin=[(f"thigh_{side}", d["knee"] + b), (f"shin_{side}", d["knee"] - b)])
        g.node(f"shin_{side}", f"thigh_{side}", (lx, d["knee"], 0))
        g.node(f"foot_{side}", f"shin_{side}", (lx, d["ankle"], 0), limbs[f"foot_{side}"])


def telegraphs(g, core, melee, ground=(0, 0.02, 0)):
    g.node("telegraph_core", "chest", core, socket=True, extras={"telegraph": "core"})
    g.node("telegraph_melee", "hand_R", melee, socket=True, extras={"telegraph": "melee"})
    g.node("telegraph_ground", g.prefix, ground, socket=True, extras={"telegraph": "ground"})


def build_stalker(mats):
    g = Rig("stalker", mats)
    g.node("stalker", extras={"height": 1.9, "kind": "enemy"})
    rnd = random.Random(21)
    t = Part()
    t.loft([(0.88, 0.055, 0.055), (0.95, 0.105, 0.078), (1.02, 0.088, 0.066), (1.10, 0.066, 0.056), (1.20, 0.086, 0.070, 0, 0.01), (1.32, 0.138, 0.098, 0, 0.02), (1.43, 0.150, 0.092, 0, 0.02), (1.49, 0.080, 0.062, 0, 0.02), (1.53, 0.040, 0.040, 0, 0.03)], "void", seg=16)
    t.shard((0, 1.33, 0.115), 0.24, 0.060, "mirror", axis=(0, 1, 0.12), seg=4, belt=0.55, flat=0.4)
    t.shard((0, 1.34, 0.140), 0.09, 0.022, "enemy_core", axis=(0, 1, 0.12), seg=4, belt=0.5, flat=0.6)
    for s in (-1, 1):
        t.shard((s * 0.080, 1.30, 0.085), 0.20, 0.036, "mirror_dark", axis=(s * 0.35, 1, 0.1), seg=4, belt=0.6, flat=0.4)
        t.shard((s * 0.190, 1.50, 0.00), 0.30, 0.060, "mirror", axis=(s * 0.9, 1, -0.35), seg=4, belt=0.25, flat=0.5)
        t.shard((s * 0.150, 1.48, -0.08), 0.24, 0.044, "mirror_dark", axis=(s * 0.5, 1, -0.8), seg=4, belt=0.25, flat=0.5)
    for k in range(6):
        y = 1.02 + 0.085 * k
        t.shard((0, y, -0.085 - 0.012 * k), 0.13 + 0.02 * k, 0.026, "mirror", axis=(0, 0.6, -1), seg=4, belt=0.25, flat=0.6)
    h = Part()
    h.loft([(1.545, 0.020, 0.030, 0, 0.09), (1.58, 0.052, 0.066, 0, 0.055), (1.65, 0.074, 0.088, 0, 0.035), (1.73, 0.066, 0.080, 0, 0.022), (1.79, 0.030, 0.040, 0, 0.010)], "void", seg=16)
    h.shard((0, 1.66, 0.108), 0.32, 0.084, "mirror", axis=(0, 1, -0.16), seg=6, belt=0.58, flat=0.42)
    for a, b in (((-0.030, 1.71, 0.150), (0.022, 1.63, 0.156)), ((0.022, 1.63, 0.156), (-0.010, 1.57, 0.146)), ((0.022, 1.63, 0.156), (0.052, 1.67, 0.140))):
        h.tube([a, b], [0.0045, 0.0030], "enemy_core", seg=4, sub=1)
    for s in (-1, 1):
        h.shard((s * 0.080, 1.80, -0.01), 0.24, 0.026, "mirror_dark", axis=(s * 0.45, 1, -0.55), seg=4, belt=0.2, flat=0.6)
    L = {"torso": t, "head": h}
    for s, side in ((-1, "R"), (1, "L")):
        ax, lx = s * 0.200, s * 0.078
        a = Part()
        a.loft([(1.47, 0.030, 0.030, ax * 0.9), (1.42, 0.042, 0.042, ax), (1.28, 0.031, 0.032, ax), (1.14, 0.028, 0.030, ax), (1.02, 0.036, 0.038, ax), (0.86, 0.026, 0.026, ax)], "void", seg=12)
        a.shard((ax + s * 0.030, 1.04, 0.0), 0.28, 0.034, "mirror_dark", axis=(s * 0.12, 1, -0.05), seg=4, belt=0.65, flat=0.6)
        L[f"arm_{side}"] = a
        hd = Part()
        big = 1.0 if s < 0 else 0.72
        hd.blade([(-0.10, -0.030, 0.030), (0.06, -0.050, 0.055), (0.30 * big, -0.040, 0.070), (0.32 * big, -0.055, 0.050), (0.62 * big, -0.030, 0.050), (0.94 * big, 0.030, 0.030)], 0.026, 0.013, "mirror", "enemy_glow", back_edge=False, m=T(ax, 0.86, 0) @ R(180, 0, 0) @ S(1, 1, -1))
        L[f"hand_{side}"] = hd
        l = Part()
        l.loft([(0.94, 0.042, 0.052, lx), (0.86, 0.064, 0.070, lx), (0.70, 0.050, 0.056, lx, 0.01), (0.52, 0.036, 0.040, lx, 0.012), (0.44, 0.036, 0.042, lx), (0.32, 0.036, 0.044, lx, -0.012), (0.10, 0.021, 0.024, lx)], "void", seg=12)
        l.shard((lx, 0.52, 0.050), 0.22, 0.034, "mirror", axis=(0, 1, 0.12), seg=4, belt=0.6, flat=0.6)
        l.shard((lx + s * 0.028, 0.78, 0.030), 0.24, 0.036, "mirror_dark", axis=(s * 0.15, 1, 0), seg=4, belt=0.6, flat=0.5)
        L[f"leg_{side}"] = l
        f = Part()
        f.shard((lx, 0.045, 0.060), 0.30, 0.040, "mirror_dark", axis=(0, -0.10, 1), seg=4, belt=0.25, flat=0.8)
        f.shard((lx, 0.070, -0.050), 0.14, 0.024, "void", axis=(0, 0.3, -1), seg=4, belt=0.25, flat=0.8)
        L[f"foot_{side}"] = f
    humanoid(g, dict(root="stalker", hip=0.96, spine=1.04, chest=1.20, neck=1.50, head=1.56, hz=0.03, shoulder=1.43, elbow=1.14, wrist=0.88, ax=0.200, lx=0.078, knee=0.48, ankle=0.10, bend=0.045), L)
    # ragged cloak + orbiting shards
    for name, a0, a1 in (("coat_BL", 120, 186), ("coat_BR", 174, 240)):
        p = Part()
        p.sheet(lambda u, v, a0=a0, a1=a1: ((0.12 + 0.13 * v) * math.sin(math.radians(a0 + (a1 - a0) * u)), 1.44 - 0.95 * v - 0.07 * v * abs(math.sin(u * 9.4)), (0.10 + 0.17 * v) * math.cos(math.radians(a0 + (a1 - a0) * u))), 9, 12, 0.008, "void_cloth", away=(0, 1, 0))
        am = math.radians((a0 + a1) / 2)
        g.node(name, "chest", (0.10 * math.sin(am), 1.42, 0.09 * math.cos(am)), p, skin=[(name, 1.12), (name + "_low", 0.86)])
        g.node(name + "_low", name, (0.16 * math.sin(am), 0.98, 0.15 * math.cos(am)))
    halo = Part()
    for i in range(7):
        a = 2 * math.pi * i / 7
        halo.shard((0.46 * math.cos(a), 1.45 + 0.46 * math.sin(a), -0.32 + 0.05 * rnd.uniform(-1, 1)), rnd.uniform(0.14, 0.24), 0.030, "mirror" if i % 2 else "enemy_glow", axis=(math.cos(a), math.sin(a), 0.1), seg=4, belt=0.4, flat=0.4)
    g.node("halo", "chest", (0, 1.45, -0.32), halo)
    telegraphs(g, (0, 1.34, 0.15), (-0.200, 0.10, 0))
    return g


def build_sentinel(mats):
    g = Rig("sentinel", mats)
    g.node("sentinel", extras={"height": 2.7, "kind": "enemy"})
    t = Part()
    t.loft([(1.02, 0.16, 0.15), (1.12, 0.27, 0.23), (1.24, 0.25, 0.21), (1.36, 0.26, 0.23, 0, 0.01), (1.60, 0.40, 0.31, 0, 0.02, 2.4), (1.86, 0.47, 0.33, 0, 0.02, 2.5), (2.04, 0.40, 0.28, 0, 0.0, 2.3), (2.12, 0.20, 0.18), (2.16, 0.12, 0.12)], "void", seg=24, bands=[(1.20, 1.28, "brass")])
    t.loft([(1.50, 0.35, 0.30, 0, 0.02, 2.4), (1.70, 0.45, 0.345, 0, 0.025, 2.5), (1.90, 0.485, 0.350, 0, 0.02, 2.6), (1.96, 0.460, 0.330, 0, 0.02, 2.6)], "porcelain", seg=24, bands=[(1.49, 1.54, "brass"), (1.925, 1.97, "brass")])
    t.ellipsoid((0, 1.74, 0.335), (0.140, 0.140, 0.070), "brass", seg=20, rings=10)
    t.ellipsoid((0, 1.74, 0.365), (0.100, 0.100, 0.060), "enemy_core", seg=16, rings=8)
    for s in (-1, 1):
        t.loft([(1.92, 0.21, 0.24, s * 0.56, 0), (2.02, 0.22, 0.25, s * 0.55, 0), (2.14, 0.17, 0.19, s * 0.52, 0), (2.20, 0.06, 0.07, s * 0.50, 0)], "porcelain", seg=18, bands=[(1.91, 1.95, "brass")])
        t.shard((s * 0.62, 2.24, 0), 0.36, 0.070, "mirror", axis=(s * 0.6, 1, 0), seg=4, belt=0.25, flat=0.6)
        for k in range(3):
            t.tube([(s * 0.13, 1.44 - 0.05 * k, 0.24), (s * 0.24, 1.46 - 0.05 * k, 0.17)], [0.012, 0.008], "enemy_glow", seg=5, sub=1)
    for k in range(7):  # tasset plates
        a = math.radians(-105 + 35 * k)
        t.box((0.30 * math.sin(a), 0.98, 0.26 * math.cos(a)), (0.17, 0.34, 0.035), "porcelain" if k % 2 else "mirror_dark", bevel=0.012, rot=R(0, math.degrees(a), 0) @ R(-14, 0, 0), taper=0.8)
    # head: a school PA horn staring at you
    h = Part()
    h.loft([(2.14, 0.10, 0.10), (2.24, 0.115, 0.12), (2.40, 0.12, 0.13), (2.50, 0.08, 0.09)], "void", seg=16)
    horn = Part()
    horn.loft([(0.00, 0.055, 0.055), (0.08, 0.075, 0.075), (0.17, 0.125, 0.125), (0.245, 0.205, 0.205), (0.262, 0.215, 0.215)], "brass", seg=28)
    horn.loft([(0.250, 0.192, 0.192), (0.268, 0.192, 0.192)], "eye_dark", seg=28, sub=1)
    horn.loft([(0.262, 0.110, 0.110), (0.276, 0.100, 0.100)], "enemy_glow", seg=24, sub=1)
    horn.ellipsoid((0, 0.27, 0), (0.060, 0.050, 0.060), "enemy_core", seg=14, rings=8)
    h.merge(horn, T(0, 2.345, 0.04) @ R(90, 0, 0))
    for s in (-1, 1):
        h.shard((s * 0.17, 2.52, -0.03), 0.42, 0.045, "mirror", axis=(s * 0.55, 1, -0.2), seg=4, belt=0.22, flat=0.5)
    L = {"torso": t, "head": h}
    for s, side in ((-1, "R"), (1, "L")):
        ax, lx = s * 0.60, s * 0.20
        a = Part()
        a.loft([(2.06, 0.10, 0.10, ax), (1.96, 0.135, 0.135, ax), (1.70, 0.105, 0.110, ax), (1.52, 0.095, 0.100, ax), (1.40, 0.125, 0.130, ax), (1.20, 0.150, 0.155, ax, 0, 2.4), (1.06, 0.130, 0.135, ax, 0, 2.4)], "void", seg=16)
        a.loft([(1.42, 0.145, 0.150, ax, 0, 2.6), (1.24, 0.170, 0.175, ax, 0, 2.6), (1.12, 0.155, 0.160, ax, 0, 2.6)], "porcelain", seg=16, sub=2, bands=[(1.10, 1.16, "brass"), (1.36, 1.43, "brass")])
        L[f"arm_{side}"] = a
        hd = Part()
        hd.loft([(1.08, 0.085, 0.09, ax), (0.98, 0.115, 0.125, ax, 0.02, 2.8), (0.88, 0.105, 0.115, ax, 0.03, 2.8), (0.83, 0.06, 0.07, ax, 0.03)], "void", seg=14)
        if s < 0:  # bell hammer, held forward
            m = T(ax, 0.94, 0.04) @ R(90, 0, 0)
            hd.merge(Part().tube([(0, -0.55, 0), (0, 1.02, 0)], [0.032, 0.032], "brass", seg=10, sub=1), m)
            bell = Part()
            bell.loft([(-0.34, 0.27, 0.27), (-0.31, 0.275, 0.275), (-0.18, 0.20, 0.20), (0.05, 0.165, 0.165), (0.20, 0.12, 0.12), (0.27, 0.04, 0.04)], "brass", seg=24, bands=[(-0.30, -0.24, "enemy_glow")])
            bell.loft([(-0.36, 0.20, 0.20), (-0.33, 0.22, 0.22)], "enemy_core", seg=24, sub=1)
            hd.merge(bell, m @ T(0, 1.05, 0.02) @ R(-90, 0, 0))
        else:  # round mirror shield
            sh = Part()
            sh.loft([(-0.03, 0.50, 0.50), (0.0, 0.56, 0.56), (0.035, 0.52, 0.52)], "brass", seg=40, sub=1)
            sh.loft([(0.02, 0.46, 0.46), (0.055, 0.40, 0.40), (0.075, 0.18, 0.18)], "mirror", seg=40, sub=1, smooth=False)
            for i in range(8):
                a8 = 2 * math.pi * i / 8
                sh.shard((0.58 * math.cos(a8), 0.0, 0.58 * math.sin(a8)), 0.26, 0.050, "mirror_dark" if i % 2 else "enemy_glow", axis=(math.cos(a8), 0, math.sin(a8)), seg=4, belt=0.25, flat=0.6)
            for pts in (((-0.10, 0.082, 0.05), (0.16, 0.074, 0.20), (0.30, 0.062, 0.32)), ((-0.10, 0.082, 0.05), (-0.24, 0.072, -0.20)), ((-0.10, 0.082, 0.05), (0.10, 0.078, -0.26))):
                sh.tube(list(pts), [0.008, 0.007, 0.003][: len(pts)], "enemy_core", seg=4, sub=1)
            hd.merge(sh, T(ax + 0.22, 1.06, 0.04) @ R(0, 0, -90))
        L[f"hand_{side}"] = hd
        l = Part()
        l.loft([(1.04, 0.11, 0.12, lx), (0.94, 0.15, 0.16, lx), (0.72, 0.125, 0.135, lx), (0.56, 0.105, 0.115, lx), (0.48, 0.115, 0.125, lx), (0.30, 0.140, 0.150, lx, -0.01, 2.4), (0.14, 0.120, 0.130, lx)], "void", seg=16)
        l.loft([(0.50, 0.125, 0.140, lx, 0.01, 2.6), (0.32, 0.158, 0.170, lx, 0, 2.6), (0.16, 0.148, 0.160, lx, 0, 2.6)], "porcelain", seg=16, sub=2, bands=[(0.14, 0.20, "brass")])
        l.shard((lx, 0.58, 0.125), 0.26, 0.075, "mirror", axis=(0, 1, 0.1), seg=4, belt=0.6, flat=0.6)
        L[f"leg_{side}"] = l
        f = Part()
        shoe(f, lx, "void", "brass", k=1.75)
        L[f"foot_{side}"] = f
    humanoid(g, dict(root="sentinel", hip=1.06, spine=1.20, chest=1.48, neck=2.10, head=2.20, shoulder=1.98, elbow=1.46, wrist=1.06, ax=0.60, lx=0.20, knee=0.54, ankle=0.17, bend=0.08), L)
    halo = Part()
    halo.ring(0.62, 0.66, -0.015, 0.015, "enemy_glow", seg=48, a0=20, a1=340, m=T(0, 2.10, -0.42) @ R(90, 0, 0))
    halo.ring(0.74, 0.77, -0.015, 0.015, "brass", seg=48, a0=110, a1=430, m=T(0, 2.10, -0.42) @ R(90, 0, 0))
    g.node("halo", "chest", (0, 2.10, -0.42), halo)
    telegraphs(g, (0, 1.74, 0.42), (-0.60, 0.94, 1.10))
    return g


def build_guardian(mats):
    g = Rig("guardian", mats)
    g.node("guardian", extras={"height": 4.3, "kind": "boss", "phases": 3})
    rnd = random.Random(77)
    t = Part()
    t.loft([(1.95, 0.20, 0.18), (2.10, 0.33, 0.26), (2.26, 0.27, 0.21), (2.42, 0.25, 0.20), (2.62, 0.33, 0.26, 0, 0.02), (2.90, 0.48, 0.34, 0, 0.03, 2.3), (3.14, 0.52, 0.33, 0, 0.01, 2.4), (3.30, 0.36, 0.24), (3.38, 0.16, 0.15), (3.46, 0.11, 0.11)], "void", seg=26)
    t.loft([(2.20, 0.300, 0.235), (2.32, 0.285, 0.225)], "brass", seg=26, sub=1)
    # cuirass: overlapping mirror plates round a cracked core
    for s in (-1, 1):
        for k in range(4):
            t.shard((s * (0.17 + 0.05 * k), 3.06 - 0.17 * k, 0.33 - 0.030 * k), 0.50 - 0.05 * k, 0.125, "porcelain" if k % 2 == 0 else "mirror", axis=(s * 0.55, 1, 0.10), seg=4, belt=0.62, flat=0.36)
        t.loft([(3.10, 0.24, 0.27, s * 0.70, 0), (3.24, 0.27, 0.30, s * 0.68, 0), (3.40, 0.21, 0.23, s * 0.63, 0), (3.48, 0.07, 0.08, s * 0.60, 0)], "porcelain", seg=20, bands=[(3.09, 3.14, "brass")])
        for k in range(3):
            t.shard((s * (0.80 + 0.07 * k), 3.46 + 0.05 * k, -0.08 * k), 0.74 - 0.12 * k, 0.085, "mirror" if k % 2 == 0 else "mirror_dark", axis=(s * (0.75 + 0.25 * k), 1, -0.25 * k), seg=4, belt=0.22, flat=0.5)
        t.tube([(s * 0.10, 2.46, 0.24), (s * 0.24, 2.62, 0.26), (s * 0.30, 2.86, 0.30)], [0.010, 0.014, 0.004], "enemy_glow", seg=5)
    t.shard((0, 2.92, 0.36), 0.50, 0.130, "brass", axis=(0, 1, 0.05), seg=6, belt=0.55, flat=0.45)
    t.shard((0, 2.92, 0.40), 0.36, 0.085, "enemy_glow", axis=(0, 1, 0.05), seg=6, belt=0.55, flat=0.5)
    # head: a hand-mirror face in an ornate frame
    h = Part()
    h.loft([(3.46, 0.08, 0.10, 0, 0.02), (3.56, 0.14, 0.16, 0, 0.02), (3.76, 0.165, 0.185), (3.94, 0.12, 0.14), (4.02, 0.05, 0.06)], "void", seg=18)
    frame = lambda k, z, dy=0.0: [(k * 0.185 * math.cos(2 * math.pi * i / 28) * (1 - 0.18 * max(0, -math.sin(2 * math.pi * i / 28))), dy + k * 0.275 * math.sin(2 * math.pi * i / 28)) for i in range(28)]
    h.prism(frame(1.12, 0), 0.07, "brass", T(0, 3.76, 0.165))
    h.prism(frame(0.96, 0), 0.03, "mirror", T(0, 3.76, 0.198))
    h.prism([(-0.105, 0.030), (-0.030, 0.012), (-0.026, -0.004), (-0.100, 0.006)], 0.02, "enemy_core", T(0, 3.79, 0.213))
    h.prism([(0.105, 0.030), (0.100, 0.006), (0.026, -0.004), (0.030, 0.012)], 0.02, "enemy_core", T(0, 3.79, 0.213))
    for a, b, c in (((0.02, 3.98, 0.216), (0.05, 3.86, 0.216), (0.015, 3.80, 0.216)), ((0.015, 3.76, 0.216), (0.06, 3.66, 0.216), (0.03, 3.56, 0.216))):
        h.tube([a, b, c], [0.003, 0.006, 0.002], "eye_dark", seg=4, sub=1)
    for i in range(5):
        a = math.radians(-52 + 26 * i)
        h.shard((0.30 * math.sin(a), 3.80 + 0.34 * math.cos(a), 0.12), 0.34 - 0.05 * abs(i - 2), 0.040, "mirror" if i % 2 == 0 else "brass", axis=(math.sin(a), math.cos(a), -0.15), seg=4, belt=0.25, flat=0.6)
    L = {"torso": t, "head": h}
    for s, side in ((-1, "R"), (1, "L")):
        ax, lx = s * 0.74, s * 0.21
        a = Part()
        a.loft([(3.30, 0.10, 0.10, ax), (3.18, 0.145, 0.150, ax), (2.90, 0.110, 0.115, ax), (2.66, 0.085, 0.090, ax), (2.46, 0.115, 0.120, ax), (2.20, 0.095, 0.100, ax), (2.02, 0.070, 0.075, ax)], "void", seg=16)
        a.loft([(2.58, 0.125, 0.135, ax, 0, 2.4), (2.40, 0.145, 0.155, ax, 0, 2.4), (2.12, 0.105, 0.115, ax, 0, 2.4)], "porcelain", seg=16, sub=2, bands=[(2.10, 2.17, "brass"), (2.52, 2.59, "brass")])
        a.shard((ax + s * 0.12, 2.52, -0.05), 0.60, 0.080, "mirror", axis=(s * 0.30, 1, -0.25), seg=4, belt=0.3, flat=0.4)
        L[f"arm_{side}"] = a
        hd = Part()
        hd.loft([(2.04, 0.060, 0.065, ax), (1.94, 0.080, 0.095, ax, 0.01, 2.6), (1.84, 0.074, 0.090, ax, 0.02, 2.6), (1.79, 0.04, 0.05, ax, 0.02)], "void", seg=14)
        if s < 0:
            m = T(ax, 1.89, 0.03) @ R(90, 0, 0)
            sw = Part()
            sw.tube([(0, -0.50, 0), (0, 0.36, 0)], [0.036, 0.040], "brass", seg=10, sub=1)
            sw.shard((0, -0.56, 0), 0.24, 0.070, "enemy_glow", seg=6, belt=0.5, flat=1)
            for q in (-1, 1):
                sw.shard((0, 0.40, q * 0.24), 0.50, 0.070, "brass", axis=(0, 0.5, q), seg=4, belt=0.25, flat=0.6)
            sw.blade([(0.36, -0.10, 0.12), (0.60, -0.17, 0.21), (0.96, -0.13, 0.27), (1.00, -0.19, 0.20), (1.50, -0.16, 0.27), (1.54, -0.21, 0.21), (2.00, -0.15, 0.25), (2.34, -0.05, 0.17), (2.66, 0.05, 0.05)], 0.085, 0.040, "mirror", "enemy_glow", back_edge=False)
            for y in (0.80, 1.22, 1.70):
                sw.tube([(0.043, y, -0.06), (0.043, y + 0.16, 0.06), (0.041, y + 0.24, 0.01)], [0.004, 0.010, 0.003], "eye_dark", seg=4, sub=1)
            hd.merge(sw, m)
        else:
            for k in range(4):
                hd.shard((ax + s * 0.02, 1.72 - 0.02 * abs(k - 1.5), -0.06 + 0.045 * k), 0.38, 0.026, "mirror", axis=(s * 0.10, -1, 0.10 * (k - 1)), seg=4, belt=0.2, flat=0.8)
        L[f"hand_{side}"] = hd
        l = Part()
        l.loft([(2.02, 0.12, 0.13, lx), (1.88, 0.165, 0.180, lx), (1.52, 0.130, 0.145, lx), (1.14, 0.095, 0.105, lx), (1.00, 0.100, 0.115, lx), (0.72, 0.105, 0.125, lx, -0.02), (0.26, 0.066, 0.075, lx)], "void", seg=16)
        l.loft([(1.02, 0.115, 0.135, lx, 0.01, 2.5), (0.74, 0.130, 0.150, lx, -0.01, 2.5), (0.28, 0.088, 0.098, lx, 0, 2.5)], "porcelain", seg=16, sub=2, bands=[(0.26, 0.34, "brass")])
        l.shard((lx, 1.12, 0.125), 0.56, 0.095, "mirror", axis=(0, 1, 0.10), seg=4, belt=0.55, flat=0.6)
        L[f"leg_{side}"] = l
        f = Part()
        shoe(f, lx, "void", "brass", k=2.0)
        L[f"foot_{side}"] = f
    humanoid(g, dict(root="guardian", hip=2.04, spine=2.24, chest=2.60, neck=3.38, head=3.50, shoulder=3.20, elbow=2.62, wrist=2.02, ax=0.74, lx=0.21, knee=1.08, ankle=0.24, bend=0.10), L)
    # robe panels
    for name, a0, a1, ln in (("coat_BL", 118, 186, 1.62), ("coat_BR", 174, 242, 1.62), ("coat_SL", 62, 124, 1.35), ("coat_SR", 236, 298, 1.35), ("coat_FL", 18, 66, 1.05), ("coat_FR", 294, 342, 1.05)):
        def pan(u, v, a0=a0, a1=a1, ln=ln):
            a = math.radians(a0 + (a1 - a0) * u)
            k = 1 + 1.15 * v**1.2
            return ((0.300 * k + 0.03 * v * math.sin(u * 12)) * math.sin(a), 2.20 - ln * v - 0.16 * v * (1 - abs(2 * u - 1)), (0.240 * k + 0.03 * v * math.sin(u * 12)) * math.cos(a))
        p = Part()
        p.sheet(pan, 12, 14, 0.022, "void_cloth", "void", "brass", away=(0, 1.6, 0), rim_v=0.07)
        am = math.radians((a0 + a1) / 2)
        g.node(name, "hips", (0.29 * math.sin(am), 2.18, 0.23 * math.cos(am)), p, skin=[(name, 1.62), (name + "_low", 1.18)])
        g.node(name + "_low", name, (0.42 * math.sin(am), 1.42, 0.34 * math.cos(am)))
    # clock halo behind the shoulders
    halo = Part()
    m = T(0, 3.30, -0.62) @ R(90, 0, 0)
    halo.ring(0.98, 1.05, -0.03, 0.03, "brass", seg=72, a0=14, a1=346, m=m)
    halo.ring(0.88, 0.905, -0.02, 0.02, "enemy_glow", seg=72, a0=60, a1=400, m=m)
    for i in range(12):
        a = 2 * math.pi * i / 12
        r = 1.24 if i % 3 else 1.36
        halo.shard((r * math.cos(a), 3.30 + r * math.sin(a), -0.62), 0.34 if i % 3 else 0.60, 0.062, "mirror" if i % 3 else "enemy_glow", axis=(math.cos(a), math.sin(a), 0), seg=4, belt=0.3, flat=0.4)
    g.node("halo", "chest", (0, 3.30, -0.62), halo)
    # phase 2: six floating blade-wings / phase 3: crown, core rupture, crimson cracks
    for s, side in ((-1, "R"), (1, "L")):
        w = Part()
        for k in range(4):
            a = math.radians(66 - 34 * k)
            d = V(s * math.cos(a), math.sin(a), -0.18).normalized()
            w.shard(V(s * 0.55, 3.10, -0.55) + d * (1.15 + 0.05 * k), 1.35 - 0.12 * k, 0.125, "mirror" if k % 2 == 0 else "enemy_glow", axis=d, seg=4, belt=0.30, flat=0.25)
        g.node(f"phase2_wing_{side}", "chest", (s * 0.45, 3.10, -0.50), w, extras={"phase": 2})
    c = Part()
    for i in range(7):
        a = math.radians(-66 + 22 * i)
        c.shard((0.36 * math.sin(a), 3.92 + 0.46 * math.cos(a), 0.02), 0.78 - 0.11 * abs(i - 3), 0.056, "enemy_core" if i % 2 else "mirror", axis=(math.sin(a), math.cos(a), -0.30), seg=4, belt=0.2, flat=0.6)
    g.node("phase3_crown", "head", (0, 3.86, 0.0), c, extras={"phase": 3})
    c = Part()
    for i in range(9):
        a = 2 * math.pi * i / 9
        c.shard((0.17 * math.cos(a), 2.92 + 0.23 * math.sin(a), 0.47), rnd.uniform(0.18, 0.34), 0.034, "enemy_core", axis=(math.cos(a), math.sin(a), 0.75), seg=4, belt=0.25, flat=0.8)
    c.ellipsoid((0, 2.92, 0.42), (0.115, 0.150, 0.09), "enemy_core", seg=14, rings=8)
    g.node("phase3_core", "chest", (0, 2.92, 0.40), c, extras={"phase": 3})
    telegraphs(g, (0, 2.92, 0.50), (-0.74, 1.89, 2.40))
    return g


def build_enemies(mats):
    return [build_stalker(mats), build_sentinel(mats), build_guardian(mats)]


# ===========================================================================
# Stage
# ===========================================================================
def desk(p, m, broken=False):
    p.box((0, 0.72, 0), (0.68, 0.035, 0.46), "desk_wood", bevel=0.008, m=m)
    p.box((0, 0.64, 0.01), (0.58, 0.10, 0.38), "metal", bevel=0.01, m=m)
    for sx in (-1, 1):
        for sz in (-1, 1):
            if broken and sx > 0 and sz > 0:
                continue
            p.box((sx * 0.29, 0.35, sz * 0.18), (0.03, 0.70, 0.03), "metal", m=m)
        p.box((sx * 0.29, 0.10, 0), (0.025, 0.025, 0.36), "metal", m=m)


def chair(p, m):
    p.box((0, 0.43, 0), (0.40, 0.03, 0.38), "desk_wood", bevel=0.008, m=m)
    p.box((0, 0.74, -0.18), (0.40, 0.20, 0.025), "desk_wood", bevel=0.008, m=m)
    for sx in (-1, 1):
        p.box((sx * 0.17, 0.21, 0.15), (0.025, 0.42, 0.025), "metal", m=m)
        p.box((sx * 0.17, 0.42, -0.17), (0.025, 0.84, 0.025), "metal", m=m)


def monolith(p, m, h, w, rnd, glow=True):
    tilt = rnd.uniform(-2.5, 2.5)
    mm = m @ R(rnd.uniform(-2, 2), rnd.uniform(-8, 8), tilt)
    d = w * 0.62
    cut = rnd.uniform(0.10, 0.22) * h
    poly = [(-w / 2, -0.6), (w / 2, -0.6), (w * 0.46, h - cut), (w * 0.10, h - cut * 0.35), (-w * 0.18, h), (-w * 0.44, h - cut * 0.62)]
    p.prism(poly, d, "stone_dark", mm, "stone")
    p.prism([(-w * 0.36, 0.5), (-w * 0.12, 0.5), (-w * 0.12, h * 0.70), (-w * 0.24, h * 0.76), (-w * 0.36, h * 0.70)], d + 0.10, "stone_light", mm)
    if glow:
        p.prism([(w * 0.06, 0.9), (w * 0.13, 0.9), (w * 0.13, h * 0.66), (w * 0.095, h * 0.70), (w * 0.06, h * 0.66)], d + 0.08, "stage_glow", mm)
        for k in range(3):
            y = 1.3 + k * h * 0.17
            p.prism([(w * 0.20, y), (w * 0.38, y), (w * 0.38, y + 0.10), (w * 0.20, y + 0.10)], d + 0.08, "stage_glow", mm)
    p.box((0, 0.10, 0), (w * 1.5, 0.5, d * 1.7), "stone", bevel=0.10, m=m @ R(0, rnd.uniform(-6, 6), 0))


def jag(rnd, x0, x1, y, amp, n):
    return [(x0 + (x1 - x0) * i / n, y + rnd.uniform(-amp, amp)) for i in range(n + 1)]


def wall_bay(p, m, rnd, w=4.2, h=5.4, window=True, ruin=0.5):
    top = h - ruin * rnd.uniform(0.6, 1.8)
    if window:
        p.box((0, 0.55, 0), (w, 1.1, 0.34), "wall_dark", bevel=0.03, m=m)
        for sx in (-1, 1):
            p.prism([(sx * w / 2, 1.1), (sx * (w / 2 - 0.42), 1.1), (sx * (w / 2 - 0.42), top - rnd.uniform(0, 0.8)), (sx * w / 2, top)][:: 1 if sx < 0 else -1], 0.34, "wall", m)
        ww, y0, y1 = w - 0.84, 1.1, min(top - 0.4, 3.9)
        for i in range(4):
            x = -ww / 2 + ww * i / 3
            p.box((x, (y0 + y1) / 2 - 0.1 * (i % 2), 0), (0.07, y1 - y0 - 0.2 * (i % 2), 0.10), "metal", m=m)
        for y in (y0 + 0.04, (y0 + y1) / 2, y1):
            p.box((0, y, 0), (ww, 0.07, 0.10), "metal", m=m)
        for i in range(3):
            for j in range(2):
                if rnd.random() < 0.62:
                    x0, x1 = -ww / 2 + ww * i / 3 + 0.05, -ww / 2 + ww * (i + 1) / 3 - 0.05
                    b, tt = y0 + (y1 - y0) * j / 2 + 0.05, y0 + (y1 - y0) * (j + 1) / 2 - 0.05
                    k = rnd.uniform(0.35, 0.95)
                    p.prism([(x0, b), (x1, b), (x1, b + (tt - b) * k), ((x0 + x1) / 2, b + (tt - b) * k * 0.55), (x0, tt)], 0.02, "glass", m)
        if top > 4.2:
            poly = [(-w / 2, 3.95), (w / 2, 3.95)] + list(reversed(jag(rnd, -w / 2, w / 2, top, 0.35, 6)))
            p.prism(poly, 0.34, "wall", m)
    else:
        poly = [(-w / 2, 0), (w / 2, 0)] + list(reversed(jag(rnd, -w / 2, w / 2, top, 0.45, 7)))
        p.prism(poly, 0.34, "wall", m)
        p.box((0, 0.5, 0), (w, 1.0, 0.40), "wall_dark", bevel=0.03, m=m)


def tree(p, m, rnd, h=5.2):
    trunk = [(0, -0.3, 0), (0.12, h * 0.25, 0.05), (-0.10, h * 0.50, -0.08), (0.10, h * 0.78, 0.05)]
    p.tube(trunk, [0.30, 0.22, 0.17, 0.08], "bark", seg=8, sub=4, m=m)
    for i in range(7):
        a = 2 * math.pi * i / 7 + rnd.uniform(-0.3, 0.3)
        y0 = h * rnd.uniform(0.42, 0.72)
        L = rnd.uniform(1.2, 2.1)
        end = (math.cos(a) * L, y0 + rnd.uniform(0.5, 1.4), math.sin(a) * L)
        p.tube([(0, y0, 0), (end[0] * 0.5, y0 + 0.25, end[2] * 0.5), end], [0.09, 0.06, 0.02], "bark", seg=6, sub=3, m=m)
        for k in range(3):
            c = (end[0] + rnd.uniform(-0.55, 0.55), end[1] + rnd.uniform(-0.25, 0.45), end[2] + rnd.uniform(-0.55, 0.55))
            r = rnd.uniform(0.45, 0.85)
            jr = random.Random(rnd.random())
            p.ellipsoid(c, (r, r * 0.62, r), "leaf" if k else "leaf_light", seg=8, rings=6, smooth=False, m=m, warp=lambda v, jr=jr: v + Vector((jr.uniform(-1, 1), jr.uniform(-1, 1), jr.uniform(-1, 1))) * 0.12)


def build_stage(mats):
    rnd = random.Random(2025)
    g = Rig("stage", mats)
    g.node("stage", extras={"kind": "stage", "radius": 22.0, "play_radius": 17.0})
    f = Part()
    f.ring(0.0001, 22.0, -0.02, 0.0, "floor_base", seg=128)
    g.node("floor_mirror", "stage", (0, 0, 0), f, extras={"role": "reflector"})

    s = Part()
    # island underside + crumbling lip
    s.loft([(-7.0, 4.0, 4.0), (-4.5, 12.0, 12.0), (-2.0, 19.0, 19.0), (-0.7, 22.2, 22.2), (-0.03, 22.4, 22.4)], "stone_dark", seg=40, sub=1, smooth=False)
    s.ring(22.0, 22.7, -0.6, 0.14, "stone", seg=96)
    for i in range(44):
        a = 2 * math.pi * i / 44 + rnd.uniform(-0.05, 0.05)
        r = 22.9 + rnd.uniform(-0.3, 1.6)
        s.box((r * math.cos(a), rnd.uniform(-0.7, 0.1), r * math.sin(a)), (rnd.uniform(0.6, 1.7), rnd.uniform(0.3, 0.9), rnd.uniform(0.6, 1.5)), rnd.choice(("stone", "stone_dark", "stone_light")), bevel=0.06, rot=R(rnd.uniform(-20, 20), rnd.uniform(0, 180), rnd.uniform(-20, 20)))
    # monoliths ring the arena, leaving the classroom wall and gate readable
    for i, deg in enumerate((18, 46, 74, 106, 134, 162, 188, 212, 328, 352)):
        a = math.radians(deg)
        r = 20.6
        monolith(s, T(r * math.cos(a), 0, r * math.sin(a)) @ R(0, 90 - deg, 0), rnd.uniform(6.2, 11.5), rnd.uniform(1.7, 2.5), rnd)
    # classroom ruin across the back arc (-Z)
    for i, deg in enumerate((222, 236, 304, 318)):
        a = math.radians(deg)
        wall_bay(s, T(20.8 * math.cos(a), 0, 20.8 * math.sin(a)) @ R(0, 270 - deg, 0), rnd, w=4.9, ruin=0.5 + 0.35 * (i % 2))
    for sx in (-1, 1):
        a = math.radians(270 + sx * 20)
        wall_bay(s, T(20.8 * math.cos(a), 0, 20.8 * math.sin(a)) @ R(0, -sx * 20, 0), rnd, w=4.7, window=False, ruin=1.0)
    bb = T(0, 0, -20.9)
    s.box((0, 2.0, -0.25), (9.6, 4.0, 0.3), "wall", bevel=0.05, m=bb)
    s.prism([(-4.8, 4.0), (4.8, 4.0)] + list(reversed(jag(rnd, -4.8, 4.8, 5.2, 0.55, 9))), 0.3, "wall", bb @ T(0, 0, -0.25))
    s.box((0, 2.35, 0), (8.2, 2.5, 0.12), "desk_wood", bevel=0.03, m=bb)
    s.box((0, 2.35, 0.05), (7.9, 2.2, 0.10), "board", bevel=0.01, m=bb)
    s.box((0, 1.05, 0.18), (8.2, 0.08, 0.26), "desk_wood", bevel=0.02, m=bb)
    # chalk: three mask glyphs, a spiral memory, tally marks
    for k, cx in enumerate((-2.9, -1.7, -0.5)):
        n = 26
        for i in range(n):
            a0, a1 = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n
            pt = lambda a: (cx + 0.42 * math.cos(a), 2.45 + 0.55 * math.sin(a) - 0.12 * abs(math.cos(a)), 0.12)
            s.tube([pt(a0), pt(a1)], [0.016, 0.016], "chalk", seg=4, sub=1, m=bb)
        for sx in (-1, 1):
            s.tube([(cx + sx * 0.10, 2.50, 0.12), (cx + sx * 0.28, 2.50 + 0.10 * (k - 0.3), 0.12)], [0.03, 0.012], "chalk", seg=4, sub=1, m=bb)
    spiral = [(2.1 + (0.05 + 0.042 * i) * math.cos(i * 0.5), 2.40 + (0.05 + 0.042 * i) * 0.95 * math.sin(i * 0.5), 0.12) for i in range(24)]
    s.tube(spiral, [0.018] * 24, "chalk", seg=4, sub=2, m=bb)
    for i in range(7):
        s.tube([(3.35 + 0.08 * i, 1.55, 0.12), (3.37 + 0.08 * i, 1.85, 0.12)], [0.014, 0.012], "chalk", seg=4, sub=1, m=bb)
    # ground clutter pushed outside the play radius
    for i in range(18):
        a = math.radians(rnd.uniform(196, 344))
        r = rnd.uniform(18.0, 19.8)
        m = T(r * math.cos(a), 0, r * math.sin(a)) @ R(0, rnd.uniform(0, 360), 0)
        if i % 4 == 0:
            m = m @ T(0, 0.34, 0) @ R(rnd.choice((90, -90)), 0, rnd.uniform(-10, 10))
        (desk if i % 2 else chair)(s, m)
    # torii-like school gate
    gm = T(20.4 * math.cos(math.radians(270 + 48)), 0, 0)
    gate = T(0, 0, 20.6)
    for sx in (-1, 1):
        s.box((sx * 2.6, 2.6, 0), (0.42, 5.2, 0.42), "stone_light", bevel=0.05, m=gate @ R(0, 0, sx * 2.2))
        s.box((sx * 2.6, 1.7, 0), (0.46, 0.10, 0.46), "stage_glow", m=gate @ R(0, 0, sx * 2.2))
    s.prism([(-3.9, 5.35), (-3.2, 5.10), (3.2, 5.10), (3.9, 5.35), (3.8, 5.75), (3.0, 5.52), (-3.0, 5.52), (-3.8, 5.75)], 0.60, "stone_dark", gate)
    s.box((0, 4.35, 0), (5.7, 0.30, 0.30), "stone_light", bevel=0.03, m=gate)
    for deg, h in ((60, 5.4), (120, 5.0), (201, 5.8), (340, 5.6)):
        a = math.radians(deg)
        tree(s, T(21.2 * math.cos(a), 0, 21.2 * math.sin(a)) @ R(0, rnd.uniform(0, 360), 0), rnd, h)
    g.node("static", "stage", (0, 0, 0), s, extras={"role": "static"})

    # emissive trim rings laid out like a clock dial
    for i, (r, w, ticks, seg) in enumerate(((5.2, 0.07, 12, 96), (11.0, 0.05, 0, 128), (17.0, 0.12, 60, 160))):
        p = Part()
        p.ring(r - w / 2, r + w / 2, 0.004, 0.016, "stage_glow", seg=seg)
        for k in range(ticks):
            major = k % 5 == 0 or ticks == 12
            L, wd = (0.55, 0.07) if major else (0.22, 0.035)
            p.box((r + L / 2 + 0.08, 0.010, 0), (L, 0.012, wd), "stage_glow", m=R(0, 360 * k / ticks, 0))
        g.node(f"trim_ring_{i}", "stage", (0, 0, 0), p, extras={"role": "trim"})
    # orbiting memory debris
    for k in range(6):
        a = math.radians(200 + 28 * k)
        r = 25 + 3.5 * (k % 3)
        c = V(r * math.cos(a), 5.5 + 2.6 * (k % 3) + 0.6 * k, r * math.sin(a))
        p = Part()
        for i in range(5):
            m = T(*(c + V(rnd.uniform(-2.4, 2.4), rnd.uniform(-1.6, 1.6), rnd.uniform(-1.6, 1.6)))) @ R(rnd.uniform(-60, 60), rnd.uniform(0, 360), rnd.uniform(-60, 60)) @ S(1.35)
            if i < 2:
                desk(p, m, broken=i == 1)
            elif i == 2:
                chair(p, m)
            else:
                p.shard((0, 0, 0), rnd.uniform(0.9, 2.2), rnd.uniform(0.25, 0.5), rnd.choice(("stone", "stone_light", "glass")), seg=5, m=m)
        g.node(f"float_{k}", "stage", tuple(c), p, extras={"role": "float"})
    # the stopped clock
    cz, cy, cr = -40.0, 14.5, 9.0
    cm = T(0, cy, cz) @ R(90, 0, 0)
    p = Part()
    p.ring(cr - 0.35, cr, -0.3, 0.3, "stone_light", seg=96, a0=0, a1=318, m=cm)
    p.ring(cr - 1.15, cr - 1.0, -0.12, 0.12, "stage_glow", seg=96, a0=0, a1=306, m=cm)
    for i in range(12):
        a = math.radians(90 - 30 * i)
        if i in (4, 5):
            continue
        L = 1.5 if i % 3 == 0 else 0.8
        p.box((0, 0, 0), (0.34 if i % 3 == 0 else 0.18, L, 0.3), "clock_face", m=T((cr - 2.1) * math.cos(a), cy + (cr - 2.1) * math.sin(a), cz) @ R(0, 0, math.degrees(a) - 90))
    for i in range(9):
        a = math.radians(-38 + rnd.uniform(-14, 14))
        rr = cr + rnd.uniform(-0.8, 3.4)
        p.shard((rr * math.cos(a), cy + rr * math.sin(a), cz + rnd.uniform(-1, 1)), rnd.uniform(0.6, 1.6), 0.30, "stone_light", axis=(rnd.uniform(-1, 1), 1, rnd.uniform(-1, 1)), seg=5)
    g.node("clock", "stage", (0, cy, cz), p, extras={"role": "clock"})
    for name, L, w in (("clock_hand_h", 4.2, 0.42), ("clock_hand_m", 6.6, 0.28)):
        p = Part()
        p.prism([(-w / 2, -0.9), (w / 2, -0.9), (w * 0.8, L * 0.72), (0, L), (-w * 0.8, L * 0.72)], 0.18, "clock_face", T(0, cy, cz + 0.4))
        g.node(name, "clock", (0, cy, cz + 0.4), p, extras={"role": "clock_hand"})
    g.node("spawn_player", "stage", (0, 0, 7.5), socket=True)
    g.node("spawn_boss", "stage", (0, 0, -6.0), socket=True)
    for i, (x, z) in enumerate(((-5.5, -4.5), (5.5, -4.5), (0.0, -8.0))):
        g.node(f"spawn_enemy_{i}", "stage", (x, 0, z), socket=True)
    return [g]


ASSETS = {
    "protagonist": build_protagonist,
    "masks_and_weapons": build_masks_and_weapons,
    "enemies_boss": build_enemies,
    "memory_stage": build_stage,
}


def rounded(v):
    return [round(c, 4) + 0.0 for c in v]


def report(name, path, rigs):
    deps = bpy.context.evaluated_depsgraph_get()
    tris, nodes = 0, {}
    for g in rigs:
        lo, hi, mesh_count, gt = [1e9] * 3, [-1e9] * 3, 0, 0
        for obj in g.obj.values():
            if obj.type != "MESH":
                continue
            me = obj.evaluated_get(deps).data
            me.calc_loop_triangles()
            gt += len(me.loop_triangles)
            mesh_count += 1
            for v in me.vertices:
                w = BASIS_INV @ (obj.matrix_world @ v.co)
                for i in range(3):
                    lo[i], hi[i] = min(lo[i], w[i]), max(hi[i], w[i])
        tris += gt
        nodes[g.prefix] = {
            "meshes": mesh_count,
            "triangles": gt,
            "bounds": {"min": rounded(lo), "max": rounded(hi)},
            "sockets": {s: rounded((BASIS_INV @ bpy.data.objects[s].matrix_world @ BASIS_INV.inverted()).translation) for s in g.sockets},
        }
    with open(path, "rb") as fh:
        blob = fh.read()
    return {"file": os.path.basename(path), "bytes": len(blob), "sha256": hashlib.sha256(blob).hexdigest(), "triangles": tris, "roots": nodes}


def export(name, outdir):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    rigs = ASSETS[name](Materials(MATS))
    bpy.context.view_layer.update()
    path = os.path.join(outdir, f"{name}.glb")
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_yup=True, export_apply=True, export_extras=True, export_animations=False, export_skins=False, export_morph=False, export_texcoords=False, export_cameras=False, export_lights=False)
    return report(name, path, rigs)


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else (sys.argv[1:] if "blender" not in os.path.basename(sys.argv[0]).lower() else [])
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "public", "assets"))
    ap.add_argument("--only", choices=sorted(ASSETS))
    ap.add_argument("--report", help="write this asset's manifest fragment here instead of manifest.json")
    args = ap.parse_args(argv)
    outdir = os.path.abspath(args.out)
    os.makedirs(outdir, exist_ok=True)
    result = {n: export(n, outdir) for n in ([args.only] if args.only else ASSETS)}
    manifest = {"version": 1, "generator": "scripts/blender/build_assets.py", "blender": bpy.app.version_string, "units": "metres, Y-up, characters face +Z", "assets": result}
    if args.only and not args.report:
        print(json.dumps(result, indent=1))
        return
    with open(args.report or os.path.join(outdir, "manifest.json"), "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, indent=2)
        fh.write("\n")


if __name__ == "__main__":
    try:
        main()
    except Exception:  # blender exits 0 on script errors unless told otherwise
        import traceback

        traceback.print_exc()
        sys.stdout.flush()
        os._exit(1)
