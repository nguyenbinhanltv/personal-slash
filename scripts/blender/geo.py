"""Geometry + scene helpers for the Persona-Slash asset build.

Everything is authored in *game space* (metres, Y-up, characters face +Z, their
right hand is on -X) and converted to Blender's Z-up space at the last moment, so
numbers in build_assets.py match what the runtime sees after glTF export.
"""
import json
import math

import bmesh
import bpy
from mathutils import Matrix, Vector

# game -> blender basis change: (x, y, z) -> (x, -z, y)
BASIS = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
BASIS_INV = BASIS.inverted()

IDENT = Matrix.Identity(4)


def T(x=0.0, y=0.0, z=0.0):
    return Matrix.Translation((x, y, z))


def R(x=0.0, y=0.0, z=0.0):
    """Euler XYZ in degrees, game space, applied as Rx * Ry * Rz (three.js 'XYZ')."""
    return (
        Matrix.Rotation(math.radians(x), 4, "X")
        @ Matrix.Rotation(math.radians(y), 4, "Y")
        @ Matrix.Rotation(math.radians(z), 4, "Z")
    )


def S(x, y=None, z=None):
    y = x if y is None else y
    z = x if z is None else z
    return Matrix.Diagonal((x, y, z, 1))


def catmull(vals, sub):
    if sub <= 1 or len(vals) < 3:
        return [tuple(v) for v in vals]
    out = []
    n = len(vals)
    for i in range(n - 1):
        p0, p1, p2, p3 = vals[max(i - 1, 0)], vals[i], vals[i + 1], vals[min(i + 2, n - 1)]
        for k in range(sub):
            t = k / sub
            out.append(
                tuple(
                    0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t**3)
                    for a, b, c, d in zip(p0, p1, p2, p3)
                )
            )
    out.append(tuple(vals[-1]))
    return out


def _spow(v, e):
    return math.copysign(abs(v) ** e, v)


class Part:
    """Accumulates primitives (with per-face material + smoothing) into one mesh."""

    def __init__(self):
        self.v = []
        self.f = []  # (indices, material, smooth)

    # -- core -------------------------------------------------------------
    def add(self, verts, faces, m=None, closed=True):
        verts = [Vector(v) for v in verts]
        if closed:
            vol = 0.0
            for idx, _, _ in faces:
                a = verts[idx[0]]
                for i in range(1, len(idx) - 1):
                    vol += a.dot(verts[idx[i]].cross(verts[idx[i + 1]]))
            if vol < 0:
                faces = [(tuple(reversed(idx)), mat, sm) for idx, mat, sm in faces]
        if m is not None:
            verts = [m @ v for v in verts]
            if m.to_3x3().determinant() < 0:
                faces = [(tuple(reversed(idx)), mat, sm) for idx, mat, sm in faces]
        base = len(self.v)
        self.v.extend(verts)
        self.f.extend((tuple(i + base for i in idx), mat, sm) for idx, mat, sm in faces)
        return self

    def merge(self, other, m=None):
        return self.add([v.copy() for v in other.v], list(other.f), m, closed=False)

    def mirrored(self):
        p = Part()
        p.merge(self, S(-1, 1, 1))
        return p

    # -- primitives -------------------------------------------------------
    def loft(self, rings, mat, seg=16, sub=3, smooth=True, m=None, bands=None):
        """Stack of superellipse rings: (y, rx, rz[, cx, cz, power]).

        bands: optional [(y_min, y_max, material)] overrides by ring height.
        """
        full = [tuple(r) + (0.0, 0.0, 2.0)[len(r) - 3 :] for r in rings]
        full = catmull(full, sub)
        verts, faces = [], []
        for y, rx, rz, cx, cz, p in full:
            for j in range(seg):
                a = 2 * math.pi * j / seg
                e = 2.0 / max(p, 0.5)
                verts.append((cx + max(rx, 1e-4) * _spow(math.cos(a), e), y, cz + max(rz, 1e-4) * _spow(math.sin(a), e)))
        for i in range(len(full) - 1):
            ym = 0.5 * (full[i][0] + full[i + 1][0])
            mm = mat
            for b in bands or ():
                if b[0] <= ym <= b[1]:
                    mm = b[2]
            for j in range(seg):
                k = (j + 1) % seg
                faces.append(((i * seg + j, (i + 1) * seg + j, (i + 1) * seg + k, i * seg + k), mm, smooth))
        n = len(full)
        faces.append((tuple(range(seg)), mat, False))
        faces.append((tuple(reversed(range((n - 1) * seg, n * seg))), mat, False))
        return self.add(verts, faces, m)

    def tube(self, path, radii, mat, seg=6, sub=3, flat=1.0, smooth=True, m=None, up=(0, 0, 1), tip_mat=None, tip_from=0.7):
        """Sweep an ellipse (radius r, r*flat) along a path; radii taper per point."""
        pts = [Vector(p) for p in catmull(path, sub)]
        rad = catmull([(r,) for r in radii], sub)
        rad = [max(r[0], 1e-4) for r in rad]
        n = len(pts)
        verts, faces = [], []
        ref = Vector(up)
        for i, p in enumerate(pts):
            t = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized()
            side = t.cross(ref)
            if side.length < 1e-4:
                side = t.cross(Vector((1, 0, 0)))
            side.normalize()
            nrm = side.cross(t).normalized()
            ref = nrm
            for j in range(seg):
                a = 2 * math.pi * j / seg
                verts.append(p + side * math.cos(a) * rad[i] + nrm * math.sin(a) * rad[i] * flat)
        for i in range(n - 1):
            mm = tip_mat if tip_mat and i / (n - 1) >= tip_from else mat
            for j in range(seg):
                k = (j + 1) % seg
                faces.append(((i * seg + j, i * seg + k, (i + 1) * seg + k, (i + 1) * seg + j), mm, smooth))
        faces.append((tuple(reversed(range(seg))), mat, False))
        faces.append((tuple(range((n - 1) * seg, n * seg)), tip_mat or mat, False))
        return self.add(verts, faces, m)

    def ellipsoid(self, c, r, mat, seg=16, rings=10, smooth=True, m=None, warp=None):
        r = (r, r, r) if isinstance(r, (int, float)) else r
        verts, faces = [], []
        for i in range(1, rings):
            ph = math.pi * i / rings
            for j in range(seg):
                a = 2 * math.pi * j / seg
                v = Vector((c[0] + r[0] * math.sin(ph) * math.cos(a), c[1] + r[1] * math.cos(ph), c[2] + r[2] * math.sin(ph) * math.sin(a)))
                verts.append(warp(v) if warp else v)
        top, bot = len(verts), len(verts) + 1
        verts += [Vector((c[0], c[1] + r[1], c[2])), Vector((c[0], c[1] - r[1], c[2]))]
        for i in range(rings - 2):
            for j in range(seg):
                k = (j + 1) % seg
                faces.append(((i * seg + j, i * seg + k, (i + 1) * seg + k, (i + 1) * seg + j), mat, smooth))
        for j in range(seg):
            k = (j + 1) % seg
            faces.append(((top, j, k)[::-1], mat, smooth))
            faces.append(((bot, (rings - 2) * seg + k, (rings - 2) * seg + j)[::-1], mat, smooth))
        return self.add(verts, faces, m)

    def box(self, c, s, mat, bevel=0.0, rot=None, m=None, taper=1.0):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        for v in bm.verts:
            k = taper if v.co.y > 0 else 1.0
            v.co = Vector((v.co.x * s[0] * k, v.co.y * s[1], v.co.z * s[2] * k))
        if bevel > 0:
            bmesh.ops.bevel(bm, geom=list(bm.edges), offset=min(bevel, min(s) * 0.45), segments=1, affect="EDGES", profile=0.5)
        bm.verts.index_update()
        mm = T(*c) @ (rot or IDENT)
        if m is not None:
            mm = m @ mm
        verts = [v.co.copy() for v in bm.verts]
        faces = [(tuple(v.index for v in f.verts), mat, False) for f in bm.faces]
        bm.free()
        return self.add(verts, faces, mm)

    def prism(self, poly, depth, mat, m=None, side_mat=None):
        """Extrude a 2D (x, y) polygon symmetrically along Z."""
        n = len(poly)
        verts = [(x, y, depth / 2) for x, y in poly] + [(x, y, -depth / 2) for x, y in poly]
        faces = [(tuple(range(n)), mat, False), (tuple(reversed(range(n, 2 * n))), mat, False)]
        for i in range(n):
            j = (i + 1) % n
            faces.append(((i, i + n, j + n, j), side_mat or mat, False))
        return self.add(verts, faces, m)

    def sheet(self, fn, nu, nv, thick, mat_out, mat_in=None, mat_rim=None, away=(0, 0, 0), rim_v=0.0, rim_u=0.0, m=None, smooth=True):
        """Thickened grid surface. fn(u, v) -> point, u/v in 0..1. 'away' decides which side is 'out'."""
        mat_in = mat_in or mat_out
        mat_rim = mat_rim or mat_out
        P = [[Vector(fn(i / nu, j / nv)) for j in range(nv + 1)] for i in range(nu + 1)]
        N, score = [], 0.0
        for i in range(nu + 1):
            row = []
            for j in range(nv + 1):
                du = P[min(i + 1, nu)][j] - P[max(i - 1, 0)][j]
                dv = P[i][min(j + 1, nv)] - P[i][max(j - 1, 0)]
                n = du.cross(dv)
                n = n.normalized() if n.length > 1e-9 else Vector((0, 0, 1))
                score += n.dot(P[i][j] - Vector(away))
                row.append(n)
            N.append(row)
        sg = 1.0 if score >= 0 else -1.0
        w = nv + 1
        idx = lambda i, j, s: (i * w + j) + s * (nu + 1) * w
        verts = [P[i][j] + N[i][j] * sg * thick / 2 for i in range(nu + 1) for j in range(w)]
        verts += [P[i][j] - N[i][j] * sg * thick / 2 for i in range(nu + 1) for j in range(w)]
        faces = []
        for i in range(nu):
            for j in range(nv):
                um, vm = (i + 0.5) / nu, (j + 0.5) / nv
                rim = vm > 1 - rim_v or um < rim_u or um > 1 - rim_u
                a = (idx(i, j, 0), idx(i + 1, j, 0), idx(i + 1, j + 1, 0), idx(i, j + 1, 0))
                b = (idx(i, j, 1), idx(i, j + 1, 1), idx(i + 1, j + 1, 1), idx(i + 1, j, 1))
                faces.append((a, mat_rim if rim else mat_out, smooth))
                faces.append((b, mat_in, smooth))
        for i in range(nu):
            faces.append(((idx(i, 0, 0), idx(i, 0, 1), idx(i + 1, 0, 1), idx(i + 1, 0, 0)), mat_rim, False))
            faces.append(((idx(i, nv, 0), idx(i + 1, nv, 0), idx(i + 1, nv, 1), idx(i, nv, 1)), mat_rim, False))
        for j in range(nv):
            faces.append(((idx(0, j, 0), idx(0, j + 1, 0), idx(0, j + 1, 1), idx(0, j, 1)), mat_rim, False))
            faces.append(((idx(nu, j, 0), idx(nu, j, 1), idx(nu, j + 1, 1), idx(nu, j + 1, 0)), mat_rim, False))
        return self.add(verts, faces, m)

    def blade(self, stations, inset, t, mat_core, mat_edge, back_edge=False, m=None):
        """Bevelled blade along +Y; stations (y, z_back, z_front), +Z is the cutting edge."""
        n = len(stations)
        verts = []
        for y, zb, zf in stations:
            w = zf - zb
            ii = min(inset, w * 0.45)
            ib = ii if back_edge else 0.0
            tt = t if w > 1e-3 else 0.0
            verts += [(0, y, zf), (tt, y, zf - ii), (tt, y, zb + ib), (0, y, zb), (-tt, y, zb + ib), (-tt, y, zf - ii)]
        faces = []
        mats = [mat_edge, mat_core, mat_edge if back_edge else mat_core, mat_edge if back_edge else mat_core, mat_core, mat_edge]
        for i in range(n - 1):
            for k in range(6):
                l = (k + 1) % 6
                faces.append(((i * 6 + k, i * 6 + l, (i + 1) * 6 + l, (i + 1) * 6 + k), mats[k], False))
        faces.append((tuple(range(6)), mat_core, False))
        faces.append((tuple(reversed(range((n - 1) * 6, n * 6))), mat_core, False))
        return self.add(verts, faces, m)

    def shard(self, c, length, r, mat, axis=(0, 1, 0), seg=4, belt=0.35, flat=0.45, m=None, spin=0.0):
        """Elongated flat-shaded crystal, centred on c and pointing along axis."""
        q = Vector((0, 1, 0)).rotation_difference(Vector(axis).normalized()).to_matrix().to_4x4()
        verts = [(r * math.cos(2 * math.pi * j / seg + spin), (belt - 0.5) * length, r * flat * math.sin(2 * math.pi * j / seg + spin)) for j in range(seg)]
        verts += [(0, length * 0.5, 0), (0, -length * 0.5, 0)]
        faces = []
        for j in range(seg):
            k = (j + 1) % seg
            faces.append(((j, seg, k), mat, False))
            faces.append(((k, seg + 1, j), mat, False))
        mm = T(*c) @ q
        return self.add(verts, faces, mm if m is None else m @ mm)

    def ring(self, r0, r1, y0, y1, mat, seg=64, a0=0.0, a1=360.0, m=None):
        """Annulus (or arc) of rectangular section around +Y."""
        full = abs(a1 - a0) >= 359.99
        n = seg if full else seg + 1
        verts, faces = [], []
        for j in range(n):
            a = math.radians(a0 + (a1 - a0) * j / seg)
            c, s = math.cos(a), math.sin(a)
            verts += [(r0 * c, y0, r0 * s), (r1 * c, y0, r1 * s), (r1 * c, y1, r1 * s), (r0 * c, y1, r0 * s)]
        for j in range(seg):
            k = (j + 1) % n
            for q in range(4):
                w = (q + 1) % 4
                faces.append(((j * 4 + q, j * 4 + w, k * 4 + w, k * 4 + q), mat, False))
        if not full:
            faces.append(((0, 1, 2, 3)[::-1], mat, False))
            faces.append((tuple(range((n - 1) * 4, n * 4)), mat, False))
        return self.add(verts, faces, m)


# -- materials --------------------------------------------------------------
def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_linear(h):
    h = h.lstrip("#")
    return tuple(srgb_to_linear(int(h[i : i + 2], 16) / 255) for i in (0, 2, 4))


class Materials:
    """tint: 0..1 how strongly the runtime recolours with the active mask accent.
    emit: emissive strength. gloss: specular band strength. Exported as glTF material extras."""

    def __init__(self, table):
        self.table = table
        self.cache = {}

    def get(self, name):
        if name not in self.cache:
            color, tint, emit, gloss = self.table[name]
            mat = bpy.data.materials.new(name)
            if not mat.node_tree:
                mat.use_nodes = True
            bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
            rgb = hex_linear(color)
            bsdf.inputs["Base Color"].default_value = (*rgb, 1)
            bsdf.inputs["Roughness"].default_value = 1.0 - 0.7 * gloss
            bsdf.inputs["Metallic"].default_value = 0.0
            if emit > 0:
                bsdf.inputs["Emission Color"].default_value = (*rgb, 1)
                bsdf.inputs["Emission Strength"].default_value = 1.0
            mat["tint"] = float(tint)
            mat["emit"] = float(emit)
            mat["gloss"] = float(gloss)
            self.cache[name] = mat
        return self.cache[name]


class Rig:
    """Node hierarchy builder. Pivots and vertices are given in root (game) space."""

    def __init__(self, prefix, mats, collection=None):
        self.prefix = prefix
        self.mats = mats
        self.world = {}
        self.obj = {}
        self.root = None
        self.sockets = []

    def name(self, n):
        return n if n == self.prefix else f"{self.prefix}_{n}"

    def node(self, n, parent=None, pivot=(0, 0, 0), part=None, rot=None, skin=None, extras=None, socket=False):
        full = self.name(n)
        world = T(*pivot) @ (rot or IDENT)
        if part is not None and part.f:
            mesh = bpy.data.meshes.new(full)
            inv = world.inverted()
            mesh.from_pydata([(BASIS @ (inv @ v)) for v in part.v], [], [f[0] for f in part.f])
            order = []
            for _, mat, _ in part.f:
                if mat not in order:
                    order.append(mat)
            for mat in order:
                mesh.materials.append(self.mats.get(mat))
            mesh.polygons.foreach_set("material_index", [order.index(f[1]) for f in part.f])
            mesh.polygons.foreach_set("use_smooth", [f[2] for f in part.f])
            mesh.validate()
            mesh.update()
            obj = bpy.data.objects.new(full, mesh)
        else:
            obj = bpy.data.objects.new(full, None)
            obj.empty_display_size = 0.05
        bpy.context.scene.collection.objects.link(obj)
        if parent is not None:
            obj.parent = self.obj[parent]
            local = self.world[parent].inverted() @ world
        else:
            local = world
            if self.root is None:
                self.root = obj
        obj.matrix_local = BASIS @ local @ BASIS_INV
        if skin:
            # [(joint, bind-space height)] top->bottom or bottom->top; runtime blends weights between heights
            obj["skin"] = json.dumps([[self.name(j), round(y, 4)] for j, y in skin])
        for k, val in (extras or {}).items():
            obj[k] = val
        if socket:
            obj["socket"] = 1
            self.sockets.append(full)
        self.world[n] = world
        self.obj[n] = obj
        return obj
