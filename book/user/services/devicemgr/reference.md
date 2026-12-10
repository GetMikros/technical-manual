---
title: The device manager reference
description: The operations of the interfaces that the device manager serves to other processes, their types, and its limits and constants of time, count and size.
---

## Overview

The device manager serves five interfaces to other processes through the service directory, and `mikros.driver.DeviceManager` to each driver on its own channel. This page has the cards of five of them: `mikros.driver.Removal`, `Shutdown`, `RootDrivers`, `Devices` and `Volumes`. The cards of `DeviceManager` are in [The driver channel](driver-channel.md#operations). The names under which a client connects, and who may, are in [the device manager](index.md#the-protocols-it-serves).

The ordinal of an operation is the number after `@` in its MIDL file. `Removal`, `RootDrivers` and `Volumes` return a value of `mikros.base.Status`, and `Shutdown` and `Devices` have no error clause. A message that does not decode closes the channel, as [MIDL](../../midl/index.md) describes. The row `Access` of a card gives the check that the code makes and the entry of the policy file. How the device manager works is in [The device manager](index.md).

## Operations

### `Removal.List`

```text
List() -> (disks: vector<RemovableDisk, 32>)
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | None. |
| Access | The permission `user.volumes.access`, which [the service directory](../../servicemgr/directory.md#the-permission-check) checks when the client connects. The device manager makes no check of its own. Policy file: `permission:user.volumes.access`. |
| Blocks | No. |
| Effects | Nothing changes. `disks` has the first 32, in the order the devices were added, of the devices that have the hardware ID `storage:disk` and the property `removable` with the value `true` and are not being removed. A disk without a `serial` property has an empty `serial`. |

The method has no error. A `serial` or a `name` of more than 64 bytes cannot be encoded, and the call then stays unanswered.

### `Removal.Eject`

```text
Eject(id: u64) -> () error Status
```

Ordinal 2.

| Field | Value |
|---|---|
| Parameters | The ID of a removable disk. |
| Access | As `List`. Policy file: `permission:user.volumes.access`. |
| Blocks | Until every device below the disk is removed. Each driver gets up to 60 s after `Stop`, one driver at a time. Other requests of the connection are served meanwhile. |
| Effects | Every child of the disk is removed with the devices below it, as [Removing devices and shutting down](shutdown.md#removing-a-device) describes. The disk and its driver stay. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_FOUND` | No device has the ID, or it is being removed, or it is not a removable disk. | Nothing changed. |

### `Shutdown.SetKind`

```text
SetKind(kind: ShutdownKind) -> ()
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | `kind` is `POWER_OFF` 1 or `RESTART` 2. |
| Access | The permission `admin.power.control`, which [the service directory](../../servicemgr/directory.md#the-permission-check) asks the broker for with `Request` when the client connects, as it does for every `admin` permission, so a user or administrator may be asked. Policy file: `permission:admin.power.control`. |
| Blocks | No. |
| Effects | The device manager records whether `kind` is `POWER_OFF`: any other value, an unknown one included, records a restart. The ACPI server's preparation reads it at shutdown. |

The method has no error and always replies.

### `RootDrivers.RootAvailable`

```text
RootAvailable(usr: client_end<Node>, drivers: client_end<Node>) -> () error Status
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | `usr` is a connection to the root's `/system`. The device manager does not use it and closes it. `drivers` is a connection to the root's `/system/drivers`. |
| Access | The connection is accepted only when its identity has the app ID `system.servicemgr`. Another caller's connection is closed, after the directory has replied `OK` to its `Connect`, so the caller sees its channel close at its first call. The manifest names no permission for this protocol. Policy file: `data-dependent`, `removal::serve`. |
| Blocks | While the manifests of `drivers` are read and the drivers are bound. It does not wait for a fallback driver to stop. |
| Effects | The first call reads the root's driver manifests, adds those whose names are new, binds them to the devices without a driver, starts a supervisor for each device that got one, and starts a take-over for each device that runs a fallback driver and now has a normal one, as [Devices and binding](devices.md#binding-a-driver) and [Supervising drivers](supervision.md#taking-over-a-device) describe. |

| Error | Returned when | State after |
|---|---|---|
| `BAD_STATE` | Any call after the first, on any connection. The flag is set when the first call arrives, before it reads. | Nothing changed. The handles of the call are closed. |

### `Devices.List`

```text
List(class: string<32>?, after: string<64>?) -> (entries: vector<DeviceEntry, 64>, more: bool)
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | `class` limits the list to one class. `after` is the text `<class>/<name>` of the last entry of the previous page. |
| Access | None: any process may connect. Policy file: `public`. |
| Blocks | No. |
| Effects | Nothing changes. `entries` has the named devices, as [Published services and device names](publishing.md#listing-the-named-devices) describes, at most 64, with `more` true when the table has others after them. |

The method has no error. A `DeviceEntry` has `class` and `name` of at most 32 bytes and `description` of at most 128.

### `Volumes.List`

```text
List(after: string<64>) -> (volumes: vector<Volume, 64>) error Status
```

Ordinal 1. A client connects to the protocol `device.volumes`.

| Field | Value |
|---|---|
| Parameters | `after` is a volume ID, or the empty text for the first page. |
| Access | None. Policy file: `public`. |
| Blocks | No. |
| Effects | Nothing changes, except that records of volumes that are gone are dropped. `volumes` has the volumes whose ID is after `after` in byte order, in order, at most 64, as [Volumes and removable disks](volumes.md#listing) says. A `Volume` has `id`, `mounted`, `hidden` and `removable`. |

The method always replies `OK`. A volume ID of more than 64 bytes cannot be encoded, and the call then stays unanswered.

### `Volumes.Eject`

```text
Eject(id: string<64>) -> () error Status
```

Ordinal 2.

| Field | Value |
|---|---|
| Parameters | A volume ID, in lowercase. |
| Access | The device manager asks the broker with `Request` at the call, for the identity of the connection, for `user.volumes.access`, with the reason `<app ID> wants user.volumes.access`, and only the decision `ALLOWED` passes. The directory checks nothing at `Connect`, because the manifest names no permission for `device.volumes`. Policy file: `permission:user.volumes.access`. |
| Blocks | While the broker answers, which may be a user, and while the drivers stop, up to 60 s for each driver. Other requests of the connection are served meanwhile. |
| Effects | Unregisters the instance `volume-<id>`, and stops the volume's driver, or for a volume on a removable disk removes the devices below the disk's server and stops that driver, as [Volumes and removable disks](volumes.md#ejecting-a-volume) describes. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_FOUND` | No volume and no record has the ID. | Nothing changed. |
| `ACCESS_DENIED` | The broker's decision is not `ALLOWED`, the call fails, or there is no broker. | Nothing changed. |
| `BAD_STATE` | The volume is not in the device list now, as for a record of an ejected one, or its instance is not registered. | Nothing changed. |

### `Volumes.Mount`

```text
Mount(id: string<64>) -> () error Status
```

Ordinal 3.

| Field | Value |
|---|---|
| Parameters | A volume ID, in lowercase. |
| Access | As `Eject`, with the permission `admin.volumes.mount`. Policy file: `permission:admin.volumes.mount`. |
| Blocks | While the broker answers, and for a record of an ejected volume while its device is added again, up to 10 s, looking every 100 ms. |
| Effects | Remembers the request, and registers the instance `volume-<id>` of a running driver, or starts a stopped driver again, or starts the driver of the disk's server again, as [Volumes and removable disks](volumes.md#mounting) describes. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_FOUND` | No volume and no record has the ID. | Nothing changed. |
| `BAD_STATE` | The instance is registered already. This comes before the permission. Also, for a running driver, the device manager has no registrar. | Nothing changed, except that a mount request is remembered in the second case. |
| `ACCESS_DENIED` | The broker's decision is not `ALLOWED`, the call fails, or there is no broker. | Nothing changed. |
| `NO_RESOURCES` | A duplicate of the driver's provider cannot be made. | The request is remembered. |
| The status of `Registrar.Register` | The registration of `volume-<id>` failed, or `PEER_CLOSED` when the call failed in the channel. | The request is remembered. |
| `TIMED_OUT` | A record's device did not come back within 10 s. | The driver of the server was started, and the record stays. |

## Types

### Types of the interfaces

| Type | Fields |
|---|---|
| `RemovableDisk` | `id` `u64`, `name` `string<64>`, `serial` `string<64>`. |
| `ShutdownKind` | A flexible enumeration of `u32`: `POWER_OFF` 1, `RESTART` 2. |
| `DeviceEntry` | `class` `string<32>`, `name` `string<32>`, `description` `string<128>`. |
| `Volume` | `id` `string<64>`, `mounted` `bool`, `hidden` `bool`, `removable` `bool`. |

### Limits and constants

| Name | Value | Meaning |
|---|---|---|
| `stop_timeout` of the manifest | 600 s | The time the service manager waits after `TERM` before `KILL`. |
| `RESTARTS_MAX`, `WINDOW` | 5, 60 s | The restarts of a driver within the window. |
| `STOP_LIMIT` | 5 s | The wait for `Stop` of an ordinary removal. |
| `EJECT_STOP_LIMIT` | 60 s | The wait for `Stop` in an eject and in the shutdown. |
| `READD_LIMIT` | 10 s | How long a restarted driver has to add its kept children again. |
| `PREPARE_LIMIT` | 60 s | The wait for `PrepareShutdown`. |
| `POLL` of the shutdown | 100 ms | How often the device manager looks for `TERM`. |
| `BOOT_DISK_WAIT` | 30 s | The wait for the boot disk, from the start of the device manager. |
| `MOUNT_LIMIT`, volumes `POLL` | 10 s, 100 ms | The wait of a mount of a record, and its step. |
| `FIRMWARE_RANGES_MAX` | 48 | The firmware memory ranges given to the ACPI server. |
| `PAGE` of `Devices.List` | 64 | The entries of one reply. |
| `DESCRIPTION_MAX` | 128 bytes | The description of a named device. |
| Removable disks of `Removal.List` | 32 | The disks of one reply, with no way to ask for more. |
| `LIST_MAX` of `Volumes.List` | 64 | The volumes of one reply. |
| `PRIORITY_FIRST`, `PRIORITY_LAST` | 17, 31 | The priorities that a driver's manifest may ask beyond 16. The device manager's `PRIORITY` resource covers 15 values from 17. |
| `PROFILES_MAX` | 65536 bytes | The most of `profiles.yaml` that is read. |
| YAML limit of a driver manifest | 16 MiB | The most that a `driver.yaml` has, from `mikros_yaml::SIZE_MAX`. |
| `CMDLINE_MAX` | 4096 bytes | The most of the command line that is read. |
| `INFO_HEADER_SIZE` | `0x68` bytes | The platform information's header. |
| `BUS_SIZE` | 1 MiB | The configuration space of one PCI bus in an ECAM range. |

The bounds of the fields of a device and of a published service are in [The driver channel](driver-channel.md#limits-of-the-interface).

### Files

| Path | Use |
|---|---|
| `/system/drivers/<folder>/driver.yaml` | The driver manifests, read at start from the namespace entry and, once, from the root file system through `RootAvailable`. |
| `config/storage/profiles.yaml` of the root file system | The storage profiles, read as [the storage page](storage.md#the-cache-property) says. |

The device manager keeps no file of its own.
