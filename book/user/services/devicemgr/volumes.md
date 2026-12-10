---
title: Volumes and removable disks
description: The device manager lists volumes, ejects a volume or a removable disk by removing its devices and stopping its driver, and mounts it again, asking the broker for the permission of each step.
---

## Overview

A volume is a partition whose file system driver publishes a file system. The device manager lists the volumes, tells which are mounted, and mounts and ejects them for clients of `device.volumes`, which speaks the interface `mikros.driver.Volumes`. A volume is mounted while the instance `volume-<id>` of `device.filesystem` is registered, and ejecting unregisters it and stops the driver that serves it. For a volume on a removable disk, it removes the devices below the disk's server and stops that driver too, and a mount brings them back. `mikros.driver.Removal` is the other interface for removable disks: it lists them and removes the devices below one.

The device manager asks the permission broker at the call for `user.volumes.access` to eject and `admin.volumes.mount` to mount. The registration of the instances is in [Published services and device names](publishing.md#aliases-of-a-file-system), the stop of a driver in [Supervising drivers](supervision.md#stopping-a-driver), and the cards in the [reference](reference.md#volumeslist).

## Model

### What a volume is

A volume is a device, not being removed and not the root partition, that has a property `partition_guid` and a hardware ID that starts with `fs:`. Its ID is the GUID in lowercase.

| Field of a listed volume | Value |
|---|---|
| `id` | The GUID in lowercase. |
| `mounted` | The instance `volume-<id>` is registered now. |
| `hidden` | The partition has the property `no_automount` with the value `true`, or is the boot's EFI system partition. |
| `removable` | The parent disk has the property `removable` with the value `true`. |

A hidden volume is not given the instance `volume-<id>` when its file system is published, unless a mount asked for it. A mounted volume is one whose instance is registered, whichever way it came.

### The state of the volumes

`State` has the set of IDs whose `volume-` instance is registered, the set of IDs that a mount asked for, the provider that each running file system driver published, the instance that a mount registered for a running driver, and the records.

A record is made when an eject removes a volume of a removable disk: its ID, whether it was hidden, and the device whose driver the eject stopped, which is the server of the disk. A record keeps the volume in the list and lets a mount bring it back, although the device is gone. It is dropped when its device is gone or is being removed, or when the volume is live again.

## Behavior

### Listing

`List(after)` first drops the stale records. It collects the volumes of the devices, adds the records whose ID has no device now as volumes that are not mounted, with the `hidden` of the record and `removable` true, sorts them by ID, keeps those whose ID is after `after` in byte order, and returns at most 64. A client reads on by passing the last ID. The reply has no flag that says that more follow.

### Ejecting a volume

```mermaid
flowchart TD
    A["Eject(id)"] --> B{"A volume with the ID, or a record?"}
    B -- "no" --> X1["NOT_FOUND"]
    B --> C["Broker.Request user.volumes.access"]
    C -- "not allowed" --> X2["ACCESS_DENIED"]
    C --> D{"The volume exists now, and its instance is registered?"}
    D -- "no" --> X3["BAD_STATE"]
    D --> E["Forget the mount request, unregister volume-id"]
    E --> F{"On a removable disk?"}
    F -- "no" --> G["Stop the volume's driver, 60 s for Stop"]
    F -- "yes" --> H{"Does the disk have a parent, its server?"}
    H -- "no" --> G
    H -- "yes" --> I["Record every volume below the server"]
    I --> J["Remove each child of the server, 60 s each"]
    J --> K["Stop the server's driver"]
    G --> O["OK"]
    K --> O
```

The driver that is stopped for good gets the flag `stopped`, so its supervisor does not start it again, and the device stays with its driver name and no process. The server of a removable disk is the device whose driver serves the disk, for example the interface of a USB mass storage device. Its children are the disk and anything else the driver added, and each is removed with its devices, as [Removing devices and shutting down](shutdown.md#removing-a-device) says. The eject does not wait for the volume's clients: it unregisters the instance, which stops new connections, and it ends the driver.

### Mounting

```mermaid
flowchart TD
    A["Mount(id)"] --> B{"A volume with the ID, or a record?"}
    B -- "no" --> X1["NOT_FOUND"]
    B --> C{"Its instance is registered?"}
    C -- "yes" --> X2["BAD_STATE"]
    C --> D["Broker.Request admin.volumes.mount"]
    D -- "not allowed" --> X3["ACCESS_DENIED"]
    D --> E["Remember the mount request"]
    E --> F{"The volume's device exists?"}
    F -- "yes, its driver runs" --> G["Register volume-id through the kept provider"]
    F -- "yes, its driver is stopped" --> H["Start its driver again"]
    F -- "no, only a record" --> I["Start the server's driver again, and wait up to 10 s for the volume's device"]
    I -- "it did not come back" --> X4["TIMED_OUT"]
    G --> O["OK"]
    H --> O
    I --> O
```

The check for a mounted volume comes before the permission. A mount of a running driver registers `volume-<id>` from a duplicate of the provider that the file system driver published, with the permission `system.filesystems.mount`, and keeps the instance to unregister when the driver ends. When the driver has not published yet, it registers the instance when it publishes, because the mount request is remembered. A mount of a stopped driver starts its supervisor again and replies at once: the instance appears when the driver publishes. A mount of a record starts the driver of the disk's server, which adds the devices again, and the call waits, looking every 100 ms, until a device with the volume's ID exists. It then replies and does not wait for the instance. The mount request is forgotten when the volume is ejected, and when its device is removed, unless a record keeps it.

### Removable disks

`Removal.List` lists the devices that have the hardware ID `storage:disk` and the property `removable` with the value `true`, and are not being removed: the first 32, in the order the devices were added, each with its ID, name and `serial` property, or an empty serial. `Removal.Eject(id)` removes every child of such a disk, each with the devices below it, with up to 60 s for each driver to answer `Stop`, and keeps the disk and its driver. It replies when all are gone. It does not unregister anything itself: the instances of the removed drivers are unregistered as their channels close. A device that is not a removable disk, or is being removed, gives `NOT_FOUND`. Unlike `Volumes.Eject`, it asks no broker at the call: the directory checked `user.volumes.access` when the client connected.

## Implementation

`State` is in the module `volumes`, and the module has `list`, `eject` and `mount`. Each `Eject` and `Mount` runs as a task of its own, so `List` is answered while one waits. `find` looks for a volume among the devices by ID, and `prune` drops the records. Each call reads the whole list of devices.

## Invariants

- A volume is listed once, and a device and a record with the same ID give one entry, the device's.
- `Eject` calls `Unregister` for the instance before it stops a driver.
- A mount request is remembered from the permission check until an eject or the removal of the device.
- Neither `Eject` nor `Mount` changes a device, an instance or a mount request when the broker refuses.

Deliberately absent: a time limit on an eject, a wait for the volume's clients to close, the registration of the instance before `Mount` replies for a stopped driver, and a check that the volume is not in use.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| An eject is refused | The broker does not allow `user.volumes.access`, or there is no broker | `ACCESS_DENIED`. | Ask a user who holds it. |
| An eject finds the volume not mounted | The volume is hidden and was never mounted, or another eject came first | `BAD_STATE`. | Mount it first. |
| A driver does not answer `Stop` | It is stuck | The eject waits 60 s for each driver, and then kills it. | None needed. |
| A mount times out | The server's driver does not add the volume's device within 10 s | `TIMED_OUT`. The record stays, and the driver runs. | Call `Mount` again. |
| A mount registers nothing | The driver's provider is not kept: the driver has not published | `OK`. The volume is mounted when the driver publishes. | None needed. |
| A listing cannot be sent | A volume's ID is longer than 64 bytes, because the driver gave a longer `partition_guid` | The encoding fails and the call stays unanswered. | None. |

## Security considerations

- `Volumes.List` is open to every process. `Eject` and `Mount` ask the broker at the call, for the identity of the connection that the directory gave the device manager, and only the decision `ALLOWED` passes. The policy file names `user.volumes.access` for `Eject` and `admin.volumes.mount` for `Mount`, and the manifest names no permission for the protocol, so the directory does not check them at `Connect`.
- `Removal` is the reverse: the directory checks `user.volumes.access` once at `Connect`, and the calls themselves ask nothing.
- A client may eject any volume that is mounted, including one that others use. A volume that is hidden can be mounted by a holder of `admin.volumes.mount`.
