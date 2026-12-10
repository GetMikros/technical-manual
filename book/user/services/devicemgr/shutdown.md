---
title: Removing devices and shutting down
description: How the device manager removes a device with the devices below it, and how it stops on TERM by removing every device but the ACPI one and asking the ACPI server to prepare for power-off or restart.
---

## Overview

Removing a device stops its driver and takes it out of the tree, after the devices below it. The device manager does this for a driver's request, for an eject, for a driver that failed, for a take-over, for the framebuffer's root device when a normal driver replaces it, and at shutdown. At shutdown the service manager first tells it the kind of shutdown with `mikros.driver.Shutdown`, and then sends `TERM`. The device manager removes every device but the ACPI device, asks the ACPI server to prepare, and exits.

The `TERM` comes from the service manager's [shutdown](../../servicemgr/supervisor.md#shutdown), which stops the services one after the other. [Supervising drivers](supervision.md#stopping-a-driver) describes how one driver is stopped, and the [reference](reference.md#shutdownsetkind) has the card of `SetKind`.

## Model

### The kind of shutdown

The device manager keeps one flag, `power_off`, which is false when it starts. `SetKind` sets it to true for the kind `POWER_OFF` and to false for every other value, `RESTART` and a value this build does not know. The flag is read once, by the preparation of the ACPI server. When the service manager's call fails, it only logs the failure, and the flag keeps its value, so the ACPI server prepares for a restart.

### Limits of time

| Limit | Value | Where |
|---|---|---|
| `STOP_LIMIT` | 5 s | The wait for `Stop` of a removal that a driver, a failure, a take-over, the framebuffer or an expired kept child asks for. |
| `EJECT_STOP_LIMIT` | 60 s | The wait for `Stop` in an eject, in the removal of a volume's driver and in the shutdown. |
| `PREPARE_LIMIT` | 60 s | The wait for the ACPI server's `PrepareShutdown`. |
| `POLL` | 100 ms | How often the device manager looks for a pending `TERM`. |
| `FIRMWARE_RANGES_MAX` | 48 | The most firmware memory ranges given to the ACPI server. |

## Behavior

### Removing a device

```mermaid
flowchart TD
    A["Remove device id, with a limit"] --> B{"The device exists?"}
    B -- "no" --> Z["Return"]
    B --> C["Remove each child, one after the other, the same way"]
    C --> D["Mark the device as being removed"]
    D --> E["Stop: call Stop on the driver, wait for the reply, the channel closing or the limit"]
    E --> F["Kill the process with signal 9"]
    F --> G{"Children added while the driver stopped?"}
    G -- "yes" --> C
    G -- "no" --> H["Forget the volume's mount request"]
    H --> I["Take the device out of the list"]
```

The children are listed when the removal reaches the device, and are removed in the order they were added, each with its own children first, so the removal goes depth first. The removal of one child ends before the next begins. The device is marked as being removed before its driver is stopped, so its supervisor does not start it again, and no hardware ID of it matches a lookup of the framebuffer's device. The stop is the one that [Supervising drivers](supervision.md#stopping-a-driver) describes: the driver is killed after `Stop` replied, the channel closed or the limit passed. A device that was never started has no driver to stop. After the driver ended, any children that it added meanwhile are removed the same way, until it has none. The mount request for the device's volume is then forgotten, unless an eject recorded the volume, and the device leaves the list: "removed device {id}, {name}". Its published services are unregistered when its `DeviceManager` channel closes, as [Published services and device names](publishing.md#unregistering) says.

The call that removed the device returns when the device is out of the list.

### The shutdown

```mermaid
sequenceDiagram
    participant S as Service manager
    participant D as Device manager
    participant A as ACPI server
    S->>D: Shutdown.SetKind(kind)
    S->>D: TERM
    D->>D: take the pending TERM, log "stopping, removing every device"
    loop each root device, in the order added
        D->>D: remove it, or only the devices below the ACPI device
    end
    D->>A: PrepareShutdown(power_off, firmware memory)
    A-->>D: reply, or an error, or no reply in 60 s
    D->>D: exit with code 0
```

`TERM` is blocked for the only thread of the device manager when it starts, so a `TERM` that arrives before the devices are known stays pending. The task `watch` takes it with a `signal_wait` whose deadline has passed, once every 100 ms. It then lists the root devices and treats each, in the order they were added, as follows. A root device whose hardware IDs do not include `platform:acpi` is removed with a limit of 60 s for each driver. For the one that does, only the devices below it are removed: it and its driver, the ACPI server, stay, so that the machine can still be powered off or restarted through it.

The preparation follows, with the ACPI device that has the first such hardware ID, wherever it is in the tree. Without a driver client for it, nothing is called and nothing is logged. Otherwise the device manager makes a resource of kind `MMIO` with `SHARED` for each range of the firmware memory, at most 48 in ascending order, and logs a warning for a range that the kernel refuses and for each beyond the 48th. It calls `PrepareShutdown` on the ACPI server's driver with the flag and the resources, and waits up to 60 s, while its other tasks run, so the server can still ask for resources of the device manager. The line says whether the server prepared, failed, or did not within 60 s. The device manager then exits with `process_exit(0)`.

## Invariants

- A device is removed after the devices below it, and its driver is stopped before the device leaves the list.
- The ACPI device and its driver are never removed by the shutdown.
- The exit of the device manager comes after the preparation of the ACPI server has replied, failed or timed out.

Deliberately absent: a stop of drivers in parallel, a limit on the whole shutdown, a retry of the preparation, and a check that the removals left no device other than the ACPI device and the devices it still has.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The shutdown outlasts `stop_timeout` | Drivers that do not answer `Stop` use their 60 s one after the other, and ten of them use the whole `stop_timeout` of 600 s | The service manager sends `KILL` and the device manager ends before it prepares the ACPI server. The service manager's power-off call goes on. | None. |
| A driver ignores `Stop` | It is stuck or slow | It is killed after the limit. | None needed. |
| The kill fails | The launcher refuses it | A line "terminating driver pid {pid} failed". The removal goes on and drops the device, and the process stays. | None. |
| There is no ACPI driver | No ACPI device, or its driver is not running | No preparation, no line. The device manager exits. | None. |
| The preparation fails | The ACPI server returns an error, its channel fails, or it does not reply in 60 s | An error line. The device manager exits. | None. |
| A driver adds a device while the shutdown runs | The driver still runs | A device added below a device that is being removed is removed too, because the removal looks again until the driver has no children. A device that the ACPI server adds after the list of the ACPI device's children was taken stays. | None. |
| `SetKind` never arrives | The service manager's call failed | The flag is false: the preparation is for a restart. | None. |

## Security considerations

- `SetKind` needs `admin.power.control`, which the directory asks the broker for when the client connects. The call only sets the flag that the ACPI server's preparation reads. The power-off or restart itself is a call to the ACPI server that the service manager makes.
- A holder of that permission can make the preparation run for the wrong kind. The preparation has no other effect on the machine.
- `TERM` is the only signal that the device manager takes as a request to stop. A caller needs the right to signal the process, as [the launcher](../../processmgr/launcher.md#kill) says.
