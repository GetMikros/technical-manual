---
title: Published services and device names
description: How the device manager registers the services that drivers publish as instances in the service directory, the IDs and names it gives them, the aliases of a file system, and the list of named devices.
---

## Overview

A driver offers a service by publishing a `Provider` channel and a class. The device manager registers that provider with the service manager's registrar as instances of the protocol `device.<class>`, so that a client reaches the driver through the directory with an instance name. One publication gives an instance under a number, one under a device name such as `storage0`, and for a file system partition more under the names of the partition. The device manager also serves `mikros.driver.Devices`, which lists the named instances.

It registers as a privileged caller of the [registrar](../../servicemgr/directory.md#registering-instances) and keeps what each start of a driver registered, to remove it when the driver ends. [The driver channel](driver-channel.md#devicemanagerpublishservice) has the card of `PublishService`, [The root partition and storage profiles](storage.md) the choice of the root partition, and [Volumes and removable disks](volumes.md) what the `volume-` names mean.

## Model

### The classes

The device manager accepts these classes. The protocol is `device.<class>`, and a client of any instance needs the permission, which the directory checks at `Connect` as [the permission check](../../servicemgr/directory.md#the-permission-check) describes.

| Class | Permission of a client |
|---|---|
| `gpu` | `default.gpu.use` |
| `input` | `system.input.control` |
| `acpi` | `system.devices.manage` |
| `storage` | `system.raw_storage.use` |
| `filesystem` | `system.filesystems.mount` |
| `rtc` | `admin.time.set` |
| `hid` | `user.raw_hid.use` |
| `subvolumes` | `system.subvolumes.manage` |

A driver that is an installed one may publish `gpu` only. A class that is not in the table is refused.

### Service IDs and instance names

A service ID is a number from 1, given to a triple of device, class and `nth`, where `nth` counts the services of that class that this start of the driver published before. The IDs come from one counter for all classes and devices, and the same triple gets the same ID again in this boot, so a restarted driver gets the IDs it had. The instance name is the ID in decimal. A `subvolumes` service is named by the ID of the last `filesystem` service that the same start of the driver published, and not by its own ID, so that the file system and its subvolumes share an instance name. The reply of `PublishService` is the service's own ID in both cases.

### Device names

A device name is the class followed by a number: `storage0`, `storage1`, `gpu0`. The number is the smallest that no device of the class has had in this boot, counted from 0, and the same triple of device, class and `nth` keeps its name for the boot. The device manager registers the same provider again under the name, as another instance of `device.<class>`, and records the name in a table of the names now registered.

### Aliases of a file system

For a `filesystem` service of a device that has the property `partition_guid`, the device manager registers more instances of `device.filesystem`, each from a duplicate of the provider. The GUID is in lowercase.

| Instance | Registered when |
|---|---|
| `partuuid-<guid>` | Always, for a partition. |
| `root` | The device is the root partition that was chosen. |
| `esp` | The device is the boot's EFI system partition. |
| `volume-<guid>` | The device is not the root partition, and either it is not the boot's EFI system partition and has no property `no_automount` with the value `true`, or a mount asked for this volume. |

A `subvolumes` service gets the aliases that start with `partuuid-` and `root`, as instances of `device.subvolumes`. A file system without the property gets no alias. [The storage page](storage.md#the-boot-disk-and-the-partitions-it-has) decides which device is the root partition and the EFI system partition.

## Behavior

### Registering a service

`publish` checks, in this order, the class, that an installed driver publishes `gpu` only, that a registrar exists, and for `subvolumes` that a `filesystem` service came first in this start, and fails with the statuses of [the card](driver-channel.md#devicemanagerpublishservice). Then it counts the service, takes its ID and its device name, and makes a duplicate of the provider for the name and for each alias. For a `filesystem` service it keeps one more duplicate with the volumes, so that a mount can register `volume-<guid>` later. The registrations go in this order, each a call to `Registrar.Register` with the protocol, the instance, the permission of the class, and a provider.

1. The service ID. A failure ends the publication with the registrar's status, or `PEER_CLOSED` when the call fails.
2. The device name. A failure is logged: "naming {protocol} {name} for device {id} failed". The name is recorded only when it succeeds.
3. Each alias, in the order of the table. A failure is logged: "publishing {protocol} {alias} for device {id} failed". A `volume-` alias that succeeds is noted as mounted.

Each success is logged, as "published {protocol} {instance} for device {id}" or "named ... " for the device name, and kept in the list of this start of the driver. When a `filesystem` service of the root partition was published, the device manager starts a task that connects to it by its service ID and reads the storage profiles, as [the storage page](storage.md#the-cache-property) describes.

```mermaid
flowchart TD
    A["PublishService(class, provider)"] --> B{"Known class, allowed for this driver, registrar present?"}
    B -- "no" --> X1["INVALID_ARGS, ACCESS_DENIED or BAD_STATE"]
    B --> C["Count, ID and device name are used up; copies of the provider are made"]
    C -- "a copy fails" --> X2["NO_RESOURCES"]
    C --> D["Register the service ID"]
    D -- "fails" --> X3["The registrar's status, or PEER_CLOSED"]
    D --> E["Register the device name, then each alias; a failure is logged"]
    E --> F["Reply with the service ID"]
```

### Unregistering

When the `DeviceManager` channel of a driver closes, the device manager unregisters every instance that this start of the driver registered, one at a time, with `Registrar.Unregister`, and removes the device names from the table of named devices. A registration that finishes after the channel closed is unregistered at once. An instance that the service manager removed already, because its provider closed, counts as unregistered: "unregistered {protocol} {instance}". Any other failure is logged as "unregistering {protocol} {instance} failed". The supervisor starts the driver again only after this, so the registrations of the new start find the same IDs and names free.

The IDs and names stay used. A restarted driver that publishes again gets the same IDs and the same device names.

### Listing the named devices

`mikros.driver.Devices` serves `List(class, after)`. It reads the table of the names registered now, which a successful registration of a device name enters and an unregistration removes. The entries are sorted by class, and by name within a class. A page has the entries after the text `<class>/<name>` of `after`, in byte order, or from the start when `after` is absent, limited to `class` when it is given, at most 64 of them, and `more` says whether the table has others after the page. The description of an entry is the property `description` of its device, or when the device has none, its name and its first hardware ID with a space between, or its name alone when it has no hardware ID, and the empty text when the device is gone. It is cut to 128 bytes at a character boundary.

## Implementation

`ServiceIds` is a map from the triple to the ID and the next ID. `Names` has three tables: the name given to each triple, the next number of each class, and the names registered now, with their devices. `Published` is made for each start of a driver, with the counts per class, the list of registered instances, the ID of the last `filesystem` service, and a flag that says the driver ended. The tables are `RefCell`s in the `Manager`, and none is borrowed across a call to the registrar.

## Invariants

- Every instance that a start of a driver registered is passed to `Unregister` when its channel closes, or at once when it was registered after that.
- A service ID and a device name are used by one triple only, for the boot.
- The device names in the table of named devices are registered now.
- A `subvolumes` service never comes before a `filesystem` service of the same start.

Deliberately absent: a check that a driver publishes a class only once, a limit on how many services a driver publishes, and a name for an instance of a class that is not in the table.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| No registrar | The connection at start failed | `PublishService` replies `BAD_STATE`. Nothing is registered or unregistered. | The next boot. |
| The registrar refuses the service ID | The instance exists, the broker does not know the permission or cannot be asked, or the call fails | The publication ends with the status. The count, ID and name are used up, so the next service of the class gets later ones. | None. |
| The device name or an alias fails | The instance exists already | A line in the log. The service is reachable by its ID only. | None. |
| The driver ends while it publishes | Its channel closed before the registrations finished | The instances that are registered after that are unregistered at once. | None needed. |

## Security considerations

- The permission of a client is that of the class, whatever the instance. The directory checks it at `Connect`, so a client that connects holds it, and a driver cannot register a class with a weaker permission.
- The registrar's own checks do not apply to the device manager, which holds `system.services.create`: the table above is the whole policy for what a driver may publish.
- `Devices.List` is open to every process, and shows the class, the name and a description of each named device. The description comes from a property that the driver of the device gave.
