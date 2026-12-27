#!/bin/sh
# Browser imports are specific to this target. A common Link.ld_flags entry
# would also be passed to the native compiler when building engine.main.
exec "$WEBGPU_LD" --allow-undefined-file="$WEBGPU_IMPORTS" "$@"
