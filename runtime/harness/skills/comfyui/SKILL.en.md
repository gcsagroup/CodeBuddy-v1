---
name: comfyui
description: Select saved workflows to generate and edit images.
---

# ComfyUI images

Use generate_image; discover it with search_mcp_tools if needed. Skills do not grant tool permissions. Inspect first and follow the returned service, model and modes. Cloud image models do not use ComfyUI node parameters. For editing, inspect actual reference pixels and pass reference_images using original attachment or workspace paths. Renaming an extension does not convert an image.

Do not generate for advice-only requests. The host resolves workflow selection from the current request; do not override it with stale workflow_name. Report missing, ambiguous or incompatible selections without substitution. Use dedicated prompt, width, height and seed fields. Take workflow_parameters IDs and constraints from current tunable_parameters; preserve unchanged values. Do not install models/nodes, bypass creation_allowed or overwrite server workflows.

Submit once, retain job_id, and poll with operation=status and wait_seconds=240. Never resubmit submission_unknown. Deliver only local files from a completed receipt and report actual failures. Image examples in requests.json are reference data, not tasks to execute.
