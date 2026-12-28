# SPDX-License-Identifier: MIT
"""MeshPilot tools for Blender. Installs as a single legacy add-on file."""
bl_info = {
    "name": "MeshPilot · OBJ Preflight",
    "author": "maisamakife1-ai",
    "version": (0, 2, 0),
    "blender": (4, 2, 0),
    "location": "3D Viewport > Sidebar > MeshPilot",
    "description": "Check selected meshes and generate separate decimated LOD copies",
    "category": "Mesh",
}

import bpy
from bpy.props import IntProperty, StringProperty


def selection(context):
    return [o for o in context.selected_objects if o.type == "MESH"]


def triangles(mesh):
    mesh.calc_loop_triangles()
    return len(mesh.loop_triangles)


class MeshOperation:
    @classmethod
    def poll(cls, context):
        return context.mode == "OBJECT" and bool(selection(context))


class MESHPILOT_OT_check(MeshOperation, bpy.types.Operator):
    bl_idname = "meshpilot.check"
    bl_label = "Check selected meshes"
    bl_description = "Inspect evaluated geometry and linked images without changing the source"
    bl_options = {'REGISTER'}

    def execute(self, context):
        scene = context.scene
        deps = context.evaluated_depsgraph_get()
        rows = []
        for obj in selection(context):
            evaluated = obj.evaluated_get(deps)
            mesh = evaluated.to_mesh()
            try:
                if mesh is None:
                    rows.append(obj.name + " | no evaluated mesh")
                    continue
                count = triangles(mesh)
                used = {i for poly in mesh.polygons for i in poly.vertices}
                flat = sum(t.area == 0 for t in mesh.loop_triangles)
                textures = set()
                for slot in obj.material_slots:
                    mat = slot.material
                    if mat and mat.use_nodes and mat.node_tree:
                        for node in mat.node_tree.nodes:
                            if node.type == 'TEX_IMAGE' and node.image:
                                textures.add(node.image)
                large = sum(max(im.size) > scene.meshpilot_edge for im in textures)
                over = max(0, count - scene.meshpilot_budget)
                rows.append(f"{obj.name} | {count:,} tris | {over:,} over budget")
                rows.append(f"{len(mesh.vertices)-len(used)} unused · {flat} flat · {large} large images")
            finally:
                evaluated.to_mesh_clear()
        context.window_manager.meshpilot_report = "\n".join(rows)
        self.report({'INFO'}, f"Checked {len(selection(context))} meshes. Results in the MeshPilot panel.")
        return {'FINISHED'}


class MESHPILOT_OT_lods(MeshOperation, bpy.types.Operator):
    bl_idname = "meshpilot.lods"
    bl_label = "Create LOD copies"
    bl_description = "Make two separate, hidden viewport copies with editable Decimate modifiers"
    bl_options = {'REGISTER', 'UNDO'}

    def execute(self, context):
        source = selection(context)
        scene = context.scene
        if not 0 < scene.meshpilot_low < scene.meshpilot_mid < 100:
            self.report({'ERROR'}, "Use a smaller percentage for LOD 2 than LOD 1")
            return {'CANCELLED'}
        output = bpy.data.collections.new("MeshPilot LODs")
        scene.collection.children.link(output)
        made = []
        try:
            for obj in source:
                for level, percent in enumerate((scene.meshpilot_mid, scene.meshpilot_low), 1):
                    clone = obj.copy()
                    made.append(clone)
                    # Linked base mesh, independent modifier stack. Original is never edited.
                    clone.name = f"{obj.name[:48]}_LOD{level}"
                    output.objects.link(clone)
                    mod = clone.modifiers.new("MeshPilot reduction", 'DECIMATE')
                    mod.decimate_type = 'COLLAPSE'
                    mod.ratio = percent / 100
                    mod.use_collapse_triangulate = True
                    clone.hide_render = True
                    clone.hide_set(True)
        except Exception as err:
            for clone in made:
                bpy.data.objects.remove(clone, do_unlink=True)
            bpy.data.collections.remove(output)
            self.report({'ERROR'}, str(err))
            return {'CANCELLED'}
        self.report({'INFO'}, f"{len(made)} hidden copies in {output.name}. Reveal one at a time in the Outliner.")
        return {'FINISHED'}


class MESHPILOT_PT_panel(bpy.types.Panel):
    bl_label = "MeshPilot"
    bl_idname = "MESHPILOT_PT_panel"
    bl_space_type = 'VIEW_3D'
    bl_region_type = 'UI'
    bl_category = "MeshPilot"

    def draw(self, context):
        ui = self.layout
        scene = context.scene
        ui.label(text="Per-object limits", icon='MESH_DATA')
        ui.prop(scene, "meshpilot_budget")
        ui.prop(scene, "meshpilot_edge")
        ui.operator("meshpilot.check", icon='VIEWZOOM')
        report = context.window_manager.meshpilot_report
        if report:
            box = ui.box()
            box.label(text="Last check · rerun after changes")
            for line in report.splitlines()[:40]:
                box.label(text=line)
            if len(report.splitlines()) > 40:
                box.label(text="Showing the first 40 lines")
        ui.separator()
        ui.label(text="Target percentages", icon='MOD_DECIM')
        ui.prop(scene, "meshpilot_mid")
        ui.prop(scene, "meshpilot_low")
        ui.operator("meshpilot.lods", icon='DUPLICATE')
        ui.label(text="Hidden copies share the base mesh.")
        ui.label(text="Reveal copies in the Outliner.")


CLASSES = (MESHPILOT_OT_check, MESHPILOT_OT_lods, MESHPILOT_PT_panel)


def register():
    for cls in CLASSES:
        bpy.utils.register_class(cls)
    scene = bpy.types.Scene
    scene.meshpilot_budget = IntProperty(name="Triangles", default=20000, min=1)
    scene.meshpilot_edge = IntProperty(name="Image edge (px)", default=2048, min=1)
    scene.meshpilot_mid = IntProperty(name="LOD 1 (%)", default=50, min=2, max=99)
    scene.meshpilot_low = IntProperty(name="LOD 2 (%)", default=25, min=1, max=98)
    bpy.types.WindowManager.meshpilot_report = StringProperty(options={'SKIP_SAVE'})


def unregister():
    del bpy.types.WindowManager.meshpilot_report
    for attr in ("meshpilot_budget", "meshpilot_edge", "meshpilot_mid", "meshpilot_low"):
        delattr(bpy.types.Scene, attr)
    for cls in reversed(CLASSES):
        bpy.utils.unregister_class(cls)


if __name__ == "__main__":
    register()
