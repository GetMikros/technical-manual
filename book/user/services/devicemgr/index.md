---
title: The device manager
description: The device manager keeps the tree of devices, binds and supervises drivers, registers what they publish, and serves removal, shutdown, device names and volumes. This page explains its model.
---

## Overview

`devicemgr` keeps the tree of the devices of the machine. It adds the root devices that the platform information and the ACPI tables name, binds a driver from the driver manifests to each device that one matches, starts each driver as a process through the process manager, and supervises it. A driver adds the devices below its own, asks for the resources of its hardware, and publishes services, which the device manager registers in the service directory under the names of the devices.

It serves `mikros.driver.Removal`, `mikros.driver.Shutdown`, `mikros.driver.RootDrivers`, `mikros.driver.Devices` and the volumes protocol to the processes that connect through the directory, and `mikros.driver.DeviceManager` to each driver on a channel of its own. It depends on the [process manager](../../processmgr/launcher.md) to spawn and end the drivers, on the permission broker, on the registrar of the [service manager](../../servicemgr/directory.md#registering-instances), and on the root resource that init gave the service manager. [Devices and binding](devices.md), [The boot framebuffer](boot-framebuffer.md), [Supervising drivers](supervision.md), [The driver channel](driver-channel.md), [Published services and device names](publishing.md), [The root partition and storage profiles](storage.md), [Volumes and removable disks](volumes.md) and [Removing devices and shutting down](shutdown.md) describe the parts, and the [reference](reference.md) lists the cards of the protocols that it serves for other processes and its limits.

## Model

### The device tree

A device has an ID, a name, hardware IDs, properties, a parent, resources and the state of its driver. IDs are numbers from 1, given in the order the devices are added, and never reused. A device without a parent is a root device. Every other device was added by the driver of its parent. The hardware IDs run from the most specific to the least, and a driver is chosen by them. [Devices and binding](devices.md) has the record and the rules.

### What the device manager owns

| State | Where | Page |
|---|---|---|
| The devices, with their drivers, process IDs and channels | `Devices` in the `Manager` | [Devices and binding](devices.md#the-device-record) |
| The drivers of the valid manifests | `Manager.drivers` | [Devices and binding](devices.md#binding-a-driver) |
| The supervisor of each bound device | One task for each | [Supervising drivers](supervision.md) |
| The service IDs and device names given in this boot | `ServiceIds`, `Names` | [Published services and device names](publishing.md) |
| The choice of the root partition, and the profiles | `Profiles` | [The root partition and storage profiles](storage.md) |
| Which volumes are mounted, and the volumes that an eject removed | `volumes::State` | [Volumes and ejecting](volumes.md) |
| The kind of the next shutdown | `power_off` | [Removing devices and shutting down](shutdown.md) |
| Memory ranges: firmware, reserved, ACPI and device memory | `Manager` | [Devices and binding](devices.md#what-a-driver-may-map) |

### The protocols it serves

A client connects to a protocol name through the service directory, without an instance name. The device manager's own `Provider` channel then receives the connection and starts a server for it. A connection with an instance name, or for another name, is closed.

| Name that the client connects to | Protocol spoken | Who may connect |
|---|---|---|
| `mikros.driver.Removal` | `mikros.driver.Removal` | The permission `user.volumes.access`, checked by the directory. |
| `mikros.driver.Shutdown` | `mikros.driver.Shutdown` | The permission `admin.power.control`, checked by the directory. |
| `mikros.driver.RootDrivers` | `mikros.driver.RootDrivers` | The app ID `system.servicemgr`, checked by the device manager. |
| `mikros.driver.Devices` | `mikros.driver.Devices` | Every process. |
| `device.volumes` | `mikros.driver.Volumes` | Every process. `Eject` and `Mount` ask the broker. |

The manifest provides the volumes protocol under the name `device.volumes`, and the interface that the connection speaks is `mikros.driver.Volumes`. The code compares the name of the connection with `device.volumes` only. A client that connects to `mikros.driver.Volumes` gets `NOT_FOUND` from the directory, because no manifest provides that name and no instance has it, and its request never reaches the device manager. The name `device.volumes` is a protocol that a manifest provides, so the directory refuses `Register`, `List` and `Watch` for it as for any such protocol, and no class of a driver's service is named `volumes`.

### The manifest

| Key | Value | Effect |
|---|---|---|
| `name`, `binary` | `devicemgr`, `/system/services/system.devicemgr/devicemgr` | The app ID is `system.devicemgr`. |
| `start` | `boot` | The service manager starts it at boot, with no `after`. |
| `boot_handles` | `root_resource`, `log_manage`, `framebuffer`, `platform_info` | See the next table. The framebuffer is left out when init has none. |
| `permissions` | `system.identity.set`, `system.permissions.read`, `system.permissions.request`, `system.permissions.set`, `system.services.create`, `system.filesystems.mount` | See the table after next. |
| `stop_timeout` | 600 | The service manager waits 600 s after `TERM` before it sends `KILL`. |
| `provides` | The five names of the table above, with the permissions given there | A protocol without a permission is open to every process. |
| `namespace` | `/system/drivers` with `rx` | The folder of the driver manifests. |
| `restart`, `priority` | Not set | The defaults: `never` and 16. A device manager that ends is not started again. |

| Boot handle | Id | Use |
|---|---|---|
| `root_resource` | 1 | The parent of every resource the device manager makes: the `MMIO` resources of host bridges, the `PRIORITY` resource, the `DMA` resource of a driver, the resources that drivers request, and the physical memory that the ACPI tables are read from. Without it the device manager logs "device-manager: no root resource" and exits. |
| `log_manage` | 2 | The device manager's log, and the handle that releases the kernel console. |
| `framebuffer` | 4 | The framebuffer's memory object, duplicated for the driver of the device that has the boot framebuffer. |
| `platform_info` | 5 | The startup message: flags, the address of the ACPI root table, the framebuffer, the command line and the memory map, as the [startup message](../../../kernel/startup/reference.md#the-startup-message) lays out. |

| Permission | Used for |
|---|---|
| `system.identity.set` | Naming the app ID of a driver in `Launcher.Spawn`, as [the launcher](../../processmgr/launcher.md) describes. |
| `system.permissions.set` | `Broker.GrantSystem`, which registers the permissions of a driver manifest for its app ID before each start. |
| `system.permissions.request` | `Broker.Request` in `Volumes.Eject` and `Volumes.Mount`. |
| `system.services.create` | Makes the device manager a privileged caller of `Registrar.Register`: it registers instances of any protocol. |
| `system.filesystems.mount` | Connecting to the instance of `device.filesystem` that is the root partition, to read the storage profiles. |
| `system.permissions.read` | Not used by any call of the code. |

The package is a service of the boot image that uses `mikros-rt` without the standard library. It runs on one executor and one thread.

## Behavior

### Start-up

```mermaid
flowchart TD
    A["Start"] --> B["Block TERM, receive the startup transfer, set the log handle"]
    B -- "the executor or the transfer fails" --> X1["Exit code -1"]
    B --> C{"root_resource given?"}
    C -- "no" --> X2["Error log, exit code -1"]
    C --> D["Read the platform information: flags, command line, memory map"]
    D --> E["Read MCFG, HPET and MADT through the root table"]
    E --> F["Add the root devices"]
    F --> G["Read the driver manifests of /system/drivers, bind a driver to each device"]
    G --> H["Connect to the broker and to the Registrar"]
    H --> I["Make the PRIORITY resource and the Manager"]
    I --> J["Start the tasks: shutdown watch, boot disk deadline, provider server, one supervisor for each bound device"]
```

`TERM` is blocked first, so a `TERM` that arrives before the devices are known stays pending until the task `shutdown::watch` takes it. The root devices are added in this order, so that earlier ones keep their IDs:

1. `boot-framebuffer`, when the startup handle and the header flag say that a framebuffer exists, unless the header names a PCI function for it and an MCFG entry covers that function. A function that no MCFG entry covers gets this device at once. [The boot framebuffer](boot-framebuffer.md) describes the covered case.
2. One `pci-host-<segment>` for each MCFG entry whose first bus is not after its last. An entry for which the kernel refuses the `MMIO` resource is logged and gets no device.
3. `acpi`, when the header names an ACPI root table.
4. `basic-render`, always.

[Devices and binding](devices.md#root-devices) lists their hardware IDs, properties and resources. After this the device manager binds drivers, and a bound root device with no driver process starts as soon as its supervisor task runs. Without a connection to the broker, a driver cannot start, because its permissions cannot be registered. Without a connection to the registrar, nothing that a driver publishes is registered.

### Tasks

| Task | Runs |
|---|---|
| `shutdown::watch` | From start until `TERM` is taken, and then until the process exits. |
| `cache::boot_disk_deadline` | Sleeps `BOOT_DISK_WAIT` (30 s), then lets the choice of the root partition expire. |
| `removal::serve` | The loop on `Provider.Connect`. It ends with the process. Without a `Provider` handle it does not run, and the device manager logs "no provider, so no removal service". |
| `supervise::supervise` | One for each device with a driver, until the driver is not started again. |
| `serve::serve` | One for each running driver: the `DeviceManager` channel, which starts one more task for each request. |
| Request tasks | One for each `Removal.Eject`, `Volumes.Eject` and `Volumes.Mount`, so that `List` is answered while one waits. |

## Implementation

| Module | Holds |
|---|---|
| `main` | The start-up, the platform information, the root devices and the `Manager`. |
| `acpi` | Reading the RSDP, the XSDT or RSDT and the tables MCFG, HPET and MADT from physical memory. |
| `devices` | `Device` and `Devices`: the tree, the kept children, the binding. |
| `drivers` | Reading the driver manifests from a folder. |
| `start` | `Starter`: the registration of a driver's permissions, the spawn, `Start`, the resources, the priority and the kill. |
| `supervise` | `Manager`, the supervisor of a device, removal, reconnecting, and the take-over of the boot framebuffer. |
| `serve` | The `DeviceManager` server: `AddDevice`, `RemoveDevice`, `PublishService`, `RequestResource`, `RequestReset`, `GetKeptChild`. |
| `publish`, `names` | Registering services, service IDs, device names, aliases, and `Devices`. |
| `cache`, `boot_display` | The root partition, the `cache` property and the profiles; who has the boot framebuffer. |
| `removal`, `root`, `shutdown`, `volumes` | The `Provider` loop with `Removal`, `RootDrivers`, the shutdown, and `Volumes`. |

All state is in `Rc`, `Cell` and `RefCell` shared by tasks of one thread. A `RefCell` is borrowed only for a step that does not wait. A task that waits for a driver, the broker or the registrar holds no borrow.

## Invariants

- A device ID is given once and never reused in a boot.
- A driver is started only for a device that has a driver bound, and a process ID is held only while its driver runs.
- A driver adds, removes and publishes only on behalf of its own device: the device ID of a `DeviceManager` channel is fixed when it is made.
- A device that is being removed is not started again: a driver that is spawned for it meanwhile is killed at once. A device whose driver an eject stopped is not started again until a mount asks for it.
- A hardware ID that a driver gives has the form of one, and no driver can set the property `boot_esp`.
- The registered instances of a driver's services are unregistered when its `DeviceManager` channel closes.
- The ACPI device and its driver survive the removal at shutdown.

Deliberately absent: a limit on the number of devices, resources or services that drivers add, a time limit on `Driver.Start`, a health check of a running driver, a re-read of the driver manifests of the boot image, a re-read of the root's manifests, a way to unbind or replace a driver other than the take-over of a fallback driver, a check that sibling devices have different names, and a way for any process but the driver of a device's parent to add a device. `Removal.Eject` and `Volumes.Eject` are the only ways for other processes to remove devices.

## Failure modes

The exact state after each call is in the error tables of the [reference](reference.md#operations) and of [The driver channel](driver-channel.md#operations).

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The device manager does not start | No executor, no startup transfer, or no root resource | Exit code -1. Nothing starts a driver. | The next boot. |
| No platform information | The handle is missing, or its header is not version 1 | No command line, no memory map, no framebuffer, no ACPI device and no PCI host bridge. DMA counts as not isolated. | None. |
| A driver manifest is left out | It cannot be read, is larger than the YAML limit, or does not parse | An error line for each, and the driver is never bound. | Correct the manifest and restart. |
| No broker | The connection at start was refused | Every driver start fails with "there is no permission broker". `Eject` and `Mount` reply `ACCESS_DENIED`. | The next boot. |
| No registrar | The connection at start was refused | `PublishService` replies `BAD_STATE`, and `Unregister` is skipped. | The next boot. |
| A driver does not start, ends, or declines its device | The causes are in [Supervising drivers](supervision.md#failure-modes) | The device keeps its driver, restarts it, or fails | As that page says |
| The root partition is not chosen | See [The root partition and storage profiles](storage.md#failure-modes) | The partition drivers that waited start, and no partition is the root | As that page says |
| A shutdown is slow | See [Removing devices and shutting down](shutdown.md#failure-modes) | The service manager may end the device manager before it prepares the ACPI server | As that page says |

## Security considerations

- The permissions of the protocols are checked when the client connects, by the directory, and the device manager does not check them again. `RootDrivers` has no permission in the manifest and is guarded by the caller's app ID in the code.
- The channel of a driver is private: the driver holds the only client end. The device ID of that channel fixes what the driver may do. It adds devices only below its own device, removes only its own children, and publishes only the classes of [the class table](publishing.md#the-classes). An installed driver publishes only `gpu`.
- A driver may ask for resources of the kinds `MMIO`, `IOPORT`, `IRQ`, `MSI` and `BTI` only when its manifest needs `bus`. [What a driver may map](devices.md#what-a-driver-may-map) says which memory it may reach.
- A driver cannot give a device the property `boot_esp`, and a hardware ID that it gives must have the form of one. The device manager does not take a hardware ID as proof of identity: whether a device has the boot framebuffer follows from where the device is in the tree.
- The permissions of a driver are registered for its own app ID from its manifest, at each start. An installed driver does not start while it needs DMA and no IOMMU isolates DMA.
- A holder of `user.volumes.access` can list removable disks and eject them. `Volumes.Eject` and `Volumes.Mount` ask the broker at the call, so the answer may come from a user.
- The service manager is the only process that can give the root file system's drivers, once.

## Considerations

**The root devices are added in a fixed order.** The code comments give the reason: the ACPI device comes after the host bridges, and `basic-render` after the ACPI device, so that the devices before them keep their IDs whatever the machine has.

**The framebuffer's owner follows the tree and not the hardware IDs.** The code comment says that a driver may give any device it adds `display:` and `platform:` IDs, so they prove nothing.

**Each request of a driver runs as a task of its own.** The code comment gives the reason: a request that waits does not hold up the others.

**The take-overs of fallback drivers run as tasks of their own.** The code comment gives the reason: the reply to `RootAvailable` then does not wait for the fallback drivers to stop.
