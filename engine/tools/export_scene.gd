# Run with Godot 4 --headless --path PROJECT --script /path/to/export_scene.gd -- res://level.tscn /path/to/level.glb
extends SceneTree

class Tags extends GLTFDocumentExtension:
    func _export_node(_state: GLTFState, _gltf_node: GLTFNode, json: Dictionary, node: Node) -> Error:
        var extras: Dictionary = json.get("extras", {})
        for key in node.get_meta_list():
            if String(key).begins_with("kagura_"):
                extras[key] = node.get_meta(key)
        if not extras.is_empty():
            json["extras"] = extras
        return OK

func _initialize() -> void:
    var args := OS.get_cmdline_user_args()
    if args.size() != 2:
        push_error("Expected res://level.tscn and output.glb")
        quit(2)
        return
    var scene := load(args[0]) as PackedScene
    if scene == null:
        quit(1)
        return
    var root_node := scene.instantiate()
    var tags := Tags.new()
    GLTFDocument.register_gltf_document_extension(tags)
    var document := GLTFDocument.new()
    var state := GLTFState.new()
    document.image_format = "PNG"
    var error := document.append_from_scene(root_node, state)
    if error == OK:
        error = document.write_to_filesystem(state, args[1])
    GLTFDocument.unregister_gltf_document_extension(tags)
    root_node.free()
    if error != OK:
        push_error(error_string(error))
    quit(0 if error == OK else 1)
