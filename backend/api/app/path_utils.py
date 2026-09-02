import os

DRIVE_MOUNT_SOURCE = os.environ.get("DRIVE_MOUNT_SOURCE", "M:\\Personal Projects")
DRIVE_MOUNT_TARGET = os.environ.get("DRIVE_MOUNT_TARGET", "/mnt/drive")


class PathOutsideMountError(ValueError):
    pass


def host_to_container_path(host_path: str) -> str:
    """Map a registered host-style path (e.g. M:\\Personal Projects\\AI Notes)
    to the corresponding path inside the container's bind mount."""
    normalized_host = host_path.replace("/", "\\").rstrip("\\")
    normalized_source = DRIVE_MOUNT_SOURCE.replace("/", "\\").rstrip("\\")

    if normalized_host.lower() == normalized_source.lower():
        return DRIVE_MOUNT_TARGET

    prefix = normalized_source + "\\"
    if not normalized_host.lower().startswith(prefix.lower()):
        raise PathOutsideMountError(
            f"{host_path} does not resolve under the bind-mounted "
            f"{DRIVE_MOUNT_SOURCE}"
        )

    relative = normalized_host[len(prefix):].replace("\\", "/")
    return f"{DRIVE_MOUNT_TARGET}/{relative}"
