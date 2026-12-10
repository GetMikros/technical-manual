---
title: Supervising drivers
description: How the device manager starts the driver bound to a device through the process manager, handles a driver that declines, ends or fails too often, and keeps the children of a restarted driver.
---

## Overview

One task, the supervisor, runs for each device that has a bound driver. It registers the driver's permissions with the broker, spawns the driver as a process, calls `Start` on its `Driver` channel, waits for the process to end, and starts it again when it ended without being stopped. It stops after a limit of restarts, when the driver declines its device, and when the device is removed, ejected or taken over.

It uses the [process manager's launcher](../../processmgr/launcher.md) to spawn and signal drivers, the permission broker for the permissions of a driver, and the driver of the parent device for the bus channel of a child. [Devices and binding](devices.md) describes the device and its binding, [The driver channel](driver-channel.md) the channel that the driver talks back on, and [Removing devices and shutting down](shutdown.md) the removal.

## Model

### What a supervisor keeps

A supervisor task has the device ID and a list of the times of its restarts. Everything else is in the record of the device in the `Manager`: the process ID, the `Driver` client, `starts`, `removing`, `stopped`, `taken_over` and `failed`. The supervisors start with the device manager for the root devices that are bound, for each device that a driver adds and binds, for the devices that the root drivers bind, for the device that the boot framebuffer's fallback adds, after a mount that restarts a stopped driver, and for the root candidates that waited for the root partition, as [the storage page](storage.md) says.

### The process of a driver

| Property | Value |
|---|---|
| Path | The `binary` of the manifest. The arguments object holds that path alone. |
| App ID | The app ID of the manifest: `system.driver.<name>`, or the package ID of an installed driver. The device manager holds `system.identity.set` for this. |
| User, session | The device manager's own user. No login session and no new session. |
| Working directory, umask | None, and the default. |
| Handles | `PROVIDER` id 0: the server end of the new `Driver` channel. `PRIORITY` id 0 when the manifest's `priority` is from 17 to 31: a resource that covers 17 up to the priority. `USER` id 1: the framebuffer's memory object, only for the device that has it, as [The boot framebuffer](boot-framebuffer.md) says. |

The permissions of the manifest are registered for the app ID before each spawn, with `Broker.GrantSystem`, a whole list in one call. The process manager loads the program from the root file system's programs first when the root is available, as [the launcher](../../processmgr/launcher.md#the-request) says, and gives it the namespace of the manifest.

## Behavior

### Starting a driver

```mermaid
sequenceDiagram
    participant S as Supervisor
    participant P as Parent's driver
    participant B as Broker
    participant L as Launcher
    participant D as Driver
    S->>S: bound driver, resources and description
    S->>S: normal driver: remove the platform framebuffer device it replaces
    opt the device has a parent
        S->>P: ConnectChild(id, new bus end, dma)
        P-->>S: OK, or an error: the device fails
    end
    S->>B: GrantSystem(app ID, permissions)
    S->>L: Spawn
    L-->>S: pid, process
    S->>D: Start(description, resources, bus, DeviceManager end)
    D-->>S: OK, an error, or the channel closes
```

The steps, in order. A failure before the spawn is logged as "driver {name} for device {id} did not start: {why}" and ends the supervisor.

1. The driver is looked up by its bound name. The task ends when the device or the driver is gone.
2. `prepare` builds the description and the resources for `Start`, as [What a driver may map](devices.md#what-a-driver-may-map) says. A failure ends the supervisor.
3. A driver of the kind `normal` first runs the framebuffer take-over of [The boot framebuffer](boot-framebuffer.md#taking-the-framebuffer-from-the-root-device).
4. For a device with a parent, `ConnectChild` goes to the parent's driver with a new channel and `dma`, which is true when the manifest lists `dma`. The device manager keeps one end for `Start`. A parent without a driver client, or an error of the call, fails the device.
5. For the host bridge of the boot framebuffer's function, the console is released.
6. `spawn` fails with a reason before it spawns when the driver is installed and lists `dma` while no IOMMU isolates DMA, when there is no broker, when `GrantSystem` fails, when the priority is above 31 or there is no `PRIORITY` resource to make it from, when the framebuffer is missing, and when the arguments cannot be made. `Spawn` failing gives "Spawn failed" with its status.
7. The process ID and the client are kept in the device. When the device is removed meanwhile, the process is killed and the supervisor ends.
8. The `DeviceManager` channel is made and a task serves it from now until the driver's side closes. `starts` is incremented, and the task `forget_kept` is spawned with a deadline `READD_LIMIT` (10 s) ahead.
9. `Start` is called and waited for, without a time limit. When it returns, the choice of the root partition is told that this driver replied, as [the storage page](storage.md#when-the-root-partition-is-chosen) says, and the boot framebuffer's fallback runs for a success or an error.

### What `Start` gives

`Start` gets the device's ID, name, hardware IDs and properties, the resources of [what a driver may map](devices.md#what-a-driver-may-map), the bus channel of a child or none, and the client end of the `DeviceManager` channel, which the device manager serves. The bus channel is new for each start.

### Outcomes

| `Start` | Effect |
|---|---|
| Replied `OK` | "started driver {name} for device {id} as pid {pid}". The supervisor waits for the process to end. |
| Replied with an error | The driver declined the device. "driver {name} declined device {id}: {status}". The process is killed, the device fails, the devices below it are removed and the supervisor ends. |
| The channel failed, or the request could not be encoded | "closed its channel before Start replied". The process is killed, and the end counts as the driver's termination. |

### Waiting for the end

The supervisor waits for the signal `TERMINATED` on the process, reads its exit code, a signed 64-bit value at offset 0, and the signal that ended it, an unsigned 32-bit value at offset `0x10`, from the process information record, as [the service manager's watch](../../servicemgr/supervisor.md#watching-and-the-restart-policy) does, and then waits for the task that serves the `DeviceManager` channel to end, which unregisters the services of the driver, as [Published services and device names](publishing.md#unregistering) says. The process ID and the client are then cleared. The supervisor decides next from the device's flags, in this order.

| Flag | Effect |
|---|---|
| `stopped` and not `removing` | "stopped driver {name} for device {id}, whose volume is ejected". The supervisor ends. The driver is not started again until a mount asks, as [Volumes and removable disks](volumes.md#mounting) says. |
| `removing` | "stopped driver {name} for device {id}". The supervisor ends. |
| `taken_over` | The flag is cleared, the restart history is cleared, and the loop starts again with the driver that is bound now. |
| None | The end is logged as an error with the code and the signal, or without them when they cannot be read, and the restart rules below apply. |

### Restarts

A driver that ended with no flag is started again while fewer than five restarts were made in the last 60 s. The supervisor keeps the times of its restarts and drops a time that is 60 s old or older. With five left the device fails: "failed after 5 restarts within 60 s". A device that fails has no driver for good, and its children are removed.

```mermaid
flowchart TD
    A["The driver ended, no flag set"] --> B{"Five restarts within 60 s?"}
    B -- "yes" --> F["The device fails, its children are removed, the supervisor ends"]
    B -- "no" --> C["Mark the children as kept for the next start"]
    C --> D{"A parent?"}
    D -- "no" --> G["Start the driver again"]
    D -- "yes" --> E["ResetChild on the parent's driver"]
    E -- "OK" --> G
    E -- "NOT_SUPPORTED" --> G
    E -- "another error, or no parent driver" --> F
    G --> H["Log: restarting driver"]
```

`ResetChild` asks the parent's driver to reset the hardware of the child before the new start. `NOT_SUPPORTED` counts as a reset that was not needed, and any other error or a parent without a driver fails the device. There is no pause between restarts, and the restart does not wait for the parent's driver to run again: a device whose parent's driver is down fails at the reset.

### Children of a restarted driver

When a driver ends, its children are not removed. Each child is marked as kept for the next start of its parent's driver, and its own driver keeps running. When the new driver adds a device with the same name and the same hardware IDs under its device, `AddDevice` gives back the kept child and does not make a new one. The new driver's resources and properties of that call are not used. The child's ID, its driver and its children stay. The device manager then calls `ConnectChild` on the new driver for a new bus channel and `Reconnect` with it on the child's driver, in a task after the reply. When either call fails, the child's driver is killed, and its supervisor treats that as a driver that ended. A child whose driver is not running is not reconnected.

A kept child that the new driver has not added `READD_LIMIT` after its `Start` began is removed: "device {child} was not added again in time". The driver can ask for the description of a kept child with `GetKeptChild`, by name, as [The driver channel](driver-channel.md#devicemanagergetkeptchild) says. A second restart before the deadline moves the mark of a child that was not added again to the new start, and the deadline of the new start applies to it.

### Taking over a device

When the root file system's drivers arrive, `RootAvailable` finds the devices whose running driver is a `fallback` driver and for which `choose` now gives a `normal` one. The reply does not wait for this. For each such device a task does these steps.

1. Remove the devices below it, each with the removal of [Removing devices and shutting down](shutdown.md#removing-a-device), with the limit of 5 s for each driver.
2. Bind the normal driver, set `taken_over`, and log "driver {normal} takes over device {id}, {name}, from driver {old}".
3. Stop the old driver: `Stop`, waited for up to 5 s, then a kill.

The supervisor of the device sees `taken_over` when the process has ended, as the table above says, and starts the new driver at once, with an empty restart history.

### Reconnecting a child and resetting on request

`reconnect` is the task of `Added::Again`. It does nothing when the device has no parent or no `Driver` client. A failure of `ConnectChild` or `Reconnect` is logged as "reconnecting device {id} failed" and the driver is killed.

`RequestReset` of a driver is `ResetChild` on its parent's driver, as [The driver channel](driver-channel.md#devicemanagerrequestreset) says. The device manager does not stop or start anything for it.

### Stopping a driver

`stop_within` calls `Stop` on the `Driver` channel and waits for its reply, the closing of the channel, or a limit of time, whichever comes first, and then always sends the signal 9 to the process through the launcher. A `Stop` is thus a notice and not a request that the driver can refuse. A kill that fails with `BAD_STATE`, which says that the process ended already, is ignored, and any other failure is logged as "terminating driver pid {pid} failed". The limit is `STOP_LIMIT` (5 s) for the removal of a device and a take-over, and `EJECT_STOP_LIMIT` (60 s) for an eject of a volume or of a removable disk and for the shutdown. Without a client no `Stop` is sent, and without a process ID no kill.

## Implementation

The supervisor is the function `supervise` in the module of that name, together with `remove`, `reconnect` and `forget_kept`. `start` holds `Starter`: the launcher client, the broker client, the root resource, the `PRIORITY` resource, a duplicate of the framebuffer's memory object and the console's handle. The `PRIORITY` resource is made once at start from the root resource, kind 5, covering 17 to 31. A failure is logged as "creating the PRIORITY resource failed", and drivers with a priority of 17 or more then fail to start.

## Invariants

- The process ID stays in the device from the spawn until the supervisor has seen the process end and its `DeviceManager` channel close.
- A device that is `failed` has no driver, and a supervisor ends when it finds none.
- Every start registers the permissions of the manifest for the app ID again.
- The services that a driver published are unregistered before the driver is started again.

Deliberately absent: a pause or a growing delay between restarts, a time limit on `Start`, a restart of a driver that failed to start, a check of the parent's state at the restart other than the reset, and a limit on how long a driver may run before it counts as healthy.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The driver does not start | The preparation or the spawn failed (steps 2 and 6 of the list), with the reason in the log line | The device has the driver's name and no process. No later binding changes it, because it counts as bound. | None until the next boot. |
| `ConnectChild` fails | The parent has no driver client, the parent's driver returns an error or its channel closes | The device fails. | None until the next boot. |
| The driver declines | `Start` replied with an error | The process is killed, the device fails, its children are removed. | None. |
| The driver ends again and again | Five ends within 60 s | The device fails and its children are removed. | None. |
| `Start` never replies | The driver does not answer and does not end | The supervisor waits for ever. The root partition's choice may wait for it, as [the storage page](storage.md#failure-modes) says. | The removal of the device kills it. |
| A kill fails | The launcher refuses | A line, and the process stays. A removal goes on and drops the device. | None. |
| The child is not added again | The restarted driver does not add it within 10 s | The child and its devices are removed. | None. |

## Security considerations

- A driver runs under its own app ID, with the permissions of its manifest registered by the device manager, and with the handles that [the table above](#the-process-of-a-driver) lists. The spawn request carries no other handle, so no root resource and no log handle: the resources of the hardware come through `Start` and `RequestResource`.
- The device manager holds `system.identity.set` so it can name an app ID in `Spawn`, which the launcher checks for the app ID as [the launcher](../../processmgr/launcher.md#the-check-of-a-named-app-id) says.
- A driver cannot start another driver, remove another device than its own children, or stop another driver. A `Stop` that it ignores is followed by a kill.
