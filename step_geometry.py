"""Pure STEP geometry engine; no HTTP, user configuration, keys, or startup writes.

Extracted verbatim from server.py. Used by the API compatibility exports and by
isolated native workers so a STEP job never imports the application server.
"""
import hashlib
import logging
import os
import re
import tempfile
import time

try:
    from OCC.Core.STEPControl import STEPControl_Reader
    from OCC.Core.IFSelect import IFSelect_RetDone
    from OCC.Core.TopExp import TopExp_Explorer
    from OCC.Core.TopAbs import TopAbs_SOLID
    from OCC.Core.GProp import GProp_GProps
    from OCC.Core.BRepGProp import brepgprop_VolumeProperties, brepgprop_SurfaceProperties
    from OCC.Core.gp import gp_Ax1
    OCC_AVAILABLE = True
except Exception:
    OCC_AVAILABLE = False

__all__ = ['compute_step_volume', 'compute_step_area', '_load_and_clean_step_shape', 'compute_step_stock_material', 'StepGeometryError', '_step_solids', '_xcaf_measurable_product_count', '_select_dominant_single_product_solid', '_validated_single_product_from_step', '_ceil_mm', '_mesh_shape_points', '_verified_cylinder_stock', '_safe_stock_from_product_shape', 'analyze_single_step_file', 'build_single_step_preview', 'build_xcaf_part_preview', '_validate_xcaf_preview_selector', '_assembly_shape_geometry_legacy', '_assembly_shape_geometry', '_xcaf_label_entry', '_xcaf_source_fingerprint', '_xcaf_product_id', '_annotate_xcaf_name_collisions', 'extract_xcaf_assembly_geometry', 'extract_xcaf_assembly_inventory', 'compute_step_mass_properties']


def compute_step_volume(filepath):
    # The main single-STEP screen must never calculate an assembly/multi-body file.
    shape = _validated_single_product_from_step(filepath)
    props = GProp_GProps()
    brepgprop_VolumeProperties(shape, props)
    volume = abs(float(props.Mass()))
    if volume <= 0:
        raise StepGeometryError('INVALID_VOLUME', 'ปริมาตร Solid ต้องมากกว่า 0')
    return volume


def compute_step_area(filepath):
    # Keep area aligned with volume, stock, mass properties, and 3D preview.
    shape = _validated_single_product_from_step(filepath)
    total_area = 0.0
    exp = TopExp_Explorer(shape, TopAbs_SOLID)
    has_solid = False
    while exp.More():
        solid = exp.Current()
        has_solid = True
        props = GProp_GProps()
        brepgprop_SurfaceProperties(solid, props)
        total_area += props.Mass()
        exp.Next()
    if not has_solid:
        props = GProp_GProps()
        brepgprop_SurfaceProperties(shape, props)
        total_area = props.Mass()
    return total_area


def _load_and_clean_step_shape(filepath):
    """Load STEP file, filter for solids, and apply unit heuristic scaling if needed."""
    reader = STEPControl_Reader()
    status = reader.ReadFile(filepath)
    if status != IFSelect_RetDone:
        raise RuntimeError('Failed to read STEP file')
    reader.TransferRoots()
    shape = reader.OneShape()

    # Filter for solids
    try:
        from OCC.Core.TopoDS import TopoDS_Compound
        from OCC.Core.BRep import BRep_Builder
        from OCC.Core.TopExp import TopExp_Explorer
        from OCC.Core.TopAbs import TopAbs_SOLID
        
        solid_compound = TopoDS_Compound()
        builder = BRep_Builder()
        builder.MakeCompound(solid_compound)
        
        exp = TopExp_Explorer(shape, TopAbs_SOLID)
        has_solids = False
        while exp.More():
            has_solids = True
            builder.Add(solid_compound, exp.Current())
            exp.Next()
            
        if has_solids:
            shape = solid_compound
    except Exception:
        pass

    # Heuristic: Check for unit scaling issues (Meters vs Millimeters)
    try:
        from OCC.Core.Bnd import Bnd_Box
        from OCC.Core.BRepBuilderAPI import BRepBuilderAPI_Transform
        from OCC.Core.gp import gp_Trsf, gp_Pnt

        bbox = Bnd_Box()
        # Try function-form first (older OCC), fall back to class method (newer OCC)
        try:
            from OCC.Core.BRepBndLib import brepbndlib_Add
            brepbndlib_Add(shape, bbox)
        except (ImportError, AttributeError):
            from OCC.Core.BRepBndLib import BRepBndLib
            BRepBndLib.Add(shape, bbox)

        xmin, ymin, zmin, xmax, ymax, zmax = bbox.Get()
        dx = xmax - xmin
        dy = ymax - ymin
        dz = zmax - zmin
        max_dim = max(dx, dy, dz)

        logging.info(f"Unit heuristic check: Max dim = {max_dim:.2f}")

        # Threshold: 50,000 mm (50 meters). CNC parts are rarely this big.
        # If > 50m, and scaling by 0.001 brings it to > 1mm, assume it's a unit error.
        if max_dim > 50000.0:
            scaled_max = max_dim * 0.001
            if 1.0 < scaled_max < 50000.0:
                trsf = gp_Trsf()
                trsf.SetScale(gp_Pnt(0, 0, 0), 0.001)
                transformer = BRepBuilderAPI_Transform(shape, trsf)
                shape = transformer.Shape()
                logging.info(f"Unit heuristic: Scaled STEP shape by 0.001 (Max dim {max_dim:.2f} -> {scaled_max:.2f})")
            else:
                logging.info(f"Unit heuristic: Max dim {max_dim:.2f} too large but scaled {scaled_max:.2f} out of range")
        else:
            logging.info(f"Unit heuristic: Max dim {max_dim:.2f} within normal range")
    except Exception as e:
        logging.warning(f"Unit heuristic check failed: {e}")
        import traceback
        logging.warning(traceback.format_exc())

    return shape


def compute_step_stock_material(filepath, prefer_obb: bool = True):
    """Compute stock material dimensions and volume from a STEP file using OBB when possible.
    - Detect cylinder via cylindrical faces.
    - Use oriented bounding box (OBB) for dimensions and cylinder length mapping when available.
    - Fallback to axis-aligned bounding box (AABB) if OBB is not available.
    """
    import math
    # two-decimal rounding helper for stock size fields
    def _r2(x):
        try:
            return round(float(x), 2)
        except Exception:
            return x
    # Load and clean shape (includes solid filtering and unit heuristic)
    shape = _load_and_clean_step_shape(filepath)

    # Ensure triangulation to improve OBB quality on some OCCT builds
    try:
        from OCC.Core.BRepMesh import BRepMesh_IncrementalMesh
        # deflection ~0.5mm for typical parts; adjust as needed
        BRepMesh_IncrementalMesh(shape, 0.5, True, 0.5, True)
    except Exception:
        pass

    # Compute axis-aligned bounding box (AABB)
    from OCC.Core.Bnd import Bnd_Box
    try:
        # Prefer function form for broad compatibility
        from OCC.Core.BRepBndLib import brepbndlib_Add as _add_box
        aabb_box = Bnd_Box()
        _add_box(shape, aabb_box)
    except Exception:
        from OCC.Core.BRepBndLib import BRepBndLib
        aabb_box = Bnd_Box()
        BRepBndLib.Add(shape, aabb_box)
    xmin, ymin, zmin, xmax, ymax, zmax = aabb_box.Get()
    aabb_dx = float(xmax - xmin)
    aabb_dy = float(ymax - ymin)
    aabb_dz = float(zmax - zmin)

    # Attempt oriented bounding box (OBB)
    obb_available = False
    obb_dims = (aabb_dx, aabb_dy, aabb_dz)
    obb_axes = None
    obb_center = None
    try:
        from OCC.Core.Bnd import Bnd_OBB
        obb = Bnd_OBB()
        try:
            # Try class method first
            from OCC.Core.BRepBndLib import BRepBndLib
            # useTriangulation=True, useShapeTolerance=True for tighter OBB
            BRepBndLib.AddOBB(shape, obb, True, True)
        except Exception:
            # Try function form
            from OCC.Core.BRepBndLib import brepbndlib_AddOBB
            brepbndlib_AddOBB(shape, obb, True, True)
        # Extract half sizes and directions
        w = 2.0 * float(obb.XHSize())
        d = 2.0 * float(obb.YHSize())
        h = 2.0 * float(obb.ZHSize())
        # Directions (gp_Dir)
        xdir = obb.XDirection()
        ydir = obb.YDirection()
        zdir = obb.ZDirection()
        obb_axes = [
            (float(xdir.X()), float(xdir.Y()), float(xdir.Z())),
            (float(ydir.X()), float(ydir.Y()), float(ydir.Z())),
            (float(zdir.X()), float(zdir.Y()), float(zdir.Z())),
        ]
        obb_dims = (w, d, h)
        # Center (gp_Pnt)
        c = obb.Center()
        obb_center = (float(c.X()), float(c.Y()), float(c.Z()))
        obb_available = True
    except Exception:
        obb_available = False

    # Compute principal-axes-aligned extents using triangulated mesh points for robustness
    principal_extents = None
    principal_axes = None
    try:
        vprops = GProp_GProps()
        brepgprop_VolumeProperties(shape, vprops)
        pprops = vprops.PrincipalProperties()
        axis1 = pprops.FirstAxisOfInertia()
        axis2 = pprops.SecondAxisOfInertia()
        axis3 = pprops.ThirdAxisOfInertia()
        v1 = (float(axis1.X()), float(axis1.Y()), float(axis1.Z()))
        v2 = (float(axis2.X()), float(axis2.Y()), float(axis2.Z()))
        v3 = (float(axis3.X()), float(axis3.Y()), float(axis3.Z()))
        # Normalize principal axes to unit vectors
        def _norm(v):
            import math as _m
            n = _m.sqrt(v[0]*v[0] + v[1]*v[1] + v[2]*v[2]) or 1.0
            return (v[0]/n, v[1]/n, v[2]/n)
        v1 = _norm(v1)
        v2 = _norm(v2)
        v3 = _norm(v3)
        principal_axes = [v1, v2, v3]

        # Gather triangulation nodes from all faces
        from OCC.Core.TopAbs import TopAbs_FACE
        from OCC.Core.TopExp import TopExp_Explorer as _TopExpExplorer
        from OCC.Core.BRep import BRep_Tool
        from OCC.Core.TopLoc import TopLoc_Location
        from OCC.Core.gp import gp_Pnt

        mins = [float('inf'), float('inf'), float('inf')]
        maxs = [float('-inf'), float('-inf'), float('-inf')]
        any_node = False
        exp_faces2 = _TopExpExplorer(shape, TopAbs_FACE)
        while exp_faces2.More():
            face = exp_faces2.Current()
            loc = TopLoc_Location()
            tri = BRep_Tool.Triangulation(face, loc)
            if tri:
                nb = int(tri.NbNodes())
                # Location transform
                trsf = loc.Transformation()
                nodes = tri.Nodes()
                for i in range(1, nb + 1):
                    n = nodes.Value(i)
                    p = gp_Pnt(float(n.X()), float(n.Y()), float(n.Z()))
                    try:
                        p.Transform(trsf)
                    except Exception:
                        pass
                    x, y, z = float(p.X()), float(p.Y()), float(p.Z())
                    # Project to principal axes
                    u1 = x*v1[0] + y*v1[1] + z*v1[2]
                    u2 = x*v2[0] + y*v2[1] + z*v2[2]
                    u3 = x*v3[0] + y*v3[1] + z*v3[2]
                    if u1 < mins[0]: mins[0] = u1
                    if u2 < mins[1]: mins[1] = u2
                    if u3 < mins[2]: mins[2] = u3
                    if u1 > maxs[0]: maxs[0] = u1
                    if u2 > maxs[1]: maxs[1] = u2
                    if u3 > maxs[2]: maxs[2] = u3
                    any_node = True
            exp_faces2.Next()
        if any_node:
            w = float(maxs[0] - mins[0])
            d = float(maxs[1] - mins[1])
            h = float(maxs[2] - mins[2])
            principal_extents = (w, d, h)
    except Exception:
        principal_extents = None

    # Derive face-aligned orthonormal axes from dominant planar faces and compute OBB extents
    face_axes = None
    face_extents = None
    face_dominant_thickness = None
    try:
        from OCC.Core.TopAbs import TopAbs_FACE as _TA_FACE
        from OCC.Core.TopExp import TopExp_Explorer as _TE_Explorer
        from OCC.Core.BRepAdaptor import BRepAdaptor_Surface as _BRepAdaptorSurface
        from OCC.Core.GeomAbs import GeomAbs_Plane
        from OCC.Core.BRepGProp import brepgprop_SurfaceProperties as _surfProps

        def _normalize(v):
            import math as _m
            n = _m.sqrt(v[0]*v[0] + v[1]*v[1] + v[2]*v[2]) or 1.0
            return (v[0]/n, v[1]/n, v[2]/n)
        def _dot(a,b):
            return a[0]*b[0] + a[1]*b[1] + a[2]*b[2]
        def _cross(a,b):
            return (a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0])

        # Cluster planar face normals by direction (treat +/- as same)
        groups = []  # list of dicts: {'n': rep_normal, 'area': total_area}
        cos_tol = 0.984  # ~10° tolerance for grouping
        exp_faces_f = _TE_Explorer(shape, _TA_FACE)
        while exp_faces_f.More():
            face = exp_faces_f.Current()
            try:
                surf = _BRepAdaptorSurface(face)
                if surf.GetType() == GeomAbs_Plane:
                    pln = surf.Plane()
                    ndir = pln.Axis().Direction()
                    n = _normalize((float(ndir.X()), float(ndir.Y()), float(ndir.Z())))
                    # canonicalize sign so n and -n group together
                    if n[2] < 0 or (n[2] == 0 and (n[1] < 0 or (n[1] == 0 and n[0] < 0))):
                        n = (-n[0], -n[1], -n[2])
                    # area of face
                    gp = GProp_GProps()
                    _surfProps(face, gp)
                    area = float(gp.Mass())
                    # assign to nearest group
                    assigned = False
                    for g in groups:
                        d = abs(_dot(n, g['n']))
                        if d >= cos_tol:
                            g['area'] += area
                            assigned = True
                            break
                    if not assigned:
                        groups.append({'n': n, 'area': area})
            except Exception:
                pass
            exp_faces_f.Next()

        # Pick z-axis as the most dominant planar normal
        groups_sorted = sorted(groups, key=lambda g: g['area'], reverse=True)
        if groups_sorted:
            z_axis = _normalize(groups_sorted[0]['n'])
            # pick x-axis as the most dominant group roughly perpendicular to z
            x_axis = None
            for g in groups_sorted[1:]:
                nd = _normalize(g['n'])
                if abs(_dot(nd, z_axis)) <= 0.20:  # ~78–102°
                    x_axis = nd
                    break
            # fallback: use a principal axis perpendicular to z
            if x_axis is None and principal_axes is not None:
                cands = sorted(principal_axes, key=lambda v: abs(_dot(v, z_axis)))
                if cands:
                    x_axis = _normalize(cands[0])
            # if still none, pick any orthogonal vector
            if x_axis is None:
                # choose a vector not colinear with z
                import math as _m
                tmp = (1.0, 0.0, 0.0) if abs(z_axis[0]) < 0.9 else (0.0, 1.0, 0.0)
                x_axis = _normalize(_cross(tmp, z_axis))
            # y = z × x to ensure orthonormal basis
            y_axis = _normalize(_cross(z_axis, x_axis))
            # re-orthogonalize x = y × z
            x_axis = _normalize(_cross(y_axis, z_axis))
            face_axes = [x_axis, y_axis, z_axis]

            # Project triangulation nodes onto face_axes to compute extents
            from OCC.Core.TopLoc import TopLoc_Location
            from OCC.Core.BRep import BRep_Tool
            from OCC.Core.gp import gp_Pnt
            mins = [float('inf'), float('inf'), float('inf')]
            maxs = [float('-inf'), float('-inf'), float('-inf')]
            any_node2 = False
            exp_faces_pts = _TE_Explorer(shape, _TA_FACE)
            while exp_faces_pts.More():
                face = exp_faces_pts.Current()
                loc = TopLoc_Location()
                tri = BRep_Tool.Triangulation(face, loc)
                if tri:
                    trsf = loc.Transformation()
                    nodes = tri.Nodes()
                    nb = int(tri.NbNodes())
                    for i in range(1, nb+1):
                        nnode = nodes.Value(i)
                        p = gp_Pnt(float(nnode.X()), float(nnode.Y()), float(nnode.Z()))
                        try:
                            p.Transform(trsf)
                        except Exception:
                            pass
                        x, y, z = float(p.X()), float(p.Y()), float(p.Z())
                        u1 = x*x_axis[0] + y*x_axis[1] + z*x_axis[2]
                        u2 = x*y_axis[0] + y*y_axis[1] + z*y_axis[2]
                        u3 = x*z_axis[0] + y*z_axis[1] + z*z_axis[2]
                        if u1 < mins[0]: mins[0] = u1
                        if u2 < mins[1]: mins[1] = u2
                        if u3 < mins[2]: mins[2] = u3
                        if u1 > maxs[0]: maxs[0] = u1
                        if u2 > maxs[1]: maxs[1] = u2
                        if u3 > maxs[2]: maxs[2] = u3
                        any_node2 = True
                exp_faces_pts.Next()
            if any_node2:
                face_extents = (float(maxs[0]-mins[0]), float(maxs[1]-mins[1]), float(maxs[2]-mins[2]))
                z_min_proj = float(mins[2])
                z_max_proj = float(maxs[2])

            # Measure dominant thickness using largest-area parallel planar faces aligned with z_axis
            try:
                from OCC.Core.BRepAdaptor import BRepAdaptor_Surface as _BRepAdaptorSurface2
                from OCC.Core.GeomAbs import GeomAbs_Plane as _GA_Plane2
                from OCC.Core.BRepGProp import brepgprop_SurfaceProperties as _surfProps2
                from OCC.Core.GProp import GProp_GProps as _GProps2
                import math as _m

                # Collect planar faces aligned with z_axis and compute plane offsets along z_axis
                faces_info = []  # (area, offset_s, sign)
                exp_faces_z = _TE_Explorer(shape, _TA_FACE)
                while exp_faces_z.More():
                    fz = exp_faces_z.Current()
                    try:
                        srf = _BRepAdaptorSurface2(fz)
                        if srf.GetType() == _GA_Plane2:
                            pln = srf.Plane()
                            ndir = pln.Axis().Direction()
                            nvec = _normalize((float(ndir.X()), float(ndir.Y()), float(ndir.Z())))
                            dotz = _dot(nvec, z_axis)
                            if abs(dotz) >= 0.985:  # ~10° within z_axis
                                # area
                                gp2 = _GProps2()
                                _surfProps2(fz, gp2)
                                area = float(gp2.Mass())
                                # plane reference point
                                p0 = pln.Location()
                                s_off = float(p0.X())*z_axis[0] + float(p0.Y())*z_axis[1] + float(p0.Z())*z_axis[2]
                                sign = 1 if dotz >= 0 else -1
                                faces_info.append((area, s_off, sign))
                    except Exception:
                        pass
                    exp_faces_z.Next()

                if faces_info:
                    # Group by offset with tolerance to merge coplanar patches
                    tol = 0.20  # mm
                    def _group_by_offset(entries):
                        groups = []  # (total_area, s_mean, members)
                        for (a, s, sign, face_obj) in entries:
                            placed = False
                            for g in groups:
                                if abs(s - g[1]) <= tol:
                                    # running mean weighted by area
                                    ta = g[0] + a
                                    g[1] = (g[1]*g[0] + s*a)/max(ta, 1e-9)
                                    g[0] = ta
                                    g[2].append((a, s, sign, face_obj))
                                    placed = True
                                    break
                            if not placed:
                                groups.append([a, s, [(a, s, sign, face_obj)]])
                        # sort by area desc
                        groups.sort(key=lambda x: x[0], reverse=True)
                        return groups

                    # split entries by normal sign (no face refs needed)
                    top_entries = [(a, s, sign, None) for (a, s, sign) in faces_info if sign > 0]
                    bot_entries = [(a, s, sign, None) for (a, s, sign) in faces_info if sign < 0]

                    # We need actual face objects; re-scan assigning faces to entries
                    if not top_entries or not bot_entries:
                        pass
                    else:
                        # Build groups
                        gtop = _group_by_offset(top_entries)
                        gbot = _group_by_offset(bot_entries)
                        if gtop and gbot:
                            # Prefer groups near the external extremes of z projection
                            ext_tol = 0.50  # mm window near extremes
                            # find top group closest to z_max_proj
                            top_area, top_s, top_members = min(
                                gtop,
                                key=lambda g: abs(g[1] - z_max_proj)
                            ) if 'z_max_proj' in locals() else gtop[0]
                            # find bottom group closest to z_min_proj
                            bot_area, bot_s, bot_members = min(
                                gbot,
                                key=lambda g: abs(g[1] - z_min_proj)
                            ) if 'z_min_proj' in locals() else gbot[0]

                            # If they are not close to extremes within tolerance, fallback to largest-area groups
                            if 'z_max_proj' in locals() and abs(top_s - z_max_proj) > ext_tol:
                                top_area, top_s, top_members = gtop[0]
                            if 'z_min_proj' in locals() and abs(bot_s - z_min_proj) > ext_tol:
                                bot_area, bot_s, bot_members = gbot[0]

                            if top_area > 0 and bot_area > 0:
                                face_dominant_thickness = float(top_s - bot_s)
                                if face_dominant_thickness <= 0:
                                    face_dominant_thickness = None
            except Exception:
                face_dominant_thickness = None
    except Exception:
        face_axes = None
        face_extents = None
        face_dominant_thickness = None

    # If principal extents are available, refine the thinnest dimension using large parallel planar faces
    refined_thickness = None
    thin_axis_index = None
    if principal_extents is not None and principal_axes is not None:
        try:
            # Identify thin axis
            dims_axes = list(principal_extents)
            thin_axis_index = int(min(range(3), key=lambda i: dims_axes[i]))
            thin_axis = principal_axes[thin_axis_index]

            # Scan faces to collect large planar faces aligned with thin axis
            from OCC.Core.TopAbs import TopAbs_FACE
            from OCC.Core.TopExp import TopExp_Explorer as _TopExpExplorer
            from OCC.Core.BRepAdaptor import BRepAdaptor_Surface as _BRepAdaptorSurface
            from OCC.Core.GeomAbs import GeomAbs_Plane
            from OCC.Core.BRepGProp import brepgprop_SurfaceProperties as _surfProps
            import math as _m

            aligned = []  # list of (area, s_avg, s_min, s_max, sign)
            aligned_faces = []  # list of dicts with face refs and metrics
            exp_faces3 = _TopExpExplorer(shape, TopAbs_FACE)
            while exp_faces3.More():
                face = exp_faces3.Current()
                try:
                    surf = _BRepAdaptorSurface(face)
                    if surf.GetType() == GeomAbs_Plane:
                        pln = surf.Plane()
                        # Plane normal
                        n = pln.Axis().Direction()
                        nvec = (float(n.X()), float(n.Y()), float(n.Z()))
                        dot = abs(nvec[0]*thin_axis[0] + nvec[1]*thin_axis[1] + nvec[2]*thin_axis[2])
                        # Accept faces whose normals align with thin axis within ~11.5° (cos>=0.98)
                        if dot >= 0.98:
                            # Face area
                            gp = GProp_GProps()
                            _surfProps(face, gp)
                            area = float(gp.Mass())
                            # Compute offsets from triangulation nodes projected along the face normal
                            from OCC.Core.TopLoc import TopLoc_Location as _TopLocLocation
                            from OCC.Core.BRep import BRep_Tool as _BRepTool
                            from OCC.Core.BRepMesh import BRepMesh_IncrementalMesh as _IncMesh
                            from OCC.Core.gp import gp_Pnt as _gp_Pnt

                            s_vals = []
                            try:
                                _loc = _TopLocLocation()
                                tri = _BRepTool.Triangulation(face, _loc)
                                if tri is None:
                                    try:
                                        _msh = _IncMesh(shape, 0.15)
                                        _msh.Perform()
                                        tri = _BRepTool.Triangulation(face, _loc)
                                    except Exception:
                                        tri = None
                                if tri is not None:
                                    trsf = _loc.Transformation()
                                    # Try Nodes() first
                                    try:
                                        nodes = tri.Nodes()
                                        nb = int(nodes.Length())
                                        for i in range(1, nb + 1):
                                            _p = nodes.Value(i)
                                            p = _gp_Pnt(float(_p.X()), float(_p.Y()), float(_p.Z()))
                                            try:
                                                p.Transform(trsf)
                                            except Exception:
                                                pass
                                            sx, sy, sz = float(p.X()), float(p.Y()), float(p.Z())
                                            s_vals.append(sx*nvec[0] + sy*nvec[1] + sz*nvec[2])
                                    except Exception:
                                        try:
                                            nb = int(tri.NbNodes())
                                            for i in range(1, nb + 1):
                                                _p = tri.Node(i)
                                                p = _gp_Pnt(float(_p.X()), float(_p.Y()), float(_p.Z()))
                                                try:
                                                    p.Transform(trsf)
                                                except Exception:
                                                    pass
                                                sx, sy, sz = float(p.X()), float(p.Y()), float(p.Z())
                                                s_vals.append(sx*nvec[0] + sy*nvec[1] + sz*nvec[2])
                                        except Exception:
                                            pass
                            except Exception:
                                pass
                            if s_vals:
                                s_min = float(min(s_vals))
                                s_max = float(max(s_vals))
                                s_avg = (s_min + s_max) * 0.5
                            else:
                                # Fallback to plane location if triangulation unavailable
                                loc = pln.Location()
                                s_avg = float(loc.X())*nvec[0] + float(loc.Y())*nvec[1] + float(loc.Z())*nvec[2]
                                s_min = s_avg
                                s_max = s_avg
                            true_dot = (nvec[0]*thin_axis[0] + nvec[1]*thin_axis[1] + nvec[2]*thin_axis[2])
                            sign = 1 if true_dot >= 0 else -1
                            aligned.append((area, s_avg, s_min, s_max, sign))
                            aligned_faces.append({
                                'face': face,
                                'area': area,
                                'sign': sign,
                                's_avg': s_avg,
                                's_min': s_min,
                                's_max': s_max,
                            })
                except Exception:
                    pass
                exp_faces3.Next()

            if len(aligned) >= 2:
                # Separate into top/bottom by normal sign relative to thin axis
                top = [(area, s_avg, s_min, s_max) for (area, s_avg, s_min, s_max, sign) in aligned if sign > 0]
                bottom = [(area, s_avg, s_min, s_max) for (area, s_avg, s_min, s_max, sign) in aligned if sign < 0]

                def _group_by_offset(items, tol=0.10):
                    groups = []  # (sum_area, avg_offset, min_offset, max_offset)
                    for area, s_avg, s_min, s_max in items:
                        placed = False
                        for i in range(len(groups)):
                            g_area, g_s, g_min, g_max = groups[i]
                            if abs(s_avg - g_s) <= tol:
                                new_area = g_area + area
                                new_s = (g_s * g_area + s_avg * area) / max(new_area, 1e-9)
                                groups[i] = (new_area, new_s, min(g_min, s_min), max(g_max, s_max))
                                placed = True
                                break
                        if not placed:
                            groups.append((area, s_avg, s_min, s_max))
                    groups.sort(key=lambda x: x[0], reverse=True)
                    return groups

                top_groups = _group_by_offset(top)
                bottom_groups = _group_by_offset(bottom)

                if top_groups and bottom_groups:
                    g_top_area, g_top_s, g_top_min, g_top_max = top_groups[0]
                    g_bot_area, g_bot_s, g_bot_min, g_bot_max = bottom_groups[0]
                    if g_top_area > 0 and g_bot_area > 0:
                        # Measure using extremes from dominant groups
                        delta = float(g_top_max - g_bot_min)
                        if delta >= 0.1:
                            refined_thickness = delta
                    else:
                        # Fallback: cross-pair among top 2 per side and pick max separation
                        candidates = []
                        for (a1, s1, m1, M1) in top_groups[:2]:
                            for (a2, s2, m2, M2) in bottom_groups[:2]:
                                if a1 > 0 and a2 > 0:
                                    candidates.append(float(M1 - m2))
                        if candidates:
                            refined_thickness = max(candidates)
                # Absolute fallback combining all planes if one side missing
                if refined_thickness is None:
                    # Use extremes across all aligned planar faces
                    all_groups = _group_by_offset([(a, s_avg, s_min, s_max) for (a, s_avg, s_min, s_max, _) in aligned])
                    mins = [g[2] for g in all_groups[:4] if len(all_groups) >= 1]
                    maxs = [g[3] for g in all_groups[:4] if len(all_groups) >= 1]
                    if mins and maxs:
                        refined_thickness = float(max(maxs) - min(mins))
                if refined_thickness <= 0:
                    refined_thickness = None

            # Exact/extracted distance between largest parallel outer faces (robust thickness)
            try:
                if aligned_faces:
                    max_area = max(e['area'] for e in aligned_faces)
                    # Keep only faces with substantial area (ignore small internal patches)
                    area_cut = max_area * 0.30
                    top_candidates = [e for e in aligned_faces if e['sign'] > 0 and e['area'] >= area_cut]
                    bot_candidates = [e for e in aligned_faces if e['sign'] < 0 and e['area'] >= area_cut]
                    if top_candidates and bot_candidates:
                        # Use extreme offsets along the thin axis across dominant faces
                        t_extreme = float(max(e['s_max'] for e in top_candidates) - min(e['s_min'] for e in bot_candidates))
                        if t_extreme > 0.0:
                            refined_thickness = t_extreme
                        else:
                            # Fallback to geometric distance in case extremes fail
                            try:
                                top_sel = sorted(top_candidates, key=lambda e: (e['area'], e['s_max']), reverse=True)[0]
                                bot_sel = sorted(bot_candidates, key=lambda e: (e['area'], -e['s_min']), reverse=True)[0]
                                from OCC.Core.BRepExtrema import BRepExtrema_DistShapeShape
                                dss = BRepExtrema_DistShapeShape(top_sel['face'], bot_sel['face'])
                                dss.Perform()
                                if dss.IsDone():
                                    dist_val = float(dss.Value())
                                    if dist_val > 0.0:
                                        refined_thickness = dist_val
                            except Exception:
                                pass
            except Exception:
                pass
            # Mesh-based reference points thickness (project triangulation nodes along thin axis)
            try:
                from OCC.Core.BRepMesh import BRepMesh_IncrementalMesh
                from OCC.Core.BRep import BRep_Tool as _BRepTool
                from OCC.Core.TopLoc import TopLoc_Location as _TopLocLocation
                from OCC.Core.TopAbs import TopAbs_FACE as _TA_FACE
                from OCC.Core.TopExp import TopExp_Explorer as _TE_Explorer
                from OCC.Core.BRepAdaptor import BRepAdaptor_Surface as _BRepAdaptorSurface
                from OCC.Core.GeomAbs import GeomAbs_Plane
                from OCC.Core.gp import gp_Pnt as _gp_Pnt

                # Triangulate with a moderate deflection to sample points
                try:
                    _mesher = BRepMesh_IncrementalMesh(shape, 0.20)
                    _mesher.Perform()
                except Exception:
                    pass

                exp_faces_m = _TE_Explorer(shape, _TA_FACE)
                min_s = None
                max_s = None
                while exp_faces_m.More():
                    f = exp_faces_m.Current()
                    try:
                        # Only consider planar faces whose normals align with thin axis
                        try:
                            _surf = _BRepAdaptorSurface(f)
                            if _surf.GetType() != GeomAbs_Plane:
                                raise RuntimeError('skip non-plane')
                            _pln = _surf.Plane()
                            _dn = _pln.Axis().Direction()
                            _nvec = (float(_dn.X()), float(_dn.Y()), float(_dn.Z()))
                            _dot = abs(_nvec[0]*thin_axis[0] + _nvec[1]*thin_axis[1] + _nvec[2]*thin_axis[2])
                            if _dot < 0.98:
                                raise RuntimeError('skip misaligned plane')
                        except Exception:
                            # If surface interrogation fails, skip this face from mesh projection
                            raise

                        loc = _TopLocLocation()
                        tri = _BRepTool.Triangulation(f, loc)
                        if tri is not None:
                            trsf = loc.Transformation()
                            # Prefer direct node access when available
                            try:
                                nodes = tri.Nodes()
                                nb = int(nodes.Length())
                                for i in range(1, nb + 1):
                                    _p = nodes.Value(i)
                                    p = _gp_Pnt(float(_p.X()), float(_p.Y()), float(_p.Z()))
                                    try:
                                        p.Transform(trsf)
                                    except Exception:
                                        pass
                                    sx, sy, sz = float(p.X()), float(p.Y()), float(p.Z())
                                    s = sx*thin_axis[0] + sy*thin_axis[1] + sz*thin_axis[2]
                                    if min_s is None or s < min_s:
                                        min_s = s
                                    if max_s is None or s > max_s:
                                        max_s = s
                            except Exception:
                                # Fallback using NbNodes/Node accessors
                                try:
                                    nb = int(tri.NbNodes())
                                    for i in range(1, nb + 1):
                                        _p = tri.Node(i)
                                        p = _gp_Pnt(float(_p.X()), float(_p.Y()), float(_p.Z()))
                                        try:
                                            p.Transform(trsf)
                                        except Exception:
                                            pass
                                        sx, sy, sz = float(p.X()), float(p.Y()), float(p.Z())
                                        s = sx*thin_axis[0] + sy*thin_axis[1] + sz*thin_axis[2]
                                        if min_s is None or s < min_s:
                                            min_s = s
                                        if max_s is None or s > max_s:
                                            max_s = s
                                except Exception:
                                    pass
                    except Exception:
                        pass
                    exp_faces_m.Next()

                if min_s is not None and max_s is not None and max_s > min_s:
                    mesh_thickness = float(max_s - min_s)
                    # Use mesh-based measurement only if planar grouping failed or disagrees notably
                    if refined_thickness is None or abs(mesh_thickness - refined_thickness) > 0.2:
                        refined_thickness = mesh_thickness
            except Exception:
                pass
        except Exception:
            refined_thickness = None

        # Histogram-based nominal thickness (robust to small local bosses/ribs)
        hist_thickness = None
        try:
            if thin_axis_index is not None:
                # Collect projected coordinates s along thin_axis from triangulation nodes of planar faces
                from OCC.Core.TopAbs import TopAbs_FACE as _TA_FACE_H
                from OCC.Core.TopExp import TopExp_Explorer as _TE_Explorer_H
                from OCC.Core.BRep import BRep_Tool as _BRepTool_H
                from OCC.Core.TopLoc import TopLoc_Location as _TopLocLocation_H
                from OCC.Core.BRepAdaptor import BRepAdaptor_Surface as _BRepAdaptorSurface_H
                from OCC.Core.GeomAbs import GeomAbs_Plane as _GeomAbs_Plane_H
                from OCC.Core.gp import gp_Pnt as _gp_Pnt_H
                import math as _m

                s_vals = []
                exp_faces_h = _TE_Explorer_H(shape, _TA_FACE_H)
                while exp_faces_h.More():
                    f = exp_faces_h.Current()
                    try:
                        _surf = _BRepAdaptorSurface_H(f)
                        if _surf.GetType() != _GeomAbs_Plane_H:
                            raise RuntimeError('skip non-plane')
                        _pln = _surf.Plane()
                        _dn = _pln.Axis().Direction()
                        _nvec = (float(_dn.X()), float(_dn.Y()), float(_dn.Z()))
                        _dot = abs(_nvec[0]*thin_axis[0] + _nvec[1]*thin_axis[1] + _nvec[2]*thin_axis[2])
                        if _dot < 0.98:
                            raise RuntimeError('skip misaligned plane')

                        loc = _TopLocLocation_H()
                        tri = _BRepTool_H.Triangulation(f, loc)
                        if tri is not None:
                            trsf = loc.Transformation()
                            try:
                                nodes = tri.Nodes()
                                nb = int(nodes.Length())
                                for i in range(1, nb + 1):
                                    _p = nodes.Value(i)
                                    p = _gp_Pnt_H(float(_p.X()), float(_p.Y()), float(_p.Z()))
                                    try:
                                        p.Transform(trsf)
                                    except Exception:
                                        pass
                                    sx, sy, sz = float(p.X()), float(p.Y()), float(p.Z())
                                    s_vals.append(sx*thin_axis[0] + sy*thin_axis[1] + sz*thin_axis[2])
                            except Exception:
                                try:
                                    nb = int(tri.NbNodes())
                                    for i in range(1, nb + 1):
                                        _p = tri.Node(i)
                                        p = _gp_Pnt_H(float(_p.X()), float(_p.Y()), float(_p.Z()))
                                        try:
                                            p.Transform(trsf)
                                        except Exception:
                                            pass
                                        sx, sy, sz = float(p.X()), float(p.Y()), float(p.Z())
                                        s_vals.append(sx*thin_axis[0] + sy*thin_axis[1] + sz*thin_axis[2])
                                except Exception:
                                    pass
                    except Exception:
                        pass
                    exp_faces_h.Next()

                if len(s_vals) >= 100:
                    s_min = float(min(s_vals))
                    s_max = float(max(s_vals))
                    span = s_max - s_min
                    if span > 1.0:
                        # Build histogram and smooth
                        bin_size = 0.25  # mm
                        bins = max(10, int(_m.ceil(span / bin_size)))
                        counts = [0] * bins
                        for s in s_vals:
                            idx = int(_m.floor((s - s_min) / bin_size))
                            if 0 <= idx < bins:
                                counts[idx] += 1
                        # 3-bin moving average smoothing
                        smooth = counts[:]
                        for i in range(bins):
                            acc = counts[i]
                            if i > 0:
                                acc += counts[i-1]
                            if i+1 < bins:
                                acc += counts[i+1]
                            smooth[i] = acc / 3.0
                        # Pick left and right peaks (near extremes) to avoid internal features
                        left_range = max(3, int(bins * 0.25))
                        right_start = max(left_range, int(bins * 0.75))
                        left_idx = max(range(left_range), key=lambda i: smooth[i])
                        right_idx = max(range(right_start, bins), key=lambda i: smooth[i])
                        s_left = s_min + (left_idx + 0.5) * bin_size
                        s_right = s_min + (right_idx + 0.5) * bin_size
                        cand = abs(s_right - s_left)
                        if cand > 0.5:
                            hist_thickness = cand
        except Exception:
            hist_thickness = None

    # Detect cylinder by scanning faces
    from OCC.Core.TopAbs import TopAbs_FACE
    from OCC.Core.TopExp import TopExp_Explorer
    from OCC.Core.BRepAdaptor import BRepAdaptor_Surface
    from OCC.Core.GeomAbs import GeomAbs_Cylinder

    exp_faces = TopExp_Explorer(shape, TopAbs_FACE)
    cylinder_radius = None
    cylinder_axis_dir = None
    cylinder_area = 0.0
    # Compute total surface area
    try:
        gp_total = GProp_GProps()
        brepgprop_SurfaceProperties(shape, gp_total)
        total_surface_area = float(gp_total.Mass())
    except Exception:
        total_surface_area = None

    # Group cylindrical faces by axis, then choose cluster with maximum radius
    cyl_faces = []  # [{'radius': r, 'axis': (ux,uy,uz), 'area': a, 'axis_pt': (x,y,z)}]
    while exp_faces.More():
        shape_face = exp_faces.Current()
        try:
            surf = BRepAdaptor_Surface(shape_face)
            if surf.GetType() == GeomAbs_Cylinder:
                cyl = surf.Cylinder()
                r = float(cyl.Radius())
                ax1 = cyl.Axis()
                d = ax1.Direction()
                # normalize axis direction
                ux, uy, uz = float(d.X()), float(d.Y()), float(d.Z())
                norm = (ux*ux + uy*uy + uz*uz) ** 0.5 or 1.0
                axu = (ux / norm, uy / norm, uz / norm)
                loc = ax1.Location()
                axis_pt = (float(loc.X()), float(loc.Y()), float(loc.Z()))
                # face area
                gp_face = GProp_GProps()
                brepgprop_SurfaceProperties(shape_face, gp_face)
                f_area = float(gp_face.Mass())
                cyl_faces.append({'radius': r, 'axis': axu, 'area': f_area, 'axis_pt': axis_pt})
        except Exception:
            pass
        exp_faces.Next()

    # Cluster faces by axis similarity (ignore sign), aggregate area, pick max radius per cluster
    clusters = []  # [{'rep_axis': (x,y,z), 'total_area': a, 'max_radius': r}]
    def _dot(a, b):
        return a[0]*b[0] + a[1]*b[1] + a[2]*b[2]
    for f in cyl_faces:
        placed = False
        for c in clusters:
            # axis similarity: allow opposite directions as same axis
            sim = abs(_dot(f['axis'], c['rep_axis']))
            if sim >= 0.98:
                c['total_area'] += f['area']
                if f['radius'] > c['max_radius']:
                    c['max_radius'] = f['radius']
                placed = True
                break
        if not placed:
            clusters.append({'rep_axis': f['axis'], 'total_area': f['area'], 'max_radius': f['radius']})

    cylinder_axis_point = None
    if clusters:
        # choose cluster with largest radius; outer stock should dominate
        best = sorted(clusters, key=lambda c: c['max_radius'], reverse=True)[0]
        cylinder_axis_dir = best['rep_axis']
        cylinder_area = best['total_area']
        # pick axis point from face with largest radius in this cluster
        import math as _m
        tol = 1e-6
        candidates = [f for f in cyl_faces if abs(_dot(f['axis'], cylinder_axis_dir)) >= 0.98]
        if candidates:
            best_face = sorted(candidates, key=lambda f: f['radius'], reverse=True)[0]
            cylinder_radius = best_face['radius']
            cylinder_axis_point = best_face.get('axis_pt')
        else:
            cylinder_radius = best['max_radius']

    result = {
        'bbox_mm': {
            'width_mm': aabb_dx,
            'depth_mm': aabb_dy,
            'height_mm': aabb_dz,
        }
    }
    if obb_available:
        result['obb_mm'] = {
            'width_mm': obb_dims[0],
            'depth_mm': obb_dims[1],
            'height_mm': obb_dims[2],
        }

    if cylinder_radius is not None and cylinder_axis_dir is not None:
        # Measure cylinder length by projecting triangulation nodes along cylinder axis
        import math as _m
        length_mm = None
        try:
            from OCC.Core.TopAbs import TopAbs_FACE as _TAF
            from OCC.Core.TopExp import TopExp_Explorer as _TE
            from OCC.Core.BRep import BRep_Tool as _BT
            from OCC.Core.TopLoc import TopLoc_Location as _TL
            from OCC.Core.gp import gp_Pnt as _P
            # normalize axis
            axn = cylinder_axis_dir
            n = _m.sqrt(axn[0]*axn[0] + axn[1]*axn[1] + axn[2]*axn[2]) or 1.0
            axu = (axn[0]/n, axn[1]/n, axn[2]/n)
            min_s = float('inf')
            max_s = float('-inf')
            exp_len = _TE(shape, _TAF)
            while exp_len.More():
                f = exp_len.Current()
                loc = _TL()
                tri = _BT.Triangulation(f, loc)
                if tri:
                    trsf = loc.Transformation()
                    # Prefer Nodes() when available
                    try:
                        nodes = tri.Nodes()
                        nb = int(nodes.Length())
                        for i in range(1, nb+1):
                            _p = nodes.Value(i)
                            p = _P(float(_p.X()), float(_p.Y()), float(_p.Z()))
                            try:
                                p.Transform(trsf)
                            except Exception:
                                pass
                            x, y, z = float(p.X()), float(p.Y()), float(p.Z())
                            s = x*axu[0] + y*axu[1] + z*axu[2]
                            if s < min_s: min_s = s
                            if s > max_s: max_s = s
                    except Exception:
                        try:
                            nb = int(tri.NbNodes())
                            for i in range(1, nb+1):
                                _p = tri.Node(i)
                                p = _P(float(_p.X()), float(_p.Y()), float(_p.Z()))
                                try:
                                    p.Transform(trsf)
                                except Exception:
                                    pass
                                x, y, z = float(p.X()), float(p.Y()), float(p.Z())
                                s = x*axu[0] + y*axu[1] + z*axu[2]
                                if s < min_s: min_s = s
                                if s > max_s: max_s = s
                        except Exception:
                            pass
                exp_len.Next()
            if max_s > min_s and max_s < float('inf') and min_s > float('-inf'):
                length_mm = float(max_s - min_s)
        except Exception:
            length_mm = None

        # Fallback length from OBB/AABB mapping if projection failed
        if length_mm is None:
            if prefer_obb and obb_available and obb_axes:
                dots = [
                    abs(cylinder_axis_dir[0]*obb_axes[0][0] + cylinder_axis_dir[1]*obb_axes[0][1] + cylinder_axis_dir[2]*obb_axes[0][2]),
                    abs(cylinder_axis_dir[0]*obb_axes[1][0] + cylinder_axis_dir[1]*obb_axes[1][1] + cylinder_axis_dir[2]*obb_axes[1][2]),
                    abs(cylinder_axis_dir[0]*obb_axes[2][0] + cylinder_axis_dir[1]*obb_axes[2][1] + cylinder_axis_dir[2]*obb_axes[2][2]),
                ]
                axis_index = int(dots.index(max(dots)))
                length_mm = obb_dims[axis_index]
            else:
                ax = [abs(cylinder_axis_dir[0]), abs(cylinder_axis_dir[1]), abs(cylinder_axis_dir[2])]
                axis_index = int(ax.index(max(ax)))
                length_mm = [aabb_dx, aabb_dy, aabb_dz][axis_index]

        # Consider circular edges perpendicular to axis to capture largest steps/rims
        try:
            from OCC.Core.TopAbs import TopAbs_EDGE as _TAE
            from OCC.Core.TopExp import TopExp_Explorer as _TEE
            from OCC.Core.BRepAdaptor import BRepAdaptor_Curve as _BAC
            from OCC.Core.GeomAbs import GeomAbs_Circle as _GA_Circle
            # Centre of mass as axis point reference
            try:
                _vprops = GProp_GProps()
                brepgprop_VolumeProperties(shape, _vprops)
                _com = _vprops.CentreOfMass()
                com_pt = (float(_com.X()), float(_com.Y()), float(_com.Z()))
            except Exception:
                com_pt = (0.0, 0.0, 0.0)
            # unit axis
            import math as _m
            _n = _m.sqrt(cylinder_axis_dir[0]**2 + cylinder_axis_dir[1]**2 + cylinder_axis_dir[2]**2) or 1.0
            _axu = (cylinder_axis_dir[0]/_n, cylinder_axis_dir[1]/_n, cylinder_axis_dir[2]/_n)
            max_circle_r = None
            exp_edges = _TEE(shape, _TAE)
            while exp_edges.More():
                e = exp_edges.Current()
                try:
                    c = _BAC(e)
                    if c.GetType() == _GA_Circle:
                        circ = c.Circle()
                        ax = circ.Axis().Direction()
                        nvec = (float(ax.X()), float(ax.Y()), float(ax.Z()))
                        # Circle plane normal should align with cylinder axis (allow tolerance)
                        dot = abs(nvec[0]*cylinder_axis_dir[0] + nvec[1]*cylinder_axis_dir[1] + nvec[2]*cylinder_axis_dir[2])
                        if dot >= 0.90:
                            # Check circle centre proximity to axis line
                            cen = circ.Location()
                            pc = (float(cen.X()), float(cen.Y()), float(cen.Z()))
                            # distance from point to axis through COM: |(pc-com) x axu|
                            vx = pc[0] - com_pt[0]
                            vy = pc[1] - com_pt[1]
                            vz = pc[2] - com_pt[2]
                            cx = vy*_axu[2] - vz*_axu[1]
                            cy = vz*_axu[0] - vx*_axu[2]
                            cz = vx*_axu[1] - vy*_axu[0]
                            dist = _m.sqrt(cx*cx + cy*cy + cz*cz)
                            if dist <= 10.0:  # within 10mm of axis
                                r = float(circ.Radius())
                                if (max_circle_r is None) or (r > max_circle_r):
                                    max_circle_r = r
                except Exception:
                    pass
                exp_edges.Next()
        except Exception:
            max_circle_r = None

        # Mesh-based largest coaxial radius to axis line (true-geometry measure)
        mesh_max_r = None
        try:
            from OCC.Core.BRepMesh import BRepMesh_IncrementalMesh as _IncMesh_R
            from OCC.Core.BRep import BRep_Tool as _BRepTool_R
            from OCC.Core.TopLoc import TopLoc_Location as _TopLoc_R
            from OCC.Core.TopAbs import TopAbs_FACE as _TAF_R
            from OCC.Core.TopExp import TopExp_Explorer as _TE_R
            from OCC.Core.gp import gp_Pnt as _P_R
            # axis point fallback
            P0 = cylinder_axis_point if cylinder_axis_point is not None else com_pt
            ux, uy, uz = _axu
            # triangulate moderately
            try:
                _mesher_r = _IncMesh_R(shape, 0.20)
                _mesher_r.Perform()
            except Exception:
                pass
            exp_r = _TE_R(shape, _TAF_R)
            while exp_r.More():
                f = exp_r.Current()
                loc = _TopLoc_R()
                tri = _BRepTool_R.Triangulation(f, loc)
                if tri:
                    trsf = loc.Transformation()
                    # prefer Nodes when available
                    try:
                        nodes = tri.Nodes()
                        nb = int(nodes.Length())
                        for i in range(1, nb+1):
                            _p = nodes.Value(i)
                            p = _P_R(float(_p.X()), float(_p.Y()), float(_p.Z()))
                            try:
                                p.Transform(trsf)
                            except Exception:
                                pass
                            x, y, z = float(p.X()), float(p.Y()), float(p.Z())
                            vx, vy, vz = x - P0[0], y - P0[1], z - P0[2]
                            # radial vector component: v - (v·u)u
                            dotv = vx*ux + vy*uy + vz*uz
                            rx = vx - dotv*ux
                            ry = vy - dotv*uy
                            rz = vz - dotv*uz
                            rlen = _m.sqrt(rx*rx + ry*ry + rz*rz)
                            if (mesh_max_r is None) or (rlen > mesh_max_r):
                                mesh_max_r = rlen
                    except Exception:
                        try:
                            nb = int(tri.NbNodes())
                            for i in range(1, nb+1):
                                _p = tri.Node(i)
                                p = _P_R(float(_p.X()), float(_p.Y()), float(_p.Z()))
                                try:
                                    p.Transform(trsf)
                                except Exception:
                                    pass
                                x, y, z = float(p.X()), float(p.Y()), float(p.Z())
                                vx, vy, vz = x - P0[0], y - P0[1], z - P0[2]
                                dotv = vx*ux + vy*uy + vz*uz
                                rx = vx - dotv*ux
                                ry = vy - dotv*uy
                                rz = vz - dotv*uz
                                rlen = _m.sqrt(rx*rx + ry*ry + rz*rz)
                                if (mesh_max_r is None) or (rlen > mesh_max_r):
                                    mesh_max_r = rlen
                        except Exception:
                            pass
                exp_r.Next()
        except Exception:
            mesh_max_r = None

        # Radial profile along axis: slice nodes by s (projection along axis), pick per-slice max radius
        profile_max_r = None
        profile_bins_debug = None
        profile_meta = None
        try:
            from OCC.Core.BRepMesh import BRepMesh_IncrementalMesh as _IncMesh_P
            from OCC.Core.BRep import BRep_Tool as _BRepTool_P
            from OCC.Core.TopLoc import TopLoc_Location as _TopLoc_P
            from OCC.Core.TopAbs import TopAbs_FACE as _TAF_P
            from OCC.Core.TopExp import TopExp_Explorer as _TE_P
            from OCC.Core.gp import gp_Pnt as _P_P
            # axis ref
            P0p = cylinder_axis_point if cylinder_axis_point is not None else com_pt
            ux, uy, uz = _axu
            # triangulate
            try:
                _mesher_p = _IncMesh_P(shape, 0.20)
                _mesher_p.Perform()
            except Exception:
                pass
            # First pass to get s-range
            s_min = None
            s_max = None
            exp_p = _TE_P(shape, _TAF_P)
            nodes_cache = []
            while exp_p.More():
                f = exp_p.Current()
                loc = _TopLoc_P()
                tri = _BRepTool_P.Triangulation(f, loc)
                if tri:
                    trsf = loc.Transformation()
                    try:
                        nodes = tri.Nodes()
                        nb = int(nodes.Length())
                        for i in range(1, nb+1):
                            _p = nodes.Value(i)
                            p = _P_P(float(_p.X()), float(_p.Y()), float(_p.Z()))
                            try:
                                p.Transform(trsf)
                            except Exception:
                                pass
                            x, y, z = float(p.X()), float(p.Y()), float(p.Z())
                            vx, vy, vz = x - P0p[0], y - P0p[1], z - P0p[2]
                            s = vx*ux + vy*uy + vz*uz
                            nodes_cache.append((x, y, z, s))
                            if s_min is None or s < s_min: s_min = s
                            if s_max is None or s > s_max: s_max = s
                    except Exception:
                        try:
                            nb = int(tri.NbNodes())
                            for i in range(1, nb+1):
                                _p = tri.Node(i)
                                p = _P_P(float(_p.X()), float(_p.Y()), float(_p.Z()))
                                try:
                                    p.Transform(trsf)
                                except Exception:
                                    pass
                                x, y, z = float(p.X()), float(p.Y()), float(p.Z())
                                vx, vy, vz = x - P0p[0], y - P0p[1], z - P0p[2]
                                s = vx*ux + vy*uy + vz*uz
                                nodes_cache.append((x, y, z, s))
                                if s_min is None or s < s_min: s_min = s
                                if s_max is None or s > s_max: s_max = s
                        except Exception:
                            pass
                exp_p.Next()
            # Build bins and compute per-bin max radius
            if s_min is not None and s_max is not None and s_max > s_min:
                import math as _m
                span = s_max - s_min
                # default finer resolution; allow override via query args
                bin_size = 0.25  # mm
                try:
                    from flask import request as _req
                    _bin_mm_arg = _req.args.get('profile_bin_mm', None)
                    _slices_arg = _req.args.get('profile_slices', None)
                except Exception:
                    _bin_mm_arg = None
                    _slices_arg = None
                if _bin_mm_arg:
                    try:
                        bval = float(_bin_mm_arg)
                        if bval > 0.05:
                            bin_size = bval
                    except Exception:
                        pass
                bins = max(5, int(_m.ceil(span / bin_size)))
                if _slices_arg:
                    try:
                        sval = int(_slices_arg)
                        if sval >= 8:
                            bins = sval
                            bin_size = span / float(bins)
                    except Exception:
                        pass
                max_r_bins = [0.0] * bins
                for (x, y, z, s) in nodes_cache:
                    vx, vy, vz = x - P0p[0], y - P0p[1], z - P0p[2]
                    dotv = vx*ux + vy*uy + vz*uz
                    rx = vx - dotv*ux
                    ry = vy - dotv*uy
                    rz = vz - dotv*uz
                    rlen = _m.sqrt(rx*rx + ry*ry + rz*rz)
                    idx = int(_m.floor((s - s_min) / bin_size))
                    if 0 <= idx < bins:
                        if rlen > max_r_bins[idx]:
                            max_r_bins[idx] = rlen
                # pick global max across slices
                profile_max_r = max(max_r_bins) if max_r_bins else None
                # build debug profile
                try:
                    limit = min(bins, 256)
                    profile_bins_debug = []
                    for i in range(limit):
                        s_center = s_min + (i + 0.5) * bin_size
                        r = float(max_r_bins[i])
                        profile_bins_debug.append({'s_mm': s_center, 'r_mm': r, 'd_mm': 2.0 * r})
                    profile_meta = {'bin_mm': float(bin_size), 's_min_mm': float(s_min), 's_max_mm': float(s_max)}
                except Exception:
                    pass
        except Exception:
            profile_max_r = None

        diameter_mm = 2.0 * cylinder_radius
        # prefer true-geometry circle edges if larger
        if max_circle_r is not None and (2.0 * max_circle_r) > diameter_mm:
            diameter_mm = 2.0 * max_circle_r
        # else prefer mesh-based largest coaxial radius if larger
        if mesh_max_r is not None and (2.0 * mesh_max_r) > diameter_mm:
            diameter_mm = 2.0 * mesh_max_r
        # else prefer radial-profile max if larger
        if profile_max_r is not None and (2.0 * profile_max_r) > diameter_mm:
            diameter_mm = 2.0 * profile_max_r
        # Validate cylinder: Use Volume Ratio (BVR) + Area Fraction + Cross-section
        part_volume = 0.0
        try:
            from OCC.Core.BRepGProp import brepgprop_VolumeProperties
            from OCC.Core.GProp import GProp_GProps
            _vprops = GProp_GProps()
            brepgprop_VolumeProperties(shape, _vprops)
            part_volume = _vprops.Mass()
        except Exception:
            pass

        bb_volume = (aabb_dx * aabb_dy * aabb_dz)
        if prefer_obb and obb_available and obb_dims:
            ob_v = obb_dims[0] * obb_dims[1] * obb_dims[2]
            if ob_v > 0: bb_volume = ob_v
        
        bvr = 1.0
        if bb_volume > 0 and part_volume > 0:
            bvr = part_volume / bb_volume

        area_frac = 0.0
        try:
            if total_surface_area and total_surface_area > 0:
                area_frac = cylinder_area / total_surface_area
        except Exception:
            pass

        perp_dims = None
        if prefer_obb and obb_available and obb_axes:
            dots = [
                abs(cylinder_axis_dir[0]*obb_axes[0][0] + cylinder_axis_dir[1]*obb_axes[0][1] + cylinder_axis_dir[2]*obb_axes[0][2]),
                abs(cylinder_axis_dir[0]*obb_axes[1][0] + cylinder_axis_dir[1]*obb_axes[1][1] + cylinder_axis_dir[2]*obb_axes[1][2]),
                abs(cylinder_axis_dir[0]*obb_axes[2][0] + cylinder_axis_dir[1]*obb_axes[2][1] + cylinder_axis_dir[2]*obb_axes[2][2]),
            ]
            axis_index = int(dots.index(max(dots)))
            perp_dims = [obb_dims[i] for i in range(3) if i != axis_index]
        else:
            ax = [abs(cylinder_axis_dir[0]), abs(cylinder_axis_dir[1]), abs(cylinder_axis_dir[2])]
            axis_index = int(ax.index(max(ax)))
            perp_dims = [[aabb_dx, aabb_dy, aabb_dz][i] for i in range(3) if i != axis_index]

        rel_tol = 0.10
        abs_tol = 2.0
        valid_perp = all(abs(p - diameter_mm) <= max(abs_tol, rel_tol * max(diameter_mm, 1e-9)) or (p >= diameter_mm and (p - diameter_mm) <= 6.0) for p in perp_dims)
        
        # --- Advanced Geometric Reasoning ---
        # 1. Bounding Volume Ratio (BVR) check to prevent Box with fillets being misclassified
        is_cylinder = False
        
        # Rule 1: Solid Cylinder (BVR ~ 0.785, area_frac > 0.25)
        if valid_perp and area_frac >= 0.25 and bvr <= 0.90:
            is_cylinder = True
            
        # Rule 2: Hollow Cylinder/Pipe (BVR is very low, e.g. < 0.6, area_frac > 0.15)
        elif valid_perp and bvr <= 0.60 and area_frac >= 0.15:
            is_cylinder = True
            
        # Rule 3: Very clear cylinder surface (> 40%) even if valid_perp fails slightly
        elif area_frac >= 0.40:
            is_cylinder = True
            
        # Rule 4: Standard fallback (Original logic)
        elif valid_perp and area_frac >= 0.30:
            is_cylinder = True

        if is_cylinder:
            # Snap diameter to common sizes if close
            try:
                common_diams = [10,12,15,16,18,20,22,25,28,30,32,35,40,45,50]
                closest_d = min(common_diams, key=lambda g: abs(g - diameter_mm))
                d_tol_abs = 1.5
                d_tol_rel = 0.04 * max(closest_d, 1.0)
                if abs(closest_d - diameter_mm) <= max(d_tol_abs, d_tol_rel):
                    diameter_mm = float(closest_d)
            except Exception:
                pass
            # Use selected diameter for stock volume instead of base radius
            volume_mm3 = math.pi * (0.25 * diameter_mm * diameter_mm) * length_mm
            dbg = {}
            try:
                dbg['axis_source'] = 'cylinder_faces'
                dbg['bvr_ratio'] = round(bvr, 3)
                dbg['cylinder_area_frac'] = round(area_frac, 3)
                if profile_bins_debug is not None:
                    dbg['radial_profile_mm'] = profile_bins_debug
                if profile_meta is not None:
                    dbg['profile_meta'] = profile_meta
                dbg['circle_edge_max_r_mm'] = max_circle_r
                dbg['mesh_max_r_mm'] = mesh_max_r
            except Exception:
                pass
            result.update({
                'type': 'cylinder',
                'stock': {
                    'diameter_mm': _r2(diameter_mm),
                    'length_mm': _r2(length_mm),
                },
                'volume_mm3': volume_mm3,
                'debug': dbg,
            })
        else:
            # Treat as box if cylinder dims don't match bounding dims (e.g., holes in a block)
            if prefer_obb and obb_available:
                w, d, h = obb_dims
            else:
                w, d, h = (aabb_dx, aabb_dy, aabb_dz)
            # Prefer refined/measured thickness over extents when available
            try:
                if refined_thickness is not None and refined_thickness > 0:
                    h = refined_thickness
                # If histogram-based thickness is available, use it (more robust to small features)
                if 'hist_thickness' in locals() and hist_thickness is not None and hist_thickness > 0:
                    h = hist_thickness
                # Snap to common plate gauges if close; more permissive for plate-like parts, prefer snapping DOWN
                common_gauges = [5,6,8,10,12,15,18,20,22,25,28,30,32,35,40,45,50]
                closest = min(common_gauges, key=lambda g: abs(g - h))
                plate_like_pre = (h <= min(w, d) * 0.25) and (h <= 60.0)
                tol_abs = 2.0 if plate_like_pre else 0.8  # mm
                tol_rel = (0.05 if plate_like_pre else 0.03) * max(closest, 1.0)
                if plate_like_pre:
                    lower_pref_tol_abs = 2.6  # mm
                    g_lower_candidates = [g for g in common_gauges if g <= h]
                    if g_lower_candidates:
                        g_low = max(g_lower_candidates)
                        if (h - g_low) <= max(lower_pref_tol_abs, tol_rel):
                            h = float(g_low)
                        elif abs(closest - h) <= max(tol_abs, tol_rel):
                            h = float(closest)
                    else:
                        if abs(closest - h) <= max(tol_abs, tol_rel):
                            h = float(closest)
                else:
                    if abs(closest - h) <= max(tol_abs, tol_rel):
                        h = float(closest)
            except Exception:
                pass
            # Secondary fallback: infer cylinder from OBB/AABB if two dims are nearly equal
            try:
                dims = (w, d, h)
                # Identify potential cylinder: two smallest dims nearly equal; third is length
                srt = sorted(dims)
                dia_guess = (srt[0] + srt[1]) * 0.5
                len_guess = srt[2]
                
                # Check if two dimensions are perfectly or almost equal (within 0.5 mm or 5%)
                print('CHECKING DIFF')
                diff = abs(srt[1] - srt[0])
                if diff <= 0.5 or (dia_guess > 0 and diff / dia_guess <= 0.05):
                    # Reclassify as cylinder using inferred diameter/length
                    result.update({
                        'type': 'cylinder',
                        'stock': {
                            'diameter_mm': _r2(dia_guess),
                            'length_mm': _r2(len_guess),
                        },
                        'volume_mm3': math.pi * (0.25 * dia_guess * dia_guess) * len_guess,
                    })
                    # Skip box path by returning early
                    return result
            except Exception:
                pass
            # Normalize ordering so the smallest dimension is height/thickness
            dims_sorted = sorted([w, d, h])
            w, d, h = dims_sorted[1], dims_sorted[2], dims_sorted[0]
            # For plate-like parts, round width/depth to nearest mm for cleaner stock
            try:
                plate_like_post = (h <= min(w, d) * 0.25) and (h <= 60.0)
                if plate_like_post:
                    w = float(round(w))
                    d = float(round(d))
            except Exception:
                pass
            volume_mm3 = w * d * h
            result.update({
                'type': 'box',
                'stock': {
                    'width_mm': _r2(w),
                    'depth_mm': _r2(d),
                    'height_mm': _r2(h),
                },
                'volume_mm3': volume_mm3,
            })
    else:
        # Default to box using OBB when available, else AABB
        # Prefer face-aligned OBB extents (from planar axes), then OCCT OBB, then principal, else AABB
        if face_extents is not None:
            w, d, h = face_extents
            if face_dominant_thickness is not None:
                h = face_dominant_thickness
        elif prefer_obb and obb_available:
            w, d, h = obb_dims
        elif principal_extents is not None:
            w, d, h = principal_extents
        else:
            w, d, h = (aabb_dx, aabb_dy, aabb_dz)
        # Prefer refined/measured thickness over extents when available
        if refined_thickness is not None and refined_thickness > 0:
            h = refined_thickness
        # If histogram-based thickness is available, use it (more robust to small features)
        if 'hist_thickness' in locals() and hist_thickness is not None and hist_thickness > 0:
            h = hist_thickness
        # Snap to common plate gauges if close; more permissive for plate-like parts
        try:
            common_gauges = [5,6,8,10,12,15,18,20,22,25,28,30,32,35,40,45,50]
            closest = min(common_gauges, key=lambda g: abs(g - h))
            # Detect plate-like before sorting: thickness much smaller than other dims
            plate_like_pre = (h <= min(w, d) * 0.25) and (h <= 60.0)
            tol_abs = 2.0 if plate_like_pre else 0.8  # mm
            tol_rel = (0.05 if plate_like_pre else 0.03) * max(closest, 1.0)
            # Prefer snapping DOWN to the nearest lower gauge for plate-like parts
            if plate_like_pre:
                lower_pref_tol_abs = 2.6  # mm, more permissive downward preference
                g_lower_candidates = [g for g in common_gauges if g <= h]
                if g_lower_candidates:
                    g_low = max(g_lower_candidates)
                    if (h - g_low) <= max(lower_pref_tol_abs, tol_rel):
                        h = float(g_low)
                    elif abs(closest - h) <= max(tol_abs, tol_rel):
                        h = float(closest)
                else:
                    if abs(closest - h) <= max(tol_abs, tol_rel):
                        h = float(closest)
            else:
                if abs(closest - h) <= max(tol_abs, tol_rel):
                    h = float(closest)
        except Exception:
            pass
        # Normalize ordering so the smallest dimension is height/thickness
        dims_sorted = sorted([w, d, h])
        w, d, h = dims_sorted[1], dims_sorted[2], dims_sorted[0]
        # For plate-like parts, round width/depth to nearest mm for cleaner stock
        try:
            plate_like_post = (h <= min(w, d) * 0.25) and (h <= 60.0)
            if plate_like_post:
                w = float(round(w))
                d = float(round(d))
        except Exception:
            pass
        volume_mm3 = w * d * h
        result.update({
            'type': 'box',
            'stock': {
                'width_mm': _r2(w),
                'depth_mm': _r2(d),
                'height_mm': _r2(h),
            },
            'volume_mm3': volume_mm3,
        })

    # Global Override: If 2 dimensions are nearly equal, FORCE cylinder
    if result.get('type') == 'box':
        w_ = result['stock']['width_mm']
        d_ = result['stock']['depth_mm']
        h_ = result['stock']['height_mm']
        srt = sorted([w_, d_, h_])
        dia_guess = (srt[0] + srt[1]) * 0.5
        len_guess = srt[2]
        diff = abs(srt[1] - srt[0])
        if diff <= 0.5 or (dia_guess > 0 and diff / dia_guess <= 0.05):
            import math
            result.update({
                'type': 'cylinder',
                'stock': {
                    'diameter_mm': _r2(dia_guess),
                    'length_mm': _r2(len_guess),
                },
                'volume_mm3': math.pi * (0.25 * dia_guess * dia_guess) * len_guess,
            })

    return result


class StepGeometryError(ValueError):
    """Expected STEP validation failure with a stable API error code."""

    def __init__(self, code, message, *, solid_count=None, status_code=422):
        super().__init__(message)
        self.code = code
        self.solid_count = solid_count
        self.status_code = status_code

    def as_dict(self):
        payload = {'error': str(self), 'code': self.code}
        if self.solid_count is not None:
            payload['solid_count'] = int(self.solid_count)
        return payload


def _step_solids(shape):
    solids = []
    explorer = TopExp_Explorer(shape, TopAbs_SOLID)
    while explorer.More():
        solids.append(explorer.Current())
        explorer.Next()
    return solids


def _xcaf_measurable_product_count(filepath):
    """Count measurable XCAF leaf product occurrences, ignoring empty labels."""
    from OCC.Core.TDocStd import TDocStd_Document
    from OCC.Core.STEPCAFControl import STEPCAFControl_Reader
    from OCC.Core.XCAFDoc import XCAFDoc_DocumentTool
    from OCC.Core.TDF import TDF_Label, TDF_LabelSequence

    doc = TDocStd_Document('cnc-costify-structure-check')
    reader = STEPCAFControl_Reader()
    reader.SetNameMode(True)
    if reader.ReadFile(filepath) != IFSelect_RetDone or not reader.Transfer(doc):
        return None
    shape_tool = XCAFDoc_DocumentTool.ShapeTool(doc.Main())
    free_shapes = TDF_LabelSequence()
    shape_tool.GetFreeShapes(free_shapes)
    measurable_occurrences = 0

    def walk(label, depth=0):
        nonlocal measurable_occurrences
        if depth > 100:
            raise StepGeometryError('ASSEMBLY_TOO_DEEP', 'โครงสร้าง Assembly ซ้อนเกิน 100 ระดับ')
        target = label
        if shape_tool.IsReference(label):
            referred = TDF_Label()
            if not shape_tool.GetReferredShape(label, referred):
                return
            target = referred
        if shape_tool.IsAssembly(target):
            components = TDF_LabelSequence()
            shape_tool.GetComponents(target, components)
            for index in range(1, components.Length() + 1):
                walk(components.Value(index), depth + 1)
            return
        try:
            product_shape = shape_tool.GetShape(target)
            if not product_shape.IsNull() and _step_solids(product_shape):
                measurable_occurrences += 1
        except Exception:
            pass

    for index in range(1, free_shapes.Length() + 1):
        walk(free_shapes.Value(index))
    return measurable_occurrences


def _select_dominant_single_product_solid(solids, include_metadata=False):
    """Select the CAD primary body from one XCAF product.

    Some STEP exporters flatten auxiliary/tool bodies into the same product as
    the finished part. Only auto-select when one solid is at least twice the
    combined volume of every remaining solid; otherwise the file is genuinely
    ambiguous for the single-part workflow and must be rejected.
    """
    import math

    if len(solids) == 1:
        metadata = {
            'policy': 'single_solid',
            'source_solid_count': 1,
            'selected_solid_number': 1,
            'selected_volume_mm3': None,
            'ignored_solid_count': 0,
            'ignored_volume_mm3': 0.0,
        }
        return (solids[0], metadata) if include_metadata else solids[0]

    measured = []
    for index, item in enumerate(solids):
        props = GProp_GProps()
        brepgprop_VolumeProperties(item, props)
        volume = abs(float(props.Mass()))
        if not math.isfinite(volume) or volume <= 0:
            raise StepGeometryError(
                'INVALID_VOLUME',
                f'พบ Solid ที่มีปริมาตรไม่ถูกต้องในไฟล์ Multi-body ({len(solids)} Solid)',
                solid_count=len(solids),
            )
        measured.append((volume, index, item))
    measured.sort(key=lambda entry: entry[0], reverse=True)

    dominant_volume, dominant_index, dominant_solid = measured[0]
    remaining_volume = sum(entry[0] for entry in measured[1:])
    comparison_tolerance = max(1e-6, (dominant_volume + remaining_volume) * 1e-12)
    if dominant_volume + comparison_tolerance < (remaining_volume * 2.0):
        raise StepGeometryError(
            'ASSEMBLY_NOT_SUPPORTED',
            f'พบ Multi-body ที่ไม่มี Solid หลักชัดเจน ({len(solids)} Solid) — กรุณาใช้แท็บ Multi-Assembly',
            solid_count=len(solids),
        )

    metadata = {
        'policy': 'dominant_single_product_solid',
        'source_solid_count': len(solids),
        'selected_solid_number': dominant_index + 1,
        'selected_volume_mm3': dominant_volume,
        'ignored_solid_count': len(solids) - 1,
        'ignored_volume_mm3': remaining_volume,
    }
    logging.warning(
        'STEP primary-body selection: solid %d of %d | dominant=%.6f mm3 | remaining=%.6f mm3',
        dominant_index + 1,
        len(solids),
        dominant_volume,
        remaining_volume,
    )
    return (dominant_solid, metadata) if include_metadata else dominant_solid


def _validated_single_product_from_step(filepath, include_metadata=False):
    """Return one XCAF product shape and reject true multi-product assemblies."""
    shape = _load_and_clean_step_shape(filepath)
    solids = _step_solids(shape)
    solid_count = len(solids)
    product_count = _xcaf_measurable_product_count(filepath)
    if product_count is not None and product_count > 1:
        raise StepGeometryError(
            'ASSEMBLY_NOT_SUPPORTED',
            f'พบ Assembly ({product_count} Product / {solid_count} Solid) — กรุณาใช้แท็บ Multi-Assembly',
            solid_count=solid_count,
        )
    if solid_count > 1 and product_count != 1:
        raise StepGeometryError(
            'ASSEMBLY_NOT_SUPPORTED',
            f'ไม่สามารถยืนยันว่าเป็น Single Product และพบ {solid_count} Solid — กรุณาใช้แท็บ Multi-Assembly',
            solid_count=solid_count,
        )
    if solid_count == 0:
        raise StepGeometryError(
            'NO_CLOSED_SOLID',
            'ไม่พบ Closed Solid ที่ใช้คำนวณปริมาตรได้ในไฟล์ STEP',
            solid_count=0,
        )

    solid, selection_metadata = _select_dominant_single_product_solid(
        solids,
        include_metadata=True,
    )
    try:
        from OCC.Core.BRepCheck import BRepCheck_Analyzer
        if not BRepCheck_Analyzer(solid).IsValid():
            from OCC.Core.ShapeFix import ShapeFix_Shape
            fixer = ShapeFix_Shape(solid)
            fixer.Perform()
            healed = fixer.Shape()
            healed_solids = _step_solids(healed)
            if len(healed_solids) == 1 and BRepCheck_Analyzer(healed_solids[0]).IsValid():
                solid = healed_solids[0]
            else:
                raise StepGeometryError(
                    'INVALID_SOLID',
                    'Solid ในไฟล์ STEP ไม่สมบูรณ์และซ่อม Geometry อัตโนมัติไม่สำเร็จ',
                    solid_count=1,
                )
    except StepGeometryError:
        raise
    except Exception as exc:
        logging.warning('STEP validity check unavailable: %s', exc)
    return (solid, selection_metadata) if include_metadata else solid


def _ceil_mm(value, decimals=2):
    import math
    scale = 10 ** int(decimals)
    # OCCT bounding boxes commonly include sub-micron numerical noise.
    return math.ceil((float(value) - 1e-6) * scale) / scale


def _mesh_shape_points(shape, deflection=0.08):
    """Return transformed triangulation nodes for conservative containment checks."""
    from OCC.Core.BRepMesh import BRepMesh_IncrementalMesh
    from OCC.Core.BRep import BRep_Tool
    from OCC.Core.TopAbs import TopAbs_FACE
    from OCC.Core.TopExp import TopExp_Explorer
    from OCC.Core.TopLoc import TopLoc_Location
    from OCC.Core.gp import gp_Pnt

    mesher = BRepMesh_IncrementalMesh(shape, float(deflection), True, 0.35, True)
    try:
        mesher.Perform()
    except Exception:
        pass

    points = []
    faces = TopExp_Explorer(shape, TopAbs_FACE)
    while faces.More():
        face = faces.Current()
        location = TopLoc_Location()
        tri = BRep_Tool.Triangulation(face, location)
        if tri:
            transform = location.Transformation()
            try:
                nodes = tri.Nodes()
                count = int(nodes.Length())
                get_node = lambda index: nodes.Value(index)
            except Exception:
                count = int(tri.NbNodes())
                get_node = lambda index: tri.Node(index)
            for index in range(1, count + 1):
                node = get_node(index)
                point = gp_Pnt(float(node.X()), float(node.Y()), float(node.Z()))
                try:
                    point.Transform(transform)
                except Exception:
                    pass
                points.append((float(point.X()), float(point.Y()), float(point.Z())))
        faces.Next()
    if not points:
        raise StepGeometryError('NO_MESH_POINTS', 'ไม่สามารถสร้างจุดตรวจสอบ Geometry จาก STEP ได้')
    return points


def _verified_cylinder_stock(shape, axis, origin, sampled_diameter):
    """Prove a cylinder contains the B-Rep, not merely its sampled mesh nodes.

    Analytic bounds determine the axial interval. A Boolean difference detects
    curved extrema missed by triangulation; only those candidates need a
    bounded search on the existing 0.01 mm stock grid. Failure falls back to
    the already conservative box instead of asserting unproven containment.
    """
    import math
    from OCC.Core.Bnd import Bnd_Box
    from OCC.Core.BRepBndLib import brepbndlib_AddOptimal
    from OCC.Core.BRepBuilderAPI import BRepBuilderAPI_Transform
    from OCC.Core.BRepPrimAPI import BRepPrimAPI_MakeCylinder
    from OCC.Core.BRepAlgoAPI import BRepAlgoAPI_Cut
    from OCC.Core.gp import gp_Ax2, gp_Ax3, gp_Dir, gp_Pnt, gp_Trsf

    try:
        refinement_deadline = time.monotonic() + 2.0
        direction = gp_Dir(*axis)
        transform = gp_Trsf()
        transform.SetTransformation(gp_Ax3(gp_Pnt(*origin), direction))
        aligned = BRepBuilderAPI_Transform(shape, transform, False).Shape()
        bounds = Bnd_Box()
        bounds.SetGap(0.0)
        brepbndlib_AddOptimal(aligned, bounds, False, False)
        xmin, ymin, zmin, xmax, ymax, zmax = bounds.Get()
        exact_length = float(zmax - zmin)
        length = _ceil_mm(exact_length, 2)
        if not math.isfinite(length) or length <= 0:
            return None
        start = gp_Pnt(*(origin[index] + axis[index] * zmin for index in range(3)))
        cylinder_axis = gp_Ax2(start, direction)

        def contains(diameter_units):
            cylinder = BRepPrimAPI_MakeCylinder(
                cylinder_axis, diameter_units / 200.0, length,
            ).Shape()
            difference = BRepAlgoAPI_Cut(shape, cylinder)
            if not difference.IsDone():
                raise ValueError('Cylinder containment Boolean did not complete')
            outside = difference.Shape()
            # Do not approve a small-but-nonzero leftover volume. A sliver is
            # still material outside the proposed stock.
            return outside.IsNull() or not _step_solids(outside)

        low = max(1, int(round(_ceil_mm(sampled_diameter, 2) * 100)))
        if contains(low):
            diameter_units = low
        else:
            # All geometry lies inside this analytic rectangle; its furthest
            # corner therefore bounds the required cylinder radius safely.
            radius_bound = math.hypot(max(abs(xmin), abs(xmax)), max(abs(ymin), abs(ymax)))
            high = max(low + 1, int(math.ceil(radius_bound * 200.0 + 1e-6)))
            if not contains(high):
                return None
            # Keep refinement bounded for complex parts. The current high
            # endpoint has already passed exact containment, so stopping here
            # only leaves a slightly more conservative stock diameter.
            attempts = 0
            while high - low > 1 and attempts < 16 and time.monotonic() < refinement_deadline:
                attempts += 1
                middle = (low + high) // 2
                if contains(middle):
                    high = middle
                else:
                    low = middle
            diameter_units = high
        diameter = diameter_units / 100.0
        return {
            'diameter': diameter,
            'length': length,
            'exact_length': exact_length,
            'volume': math.pi * (diameter * 0.5) ** 2 * length,
        }
    except Exception as exc:
        logging.info('Cylinder B-Rep containment unavailable; using safe box: %s', exc)
        return None


def _safe_stock_from_product_shape(shape):
    """Calculate the smallest safe box/cylinder stock and prove containment after rounding."""
    import math
    from OCC.Core.Bnd import Bnd_Box, Bnd_OBB
    from OCC.Core.BRepAdaptor import BRepAdaptor_Surface
    from OCC.Core.BRepGProp import brepgprop_SurfaceProperties
    from OCC.Core.GeomAbs import GeomAbs_Cylinder
    from OCC.Core.TopAbs import TopAbs_FACE
    from OCC.Core.TopExp import TopExp_Explorer

    props = GProp_GProps()
    brepgprop_VolumeProperties(shape, props)
    finished_volume = abs(float(props.Mass()))
    if finished_volume <= 0:
        raise StepGeometryError('INVALID_VOLUME', 'ปริมาตร Solid ต้องมากกว่า 0')

    area_props = GProp_GProps()
    brepgprop_SurfaceProperties(shape, area_props)
    finished_surface_area = abs(float(area_props.Mass()))
    if not math.isfinite(finished_surface_area) or finished_surface_area <= 0:
        raise StepGeometryError('INVALID_SURFACE_AREA', 'พื้นที่ผิว Solid ต้องมากกว่า 0')

    # AABB is always kept as a conservative fallback.
    aabb = Bnd_Box()
    try:
        aabb.SetGap(0.0)
    except Exception:
        pass
    try:
        from OCC.Core.BRepBndLib import brepbndlib_AddOptimal
        # Do not inflate exact extrema by per-edge modeling tolerances. Those
        # tolerances can turn a nominal 25.000 mm plate into 25.000004 mm and
        # then incorrectly round the purchased stock up to 25.01/26 mm.
        brepbndlib_AddOptimal(shape, aabb, False, False)
    except Exception:
        try:
            from OCC.Core.BRepBndLib import brepbndlib_Add
            brepbndlib_Add(shape, aabb)
        except Exception:
            from OCC.Core.BRepBndLib import BRepBndLib
            BRepBndLib.Add(shape, aabb)
    xmin, ymin, zmin, xmax, ymax, zmax = aabb.Get()
    aabb_dims = (float(xmax - xmin), float(ymax - ymin), float(zmax - zmin))
    candidates = [('aabb', aabb_dims)]

    obb_dims = None
    try:
        obb = Bnd_OBB()
        try:
            from OCC.Core.BRepBndLib import brepbndlib_AddOBB
            # Analytic geometry first: avoid forcing a full triangulation for
            # every box-shaped part. Cylinder candidates are meshed below only
            # after their envelope has passed the rotational pre-check.
            brepbndlib_AddOBB(shape, obb, False, True, True)
        except Exception:
            from OCC.Core.BRepBndLib import BRepBndLib
            BRepBndLib.AddOBB(shape, obb, True, True)
        obb_dims = (
            2.0 * float(obb.XHSize()),
            2.0 * float(obb.YHSize()),
            2.0 * float(obb.ZHSize()),
        )
        if all(value > 1e-7 for value in obb_dims):
            candidates.append(('obb', obb_dims))
    except Exception as exc:
        logging.info('Optimal OBB unavailable; using AABB: %s', exc)

    valid_boxes = [
        item for item in candidates
        if all(value > 0 for value in item[1])
        and math.prod(item[1]) + max(1e-6, finished_volume * 1e-10) >= finished_volume
    ]
    if not valid_boxes:
        raise StepGeometryError('INVALID_STOCK_ENVELOPE', 'ไม่สามารถสร้าง Stock envelope ที่ครอบชิ้นงานได้')
    box_source, exact_box_dims = min(valid_boxes, key=lambda item: math.prod(item[1]))
    box_sorted = sorted(float(value) for value in exact_box_dims)
    rounded_box = [_ceil_mm(value, 2) for value in box_sorted]
    # OCCT adds sub-micron bounding noise; treat <= 0.000001 mm as numerical tolerance.
    box_contained = all(rounded_box[i] + 1e-6 >= box_sorted[i] for i in range(3))
    if not box_contained:
        raise StepGeometryError('STOCK_CONTAINMENT_FAILED', 'Stock ทรงสี่เหลี่ยมเล็กกว่า Geometry หลังปัดขนาด')

    def normalize(vector):
        length = math.sqrt(sum(value * value for value in vector)) or 1.0
        return tuple(value / length for value in vector)

    def dot(a, b):
        return sum(a[index] * b[index] for index in range(3))

    def line_distance(point_a, point_b, axis):
        delta = tuple(point_b[index] - point_a[index] for index in range(3))
        projection = dot(delta, axis)
        radial = tuple(delta[index] - projection * axis[index] for index in range(3))
        return math.sqrt(dot(radial, radial))

    rotational_envelope = False
    cross_section_diameters = []
    if obb_dims is not None:
        sorted_obb = sorted(float(value) for value in obb_dims)
        # A shaft has two small equal dimensions; a disk/flange has two large
        # equal dimensions. Either pair may be the circular cross section.
        cross_section_diameters = [
            sorted_obb[index + 1] for index in (0, 1)
            if sorted_obb[index] > 1e-7
            and sorted_obb[index + 1] / sorted_obb[index] <= 1.05
        ]
        rotational_envelope = bool(cross_section_diameters)

    cylinder_groups = []
    faces = TopExp_Explorer(shape, TopAbs_FACE) if rotational_envelope else None
    while faces is not None and faces.More():
        face = faces.Current()
        try:
            surface = BRepAdaptor_Surface(face)
            if surface.GetType() == GeomAbs_Cylinder:
                cylinder = surface.Cylinder()
                direction = cylinder.Axis().Direction()
                axis = normalize((float(direction.X()), float(direction.Y()), float(direction.Z())))
                location = cylinder.Axis().Location()
                axis_point = (float(location.X()), float(location.Y()), float(location.Z()))
                radius = float(cylinder.Radius())
                # Skip small holes before dense meshing, especially in a
                # square plate which now also passes the disk envelope gate.
                if radius * 2.0 < min(cross_section_diameters) * 0.9:
                    faces.Next()
                    continue
                face_props = GProp_GProps()
                brepgprop_SurfaceProperties(face, face_props)
                face_area = abs(float(face_props.Mass()))
                matched = None
                for group in cylinder_groups:
                    if abs(dot(axis, group['axis'])) >= 0.999 and line_distance(axis_point, group['axis_point'], group['axis']) <= max(0.10, radius * 0.005):
                        matched = group
                        break
                if matched:
                    matched['area'] += face_area
                    matched['surface_radius'] = max(matched['surface_radius'], radius)
                else:
                    cylinder_groups.append({
                        'axis': axis,
                        'axis_point': axis_point,
                        'surface_radius': radius,
                        'area': face_area,
                    })
        except Exception:
            pass
        faces.Next()

    # A cylindrical stock must have two nearly equal cross-section dimensions.
    # This cheap analytic gate prevents large plates with cylindrical holes from
    # paying the cost of dense meshing and from being misclassified as round bar.
    points = []
    total_area = finished_surface_area
    if cylinder_groups and rotational_envelope:
        points = _mesh_shape_points(shape)

    cylinder_candidates = []
    for group in cylinder_groups if points else []:
        axis = group['axis']
        origin = group['axis_point']
        min_axial = float('inf')
        max_axial = float('-inf')
        max_radial = 0.0
        for point in points:
            delta = tuple(point[index] - origin[index] for index in range(3))
            axial = dot(delta, axis)
            radial_vector = tuple(delta[index] - axial * axis[index] for index in range(3))
            radial = math.sqrt(max(0.0, dot(radial_vector, radial_vector)))
            min_axial = min(min_axial, axial)
            max_axial = max(max_axial, axial)
            max_radial = max(max_radial, radial)
        length = max_axial - min_axial
        if length <= 0 or max_radial <= 0:
            continue
        outer_gap = max_radial - group['surface_radius']
        outer_surface_confirmed = outer_gap <= max(0.15, max_radial * 0.02)
        area_fraction = (group['area'] / total_area) if total_area > 0 else 0.0
        exact_diameter = 2.0 * max(max_radial, group['surface_radius'])
        exact_length = length
        candidate_volume = math.pi * (exact_diameter * 0.5) ** 2 * exact_length
        # A true rotational stock should be at least as efficient as its safe box envelope.
        efficient_envelope = candidate_volume <= math.prod(rounded_box) * 1.05
        if outer_surface_confirmed and area_fraction > 0 and efficient_envelope and candidate_volume + max(1e-6, finished_volume * 1e-10) >= finished_volume:
            verified = _verified_cylinder_stock(shape, axis, origin, exact_diameter)
            if verified and verified['volume'] <= math.prod(rounded_box) * 1.05:
                cylinder_candidates.append({
                    **verified,
                    # Keep the API field backward compatible, but never
                    # present the smaller mesh sample as an exact envelope.
                    'exact_diameter': verified['diameter'],
                    'area_fraction': area_fraction,
                    'surface_radius': group['surface_radius'],
                })

    result = {
        'bbox_mm': {
            'width_mm': aabb_dims[0],
            'depth_mm': aabb_dims[1],
            'height_mm': aabb_dims[2],
        },
        'finished_volume_mm3': finished_volume,
        'surface_area_mm2': finished_surface_area,
        'solid_count': len(_step_solids(shape)),
    }
    if obb_dims is not None:
        result['obb_mm'] = {
            'width_mm': obb_dims[0],
            'depth_mm': obb_dims[1],
            'height_mm': obb_dims[2],
        }

    if cylinder_candidates:
        selected = min(cylinder_candidates, key=lambda item: item['volume'])
        result.update({
            'type': 'cylinder',
            'stock': {
                'diameter_mm': selected['diameter'],
                'length_mm': selected['length'],
            },
            'volume_mm3': selected['volume'],
            'containment': {
                'checked': True,
                'ok': True,
                'method': 'outer_cylindrical_surface_and_brep_difference',
                'outer_cylindrical_surface_confirmed': True,
            },
            'exact_envelope_mm': {
                'diameter_mm': selected['exact_diameter'],
                'length_mm': selected['exact_length'],
            },
        })
    else:
        height, width, depth = rounded_box
        result.update({
            'type': 'box',
            'stock': {
                'width_mm': width,
                'depth_mm': depth,
                'height_mm': height,
            },
            'volume_mm3': width * depth * height,
            'containment': {
                'checked': True,
                'ok': True,
                'method': f'{box_source}_exact_extents_then_round_up',
                'outer_cylindrical_surface_confirmed': False,
            },
            'exact_envelope_mm': {
                'width_mm': box_sorted[1],
                'depth_mm': box_sorted[2],
                'height_mm': box_sorted[0],
            },
        })

    if result['volume_mm3'] + max(1e-6, finished_volume * 1e-10) < finished_volume:
        raise StepGeometryError('STOCK_CONTAINMENT_FAILED', 'Stock volume เล็กกว่า Finished Volume')
    return result


def analyze_single_step_file(filepath):
    product_shape, selection_metadata = _validated_single_product_from_step(
        filepath,
        include_metadata=True,
    )
    result = _safe_stock_from_product_shape(product_shape)
    result['geometry_selection'] = selection_metadata
    return result


def build_single_step_preview(filepath):
    """Create a display-only STL mesh from the validated single STEP product.

    Exact volume/stock calculations continue to come from the B-Rep analysis.
    This triangulation is intentionally isolated as a viewer payload and must
    never become a pricing input.
    """
    from OCC.Core.BRepMesh import BRepMesh_IncrementalMesh
    from OCC.Core.StlAPI import StlAPI_Writer

    product_shape = _validated_single_product_from_step(filepath)
    mesher = BRepMesh_IncrementalMesh(product_shape, 0.12, True, 0.35, True)
    mesher.Perform()
    if hasattr(mesher, 'IsDone') and not mesher.IsDone():
        raise StepGeometryError('PREVIEW_MESH_FAILED', 'ไม่สามารถสร้าง 3D Preview จาก STEP ได้')

    preview_path = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix='.stl') as preview_file:
            preview_path = preview_file.name
        writer = StlAPI_Writer()
        result = writer.Write(product_shape, preview_path)
        if result is False or not os.path.exists(preview_path) or os.path.getsize(preview_path) <= 84:
            raise StepGeometryError('PREVIEW_EXPORT_FAILED', 'ไม่สามารถส่งออก 3D Preview จาก STEP ได้')
        with open(preview_path, 'rb') as preview_file:
            return preview_file.read()
    finally:
        if preview_path and os.path.exists(preview_path):
            try:
                os.unlink(preview_path)
            except Exception:
                pass


def _assembly_shape_geometry_legacy(shape):
    """Legacy XCAF stock estimator retained only for compatibility/reference."""
    import math
    from OCC.Core.BRepMesh import BRepMesh_IncrementalMesh
    from OCC.Core.Bnd import Bnd_Box, Bnd_OBB
    from OCC.Core.BRepBndLib import brepbndlib_Add, brepbndlib_AddOBB
    from OCC.Core.TopAbs import TopAbs_FACE, TopAbs_SOLID
    from OCC.Core.TopExp import TopExp_Explorer
    from OCC.Core.BRepAdaptor import BRepAdaptor_Surface
    from OCC.Core.GeomAbs import GeomAbs_Cylinder

    if shape.IsNull():
        raise ValueError('XCAF part has no shape')

    finished_props = GProp_GProps()
    brepgprop_VolumeProperties(shape, finished_props)
    finished_volume = abs(float(finished_props.Mass()))

    solid_count = 0
    solids = TopExp_Explorer(shape, TopAbs_SOLID)
    while solids.More():
        solid_count += 1
        solids.Next()
    if solid_count == 0 or finished_volume <= 0:
        raise ValueError('XCAF part has no measurable solid volume')

    try:
        mesh = BRepMesh_IncrementalMesh(shape, 0.5, True, 0.5, True)
        mesh.Perform()
    except Exception:
        pass

    obb = Bnd_OBB()
    try:
        brepbndlib_AddOBB(shape, obb, True, True, True)
        dims = [2.0 * float(obb.XHSize()), 2.0 * float(obb.YHSize()), 2.0 * float(obb.ZHSize())]
        dirs = [obb.XDirection(), obb.YDirection(), obb.ZDirection()]
        axes = [(float(d.X()), float(d.Y()), float(d.Z())) for d in dirs]
        if any(d <= 1e-6 for d in dims):
            raise ValueError('invalid OBB')
    except Exception:
        box = Bnd_Box()
        brepbndlib_Add(shape, box)
        xmin, ymin, zmin, xmax, ymax, zmax = box.Get()
        dims = [float(xmax - xmin), float(ymax - ymin), float(zmax - zmin)]
        axes = [(1.0, 0.0, 0.0), (0.0, 1.0, 0.0), (0.0, 0.0, 1.0)]

    # Apply the same core rule as the single-STEP screen: a cylindrical stock is
    # selected only when real cylindrical faces support that classification.
    total_area = 0.0
    try:
        area_props = GProp_GProps()
        brepgprop_SurfaceProperties(shape, area_props)
        total_area = float(area_props.Mass())
    except Exception:
        pass

    cylinder_groups = []
    faces = TopExp_Explorer(shape, TopAbs_FACE)
    while faces.More():
        face = faces.Current()
        try:
            surface = BRepAdaptor_Surface(face)
            if surface.GetType() == GeomAbs_Cylinder:
                cylinder = surface.Cylinder()
                direction = cylinder.Axis().Direction()
                axis = (float(direction.X()), float(direction.Y()), float(direction.Z()))
                face_props = GProp_GProps()
                brepgprop_SurfaceProperties(face, face_props)
                area = float(face_props.Mass())
                radius = float(cylinder.Radius())
                match = next((g for g in cylinder_groups if abs(sum(axis[i] * g['axis'][i] for i in range(3))) >= 0.98), None)
                if match:
                    match['area'] += area
                    match['radius'] = max(match['radius'], radius)
                else:
                    cylinder_groups.append({'axis': axis, 'area': area, 'radius': radius})
        except Exception:
            pass
        faces.Next()

    stock_type = 'box'
    stock = {}
    stock_volume = 0.0
    if cylinder_groups:
        group = max(cylinder_groups, key=lambda g: (g['radius'], g['area']))
        axis_index = max(range(3), key=lambda i: abs(sum(group['axis'][j] * axes[i][j] for j in range(3))))
        radial_dims = [dims[i] for i in range(3) if i != axis_index]
        length = dims[axis_index]
        diameter = max(radial_dims)
        radial_match = min(radial_dims) > 0 and abs(radial_dims[0] - radial_dims[1]) / max(radial_dims) <= 0.12
        area_fraction = (group['area'] / total_area) if total_area > 0 else 0.0
        candidate_volume = math.pi * (diameter / 2.0) ** 2 * length
        if radial_match and area_fraction >= 0.15 and candidate_volume + 1e-6 >= finished_volume:
            common_diameters = [10, 12, 15, 16, 18, 20, 22, 25, 28, 30, 32, 35, 40, 45, 50]
            closest = min(common_diameters, key=lambda value: abs(value - diameter))
            snapped_volume = math.pi * (closest / 2.0) ** 2 * length
            if abs(closest - diameter) <= max(1.5, 0.04 * closest) and snapped_volume + 1e-6 >= finished_volume:
                diameter = float(closest)
                candidate_volume = snapped_volume
            stock_type = 'cylinder'
            stock = {'diameter_mm': round(diameter, 2), 'length_mm': round(length, 2)}
            stock_volume = candidate_volume

    if stock_type == 'box':
        ordered = sorted(dims)
        height, width, depth = ordered[0], ordered[1], ordered[2]
        plate_like = height <= min(width, depth) * 0.25 and height <= 60.0
        common_gauges = [5, 6, 8, 10, 12, 15, 18, 20, 22, 25, 28, 30, 32, 35, 40, 45, 50]
        if plate_like:
            lower = [value for value in common_gauges if value <= height]
            candidates = []
            if lower and height - max(lower) <= max(2.6, 0.05 * max(lower)):
                candidates.append(float(max(lower)))
            closest = min(common_gauges, key=lambda value: abs(value - height))
            if abs(closest - height) <= max(2.0, 0.05 * closest):
                candidates.append(float(closest))
            for candidate in candidates:
                if width * depth * candidate + 1e-6 >= finished_volume:
                    height = candidate
                    break
            rounded_width, rounded_depth = float(round(width)), float(round(depth))
            if rounded_width * rounded_depth * height + 1e-6 >= finished_volume:
                width, depth = rounded_width, rounded_depth
        else:
            closest = min(common_gauges, key=lambda value: abs(value - height))
            if abs(closest - height) <= max(0.8, 0.03 * closest) and width * depth * closest + 1e-6 >= finished_volume:
                height = float(closest)
        stock = {
            'width_mm': round(width, 2),
            'depth_mm': round(depth, 2),
            'height_mm': round(height, 2),
        }
        stock_volume = width * depth * height

    if stock_volume <= 0 or stock_volume + 1e-6 < finished_volume:
        raise ValueError('invalid stock envelope volume')
    removal_percent = max(0.0, min(99.99, (stock_volume - finished_volume) / stock_volume * 100.0))
    return {
        'shape_type': stock_type,
        'stock': stock,
        'finished_volume_mm3': round(finished_volume, 3),
        'stock_volume_mm3': round(stock_volume, 3),
        'removal_percent': round(removal_percent, 2),
        'solid_count': solid_count,
    }


def _assembly_shape_geometry(shape):
    """Use the same containment-checked stock engine for each XCAF product part."""
    solids = _step_solids(shape)
    if not solids:
        raise StepGeometryError(
            'NO_CLOSED_SOLID',
            'XCAF product part ไม่มี Closed Solid',
            solid_count=0,
        )
    result = _safe_stock_from_product_shape(shape)
    stock_volume = float(result['volume_mm3'])
    finished_volume = float(result['finished_volume_mm3'])
    removal_percent = max(0.0, min(99.99, (stock_volume - finished_volume) / stock_volume * 100.0))
    return {
        'shape_type': result['type'],
        'stock': result['stock'],
        'finished_volume_mm3': round(finished_volume, 3),
        'surface_area_mm2': round(float(result['surface_area_mm2']), 3),
        'stock_volume_mm3': round(stock_volume, 3),
        'removal_percent': round(removal_percent, 2),
        'solid_count': len(solids),
        'containment': result['containment'],
        'exact_envelope_mm': result['exact_envelope_mm'],
    }


def _xcaf_label_entry(label):
    """Return the persistent TDF entry for an XCAF label.

    STEPCAF rebuilds the same label tree when the same source file is read, so
    the entry is a safer product identity than the display name.  Display names
    are not unique in many CAD exports (for example, every unnamed body may be
    called ``Part`` or ``1``).
    """
    try:
        from OCC.Core.TCollection import TCollection_AsciiString
        from OCC.Core.TDF import TDF_Tool

        entry = TCollection_AsciiString()
        TDF_Tool.Entry(label, entry)
        value = str(entry.ToCString() or '').strip()
        if value:
            return value
    except Exception:
        pass

    # Defensive fallback for pythonocc builds where TDF_Tool.Entry is not
    # wrapped.  A full tag path has the same semantics as the TDF entry.
    tags = []
    current = label
    for _ in range(256):
        if current is None or current.IsNull():
            break
        tags.append(str(current.Tag()))
        if current.Depth() <= 0:
            break
        current = current.Father()
    value = ':'.join(reversed(tags)).strip(':')
    if not value:
        raise ValueError('Unable to resolve XCAF label identity')
    return value


def _xcaf_source_fingerprint(filepath):
    """Fingerprint STEP bytes so label identities cannot collide across files."""
    digest = hashlib.sha256()
    with open(filepath, 'rb') as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b''):
            digest.update(chunk)
    return f'sha256:{digest.hexdigest()}'


def _xcaf_product_id(kind, label_entry, source_fingerprint):
    """Build a stable API identity while retaining the readable label entry."""
    normalized_kind = str(kind or 'part').strip().lower() or 'part'
    normalized_entry = str(label_entry or '').strip()
    normalized_source = str(source_fingerprint or '').strip().lower()
    if not normalized_entry:
        raise ValueError('XCAF label entry is required')
    if not normalized_source:
        raise ValueError('XCAF source fingerprint is required')
    digest = hashlib.sha256(
        f'cnc-costify-xcaf-v1\0{normalized_source}\0{normalized_kind}\0{normalized_entry}'.encode('utf-8')
    ).hexdigest()[:24]
    return f'xcaf-v1-{normalized_kind}-{digest}'


def _annotate_xcaf_name_collisions(items):
    """Mark display-name ambiguity without merging distinct XCAF products."""
    groups = {}
    for item in items:
        normalized_name = ' '.join(str(item.get('part_no') or '').split()).upper()
        item['name_ambiguous'] = False
        item['name_collision_count'] = 1
        if normalized_name:
            groups.setdefault(normalized_name, []).append(item)

    collisions = []
    for normalized_name, members in sorted(groups.items()):
        unique = {str(item.get('product_id') or '') for item in members}
        if len(unique) <= 1:
            continue
        products = [
            {
                'product_id': item.get('product_id'),
                'label_entry': item.get('label_entry'),
                'kind': item.get('kind', 'part'),
                'part_no': item.get('part_no'),
            }
            for item in members
        ]
        for item in members:
            item['name_ambiguous'] = True
            item['name_collision_count'] = len(unique)
        collisions.append({
            'part_no': members[0].get('part_no'),
            'normalized_name': normalized_name,
            'count': len(unique),
            'products': products,
        })
    return collisions


def _validate_xcaf_preview_selector(product_id, label_entry='', source_fingerprint=''):
    """Require a source-bound identity; a display name is never a selector."""
    product_id = str(product_id or '').strip()
    label_entry = str(label_entry or '').strip()
    source_fingerprint = str(source_fingerprint or '').strip().lower()
    if not re.fullmatch(r'xcaf-v1-(part|assembly)-[0-9a-f]{24}', product_id):
        raise StepGeometryError('PREVIEW_INVALID_SELECTION', 'กรุณาเลือก STEP Product ID ที่ถูกต้อง')
    if label_entry and (len(label_entry) > 256 or not re.fullmatch(r'\d+(?::\d+)*', label_entry)):
        raise StepGeometryError('PREVIEW_INVALID_SELECTION', 'STEP label identity ไม่ถูกต้อง')
    if source_fingerprint and not re.fullmatch(r'sha256:[0-9a-f]{64}', source_fingerprint):
        raise StepGeometryError('PREVIEW_INVALID_SELECTION', 'STEP source identity ไม่ถูกต้อง')
    return product_id, label_entry, source_fingerprint


def build_xcaf_part_preview(filepath, product_id, label_entry='', source_fingerprint=''):
    """Display-only binary STL for exactly one source-bound XCAF product.

    This deliberately does not call stock/volume estimators or count repeated
    occurrences. No missing ID, source or label can fall back to a whole file,
    another same-named part, or the first shape in the assembly.
    """
    from OCC.Core.TDocStd import TDocStd_Document
    from OCC.Core.STEPCAFControl import STEPCAFControl_Reader
    from OCC.Core.XCAFDoc import XCAFDoc_DocumentTool
    from OCC.Core.TDF import TDF_Label, TDF_LabelSequence
    from OCC.Core.BRepMesh import BRepMesh_IncrementalMesh
    from OCC.Core.StlAPI import StlAPI_Writer

    product_id, label_entry, expected_source = _validate_xcaf_preview_selector(
        product_id, label_entry, source_fingerprint,
    )
    actual_source = _xcaf_source_fingerprint(filepath)
    if expected_source and actual_source != expected_source:
        raise StepGeometryError('PREVIEW_SOURCE_MISMATCH', 'ไฟล์ STEP เปลี่ยนแล้ว กรุณาวิเคราะห์ไฟล์ใหม่')

    doc = TDocStd_Document('cnc-costify-xcaf-preview')
    reader = STEPCAFControl_Reader()
    reader.SetNameMode(True)
    if reader.ReadFile(filepath) != IFSelect_RetDone or not reader.Transfer(doc):
        raise StepGeometryError('PREVIEW_STEP_READ_FAILED', 'ไม่สามารถอ่าน STEP เพื่อแสดงรูปได้')
    shape_tool = XCAFDoc_DocumentTool.ShapeTool(doc.Main())
    free_shapes = TDF_LabelSequence()
    shape_tool.GetFreeShapes(free_shapes)
    visited = set()

    def selected_shape(label, depth=0):
        if depth > 100:
            raise StepGeometryError('PREVIEW_NESTING_LIMIT', 'Assembly มีลำดับชั้นลึกเกินไป')
        target = label
        if shape_tool.IsReference(label):
            referred = TDF_Label()
            if not shape_tool.GetReferredShape(label, referred):
                return None
            target = referred
        entry = _xcaf_label_entry(target)
        # Resolve the product once, not every occurrence of the same geometry.
        if entry in visited:
            return None
        visited.add(entry)
        kind = 'assembly' if shape_tool.IsAssembly(target) else 'part'
        candidate_id = _xcaf_product_id(kind, entry, actual_source)
        if candidate_id == product_id:
            if label_entry and entry != label_entry:
                raise StepGeometryError('PREVIEW_LABEL_MISMATCH', 'STEP Product ID และ label ไม่ตรงกัน')
            shape = shape_tool.GetShape(target)
            if shape.IsNull():
                raise StepGeometryError('PREVIEW_EMPTY_SHAPE', 'STEP Product ที่เลือกไม่มีรูปชิ้นงาน')
            return shape
        if kind == 'assembly':
            components = TDF_LabelSequence()
            shape_tool.GetComponents(target, components)
            for index in range(1, components.Length() + 1):
                found = selected_shape(components.Value(index), depth + 1)
                if found is not None:
                    return found
        return None

    product_shape = None
    for index in range(1, free_shapes.Length() + 1):
        product_shape = selected_shape(free_shapes.Value(index))
        if product_shape is not None:
            break
    if product_shape is None:
        raise StepGeometryError('PREVIEW_PRODUCT_NOT_FOUND', 'ไม่พบ STEP Product ที่เลือก กรุณาวิเคราะห์ไฟล์ใหม่')

    mesher = BRepMesh_IncrementalMesh(product_shape, 0.12, True, 0.35, True)
    mesher.Perform()
    if hasattr(mesher, 'IsDone') and not mesher.IsDone():
        raise StepGeometryError('PREVIEW_MESH_FAILED', 'ไม่สามารถสร้างรูปชิ้นงานจาก STEP ได้')
    preview_path = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix='.stl') as preview_file:
            preview_path = preview_file.name
        writer = StlAPI_Writer()
        writer.SetASCIIMode(False)
        result = writer.Write(product_shape, preview_path)
        if result is False or not os.path.exists(preview_path):
            raise StepGeometryError('PREVIEW_EXPORT_FAILED', 'ไม่สามารถสร้างรูปชิ้นงานจาก STEP ได้')
        size = os.path.getsize(preview_path)
        if size <= 84:
            raise StepGeometryError('PREVIEW_EMPTY_SHAPE', 'STEP Product ที่เลือกไม่มีรูปชิ้นงาน')
        if size > 8 * 1024 * 1024:
            raise StepGeometryError('PREVIEW_TOO_LARGE', 'รูป STEP มีรายละเอียดมากเกินขีดจำกัด Preview')
        with open(preview_path, 'rb') as preview_file:
            return preview_file.read()
    finally:
        if preview_path and os.path.exists(preview_path):
            try:
                os.unlink(preview_path)
            except OSError:
                pass


def extract_xcaf_assembly_geometry(filepath, requested_parts=None, requested_part_ids=None):
    """Traverse an XCAF assembly and calculate geometry once per product part."""
    from OCC.Core.TDocStd import TDocStd_Document
    from OCC.Core.STEPCAFControl import STEPCAFControl_Reader
    from OCC.Core.XCAFDoc import XCAFDoc_DocumentTool
    from OCC.Core.TDF import TDF_Label, TDF_LabelSequence

    wanted = {str(x).strip().upper() for x in (requested_parts or []) if str(x).strip()}
    wanted_ids = {str(x).strip() for x in (requested_part_ids or []) if str(x).strip()}
    source_fingerprint = _xcaf_source_fingerprint(filepath)
    doc = TDocStd_Document('cnc-costify-xcaf')
    reader = STEPCAFControl_Reader()
    reader.SetNameMode(True)
    if reader.ReadFile(filepath) != IFSelect_RetDone:
        raise ValueError('Unable to read STEP assembly with XCAF')
    if not reader.Transfer(doc):
        raise ValueError('Unable to transfer STEP assembly to XCAF document')

    shape_tool = XCAFDoc_DocumentTool.ShapeTool(doc.Main())
    free_shapes = TDF_LabelSequence()
    shape_tool.GetFreeShapes(free_shapes)
    occurrences = {}

    def walk(label, depth=0):
        if depth > 100:
            raise ValueError('Assembly nesting is too deep')
        target = label
        if shape_tool.IsReference(label):
            referred = TDF_Label()
            if not shape_tool.GetReferredShape(label, referred):
                return
            target = referred
        if shape_tool.IsAssembly(target):
            components = TDF_LabelSequence()
            shape_tool.GetComponents(target, components)
            for index in range(1, components.Length() + 1):
                walk(components.Value(index), depth + 1)
            return
        label_entry = _xcaf_label_entry(target)
        product_id = _xcaf_product_id('part', label_entry, source_fingerprint)
        name = str(target.GetLabelName() or label.GetLabelName() or '').strip()
        if not name:
            name = f'UNNAMED-{label_entry}'
        name_key = name.upper()
        if ((wanted or wanted_ids)
                and name_key not in wanted
                and product_id not in wanted_ids):
            return
        item = occurrences.get(product_id)
        if item:
            item['quantity'] += 1
        else:
            occurrences[product_id] = {
                'part_no': name,
                'product_id': product_id,
                'label_entry': label_entry,
                'source_fingerprint': source_fingerprint,
                'quantity': 1,
                'shape': shape_tool.GetShape(target),
            }

    for index in range(1, free_shapes.Length() + 1):
        walk(free_shapes.Value(index))

    parts = []
    errors = []
    occurrence_items = list(occurrences.values())
    name_collisions = _annotate_xcaf_name_collisions(occurrence_items)
    for product_id in sorted(occurrences):
        item = occurrences[product_id]
        try:
            geometry = _assembly_shape_geometry(item.pop('shape'))
            parts.append({**item, 'kind': 'part', **geometry, 'source': 'step_exact'})
        except Exception as exc:
            errors.append({
                'part_no': item['part_no'],
                'product_id': item['product_id'],
                'label_entry': item['label_entry'],
                'name_ambiguous': item.get('name_ambiguous', False),
                'error': str(exc),
            })
    return {
        'parts': parts,
        'errors': errors,
        'occurrence_count': sum(item['quantity'] for item in occurrences.values()),
        'unique_part_count': len(occurrences),
        'identity_version': 'xcaf-label-v1',
        'source_fingerprint': source_fingerprint,
        'name_collisions': name_collisions,
        'has_name_collisions': bool(name_collisions),
    }


def extract_xcaf_assembly_inventory(filepath):
    """Return hierarchy-aware XCAF names without calculating every shape.

    Assembly matching needs both subassembly labels and leaf product labels.
    Geometry is intentionally deferred until the PDF/BOM matcher has selected
    manufacture rows, which keeps large assemblies with hundreds of electronic
    occurrences responsive.
    """
    from OCC.Core.TDocStd import TDocStd_Document
    from OCC.Core.STEPCAFControl import STEPCAFControl_Reader
    from OCC.Core.XCAFDoc import XCAFDoc_DocumentTool
    from OCC.Core.TDF import TDF_Label, TDF_LabelSequence

    doc = TDocStd_Document('cnc-costify-xcaf-inventory')
    source_fingerprint = _xcaf_source_fingerprint(filepath)
    reader = STEPCAFControl_Reader()
    reader.SetNameMode(True)
    if reader.ReadFile(filepath) != IFSelect_RetDone:
        raise ValueError('Unable to read STEP assembly inventory with XCAF')
    if not reader.Transfer(doc):
        raise ValueError('Unable to transfer STEP assembly inventory to XCAF document')

    shape_tool = XCAFDoc_DocumentTool.ShapeTool(doc.Main())
    free_shapes = TDF_LabelSequence()
    shape_tool.GetFreeShapes(free_shapes)
    inventory = {}
    stats = {'label_count': 0, 'assembly_occurrences': 0, 'part_occurrences': 0, 'max_depth': 0}

    def record(label, name, kind, depth, path, child_count=0, is_root=False):
        clean_name = str(name or '').strip()
        label_entry = _xcaf_label_entry(label)
        if not clean_name:
            clean_name = f'UNNAMED-{label_entry}'
        product_id = _xcaf_product_id(kind, label_entry, source_fingerprint)
        key = product_id
        item = inventory.get(key)
        if item is None:
            item = {
                'part_no': clean_name,
                'product_id': product_id,
                'label_entry': label_entry,
                'source_fingerprint': source_fingerprint,
                'kind': kind,
                'quantity': 0,
                'depth': depth,
                'child_count': child_count,
                'is_root': bool(is_root),
                'paths': [],
            }
            inventory[key] = item
        item['quantity'] += 1
        item['depth'] = min(item['depth'], depth)
        item['child_count'] = max(item['child_count'], child_count)
        item['is_root'] = item['is_root'] or bool(is_root)
        readable_path = ' > '.join(path)
        if readable_path and readable_path not in item['paths'] and len(item['paths']) < 6:
            item['paths'].append(readable_path)

    def walk(label, path=None, depth=0, is_root=False):
        if depth > 100:
            raise ValueError('Assembly nesting is too deep')
        path = list(path or [])
        stats['label_count'] += 1
        stats['max_depth'] = max(stats['max_depth'], depth)
        target = label
        if shape_tool.IsReference(label):
            referred = TDF_Label()
            if not shape_tool.GetReferredShape(label, referred):
                return
            target = referred
        name = str(target.GetLabelName() or label.GetLabelName() or '').strip()
        next_path = path + ([name] if name else [])
        if shape_tool.IsAssembly(target):
            components = TDF_LabelSequence()
            shape_tool.GetComponents(target, components)
            stats['assembly_occurrences'] += 1
            record(target, name, 'assembly', depth, next_path, components.Length(), is_root)
            for index in range(1, components.Length() + 1):
                walk(components.Value(index), next_path, depth + 1, False)
            return
        stats['part_occurrences'] += 1
        record(target, name, 'part', depth, next_path)

    for index in range(1, free_shapes.Length() + 1):
        walk(free_shapes.Value(index), [], 0, True)

    items = sorted(
        inventory.values(),
        key=lambda item: (
            item['kind'] != 'assembly',
            item['depth'],
            item['part_no'].upper(),
            item['product_id'],
        ),
    )
    name_collisions = _annotate_xcaf_name_collisions(items)
    return {
        'items': items,
        'unique_item_count': len(items),
        'unique_part_count': sum(1 for item in items if item['kind'] == 'part'),
        'unique_assembly_count': sum(1 for item in items if item['kind'] == 'assembly'),
        'identity_version': 'xcaf-label-v1',
        'source_fingerprint': source_fingerprint,
        'name_collisions': name_collisions,
        'has_name_collisions': bool(name_collisions),
        **stats,
    }


def compute_step_mass_properties(filepath):
    # Keep mass properties aligned with volume, area, stock, and 3D preview.
    shape = _validated_single_product_from_step(filepath)

    # Volume-based properties
    vprops = GProp_GProps()
    brepgprop_VolumeProperties(shape, vprops)
    volume = vprops.Mass()
    com = vprops.CentreOfMass()  # gp_Pnt
    inertia_mat = vprops.MatrixOfInertia()  # gp_Mat (relative to COM)
    pprops = vprops.PrincipalProperties()   # GProp_PrincipalProps

    # Surface area
    aprops = GProp_GProps()
    brepgprop_SurfaceProperties(shape, aprops)
    area = aprops.Mass()

    # Extract inertia tensor components (about COM)
    Ixx = inertia_mat.Value(1, 1)
    Iyy = inertia_mat.Value(2, 2)
    Izz = inertia_mat.Value(3, 3)
    Ixy = inertia_mat.Value(1, 2)
    Ixz = inertia_mat.Value(1, 3)
    Iyz = inertia_mat.Value(2, 3)

    # Principal moments and axes
    I1 = I2 = I3 = None
    v1 = v2 = v3 = None
    try:
        # Moments (principal)
        # PythonOCC exposes Moments() returning tuple (Ixx, Iyy, Izz) of principal moments
        I1, I2, I3 = pprops.Moments()
        # Axes are gp_Vec
        axis1 = pprops.FirstAxisOfInertia()
        axis2 = pprops.SecondAxisOfInertia()
        axis3 = pprops.ThirdAxisOfInertia()
        v1 = (axis1.X(), axis1.Y(), axis1.Z())
        v2 = (axis2.X(), axis2.Y(), axis2.Z())
        v3 = (axis3.X(), axis3.Y(), axis3.Z())
    except Exception:
        pass

    return {
        'volume_mm3': volume,
        'surface_area_mm2': area,
        'centre_of_mass_mm': {
            'x': com.X(), 'y': com.Y(), 'z': com.Z()
        },
        'inertia_tensor_mm5': {
            'Ixx': Ixx, 'Iyy': Iyy, 'Izz': Izz,
            'Ixy': Ixy, 'Ixz': Ixz, 'Iyz': Iyz
        },
        'principal_moments_mm5': {'I1': I1, 'I2': I2, 'I3': I3},
        'principal_axes': {'v1': v1, 'v2': v2, 'v3': v3}
    }

