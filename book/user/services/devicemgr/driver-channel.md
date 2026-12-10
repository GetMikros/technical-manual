---
title: The driver channel
description: The mikros.driver.DeviceManager protocol that the device manager serves to each running driver, with a card for each method, and the calls that the device manager makes on the driver's own channel.
---

## Overview

Each running driver has two channels with the device manager. The `Driver` channel is the driver's, and the device manager is its client: it calls `Start`, `Stop` and the calls for children. The `DeviceManager` channel is the device manager's, and the driver is its client: it adds and removes devices, publishes services, asks for resources, and asks to be reset. This page has the cards of the six methods of `DeviceManager` and lists the calls on `Driver`. It does not describe what a driver does with them.

The device manager makes the `DeviceManager` channel for each start of a driver, gives the client end in `Start`, and serves the server end until the driver closes it. The device it serves for is fixed by the channel: every method acts for that device, called the caller here. [Supervising drivers](supervision.md) starts the channel, [Devices and binding](devices.md) describes the devices, and [Published services and device names](publishing.md) what a publication does.

## Model

### One channel for each start

`serve` runs from the moment before `Start` is called until the channel closes: a driver that ends closes it, and so does a driver that drops its end. Each request is a task of its own, so a request that waits does not hold up the others, and a driver's requests may run at the same time. When the channel closes, the device manager unregisters the services that this start of the driver published, then the instance that a mount registered for it, and then lets the supervisor go on, as [Supervising drivers](supervision.md#waiting-for-the-end) says. A message that does not decode closes the channel, as [MIDL](../../midl/index.md) describes.

The policy file names `public` for every method, because the channel is private: the only access check is that the driver holds the end.

### Limits of the interface

| Item | Limit |
|---|---|
| Device name | 64 bytes. |
| Hardware IDs of a device | 16, each of 128 bytes. |
| Properties of a device | 32, each with a key of 64 bytes and a value of 256 bytes. |
| Resources in `AddDevice` and in `Start` | 16 each. |
| Class of a published service | 32 bytes. |

A hardware ID has the form that `is_hardware_id` checks: lowercase ASCII letters, digits, `:`, `-` and `_`, with at least one of them before the first `:`.

## Operations

### `DeviceManager.AddDevice`

```text
AddDevice(name: string<64>, hardware_ids: vector<string<128>, 16>, properties: vector<Property, 32>, resources: vector<handle<Resource>, 16>) -> (id: u64) error Status
```

Ordinal 1.

| Field | Value |
|---|---|
| Parameters | `name`, the hardware IDs, the properties and the resources of a new device below the caller. A `Property` has a `key` and a `value`. |
| Access | None beyond the channel. The new device's parent is the caller. Policy file: `public`. |
| Blocks | While the storage profiles are read, for a device with the hardware ID `storage:disk` or `storage:partition`: one read of `config/storage/profiles.yaml` of the root file system. |
| Effects | A new device with the next ID is added, A disk or a partition gets the property `cache`, and the boot's EFI system partition the property `boot_esp`, as [the storage page](storage.md#the-cache-property) describes. The function of the boot framebuffer gets an extra hardware ID and properties, as [The boot framebuffer](boot-framebuffer.md#giving-the-framebuffer-to-a-device) says. A driver is bound to the device when one matches. The reply goes first, and then the driver of the new device is started, by a new supervisor, or waits for the choice of the root partition when the device is a candidate for it. |

A device that the caller's earlier start added, and that is kept for it, is given back instead: when a kept child of the caller has the same name and the same hardware IDs, as the extra one included, the reply is its ID, and the new request's properties and resources are dropped. The child's driver is reconnected after the reply, as [Supervising drivers](supervision.md#children-of-a-restarted-driver) says.

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | A hardware ID does not have the form of one. This is checked first. | Nothing added. |
| `INVALID_ARGS` | A property has the key `boot_esp`, whatever its value. | Nothing added. |
| No reply | The caller's device was removed while the profiles were read. The driver is ending. | Nothing added, and the call stays unanswered. |

The method has no other error. A name that is a duplicate of a sibling's is accepted.

### `DeviceManager.RemoveDevice`

```text
RemoveDevice(id: u64) -> () error Status
```

Ordinal 2.

| Field | Value |
|---|---|
| Parameters | The ID of a device. |
| Access | The device must be a child of the caller. Policy file: `public`. |
| Blocks | Until the device and the devices below it are gone. Each driver gets 5 s after `Stop` before it is killed, and the removals run one after the other. |
| Effects | The removal of [Removing devices and shutting down](shutdown.md#removing-a-device): the devices below it, deepest first, then the device. Its driver is stopped and not started again. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_FOUND` | No device has the ID. | Nothing changed. |
| `ACCESS_DENIED` | The device has another parent than the caller, or no parent. The caller's own ID gives this too. | Nothing changed. |

### `DeviceManager.PublishService`

```text
PublishService(class: string<32>, provider: client_end<Provider>) -> (id: u64) error Status
```

Ordinal 3.

| Field | Value |
|---|---|
| Parameters | `class` is one of the eight classes of [the class table](publishing.md#the-classes). `provider` is the `Provider` channel that receives the connections to the service. |
| Access | None beyond the channel, and the rules of the table: an installed driver may publish `gpu` only. A client of the published service needs the permission of its class, which the directory checks. Policy file: `public`. |
| Blocks | While the service manager answers each registration: one for the service ID, one for the device name and one for each alias. |
| Effects | The provider is registered as instances of `device.<class>`, under the service ID, the device name and, for a file system, its aliases, as [Published services and device names](publishing.md#registering-a-service) describes. A file system of the root partition is connected to by the device manager to read the storage profiles. The reply is the service ID. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `class` is not one of the eight classes. | Nothing registered. `provider` is closed. |
| `ACCESS_DENIED` | The driver is an installed one and `class` is not `gpu`. | As above. |
| `BAD_STATE` | The device manager has no connection to the registrar, or `class` is `subvolumes` and the driver has not published a `filesystem` service in this start. | As above. |
| `NO_RESOURCES` | A duplicate of the provider cannot be made. | Nothing registered. The count of the class, the service ID and the device name of this publication are used up. |
| The status of `Registrar.Register` | The first registration, under the service ID, failed. The statuses are those of [the registrar's card](../../servicemgr/reference.md#registrarregister). | Nothing registered. The count, the service ID and the device name are used up as above, and a `filesystem` service keeps its provider's copy for mounts. |
| `PEER_CLOSED` | The call to the registrar failed in the channel. | As the row above. |

The checks run in this order. A failed registration of the device name or of an alias is logged and is not an error: the reply is the service ID.

### `DeviceManager.RequestResource`

```text
RequestResource(kind: u32, base: u64, size: u64, shared: bool) -> (resource: handle<Resource>) error Status
```

Ordinal 4.

| Field | Value |
|---|---|
| Parameters | `kind` is a resource kind: `MMIO` 1, `IOPORT` 2, `IRQ` 3, `MSI` 6 or `BTI` 8. `base` and `size` are the range. `shared` makes the resource `SHARED`, which conflicts with another resource of its kind only when that one is not `SHARED`. |
| Access | The caller's driver lists `bus` in `needs`. Policy file: `public`. |
| Blocks | No. |
| Effects | A new resource of the kind and range, a child of the root resource, goes to the driver. |

| Error | Returned when | State after |
|---|---|---|
| `BAD_STATE` | The caller's device is gone, has no bound driver, or its driver is not in the list. | Nothing made. |
| `ACCESS_DENIED` | The driver does not list `bus`. | As above. |
| `INVALID_ARGS` | `kind` is not one of the five. | As above. |
| `ACCESS_DENIED` | `kind` is `MMIO` and the range is refused by [the memory check](devices.md#what-a-driver-may-map). | As above. |
| `ACCESS_DENIED` | `kind` is `BTI`, and the caller's device is not a PCI host bridge or lacks the properties of one, or the driver does not list `dma`, or the range is not inside the requester IDs of the bridge's buses. | As above. |
| The status of `resource_create` | The kernel refuses the resource: a range that it keeps for itself, a conflict with another resource, or a lack of memory, as [Devices](../../../kernel/devices/index.md#resources) describes. | As above. |

The requester IDs of a bridge run from `segment * 65536 + bus_start * 256`, for `(bus_end - bus_start + 1) * 256` values. The ranges of `IOPORT`, `IRQ` and `MSI` are not checked by the device manager, and the kernel decides.

### `DeviceManager.GetKeptChild`

```text
GetKeptChild(name: string<64>) -> (device: DeviceDescription) error Status
```

Ordinal 5.

| Field | Value |
|---|---|
| Parameters | The name of a child. |
| Access | Children of the caller only. Policy file: `public`. |
| Blocks | No. |
| Effects | Nothing changes. `device` has the ID, the name, the hardware IDs and the properties of the first child of the caller with that name that is kept for a restarted driver and has not been added again. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_FOUND` | The caller has no such kept child. | Nothing changed. |

### `DeviceManager.RequestReset`

```text
RequestReset() -> () error Status
```

Ordinal 9. The ordinals 6 to 8 are not used.

| Field | Value |
|---|---|
| Parameters | None. |
| Access | None beyond the channel. Policy file: `public`. |
| Blocks | While the parent's driver replies to `ResetChild`, with no limit. |
| Effects | The device manager calls `ResetChild` for the caller's ID on the parent's driver and returns its result. The caller keeps running, and its device keeps its children. The line is "the driver of device {id} asked for its reset". |

| Error | Returned when | State after |
|---|---|---|
| `NOT_SUPPORTED` | The caller's device has no parent. | Nothing changed. |
| `BAD_STATE` | The parent has no running driver. | Nothing changed. |
| The status of `ResetChild` | The parent's driver returned an error. | As the parent's driver leaves it. |
| `PEER_CLOSED` | The call to the parent's driver failed in the channel. | As above. |

## The calls on the driver's channel

The device manager is the client of these methods of `mikros.driver.Driver`. They are the driver's to answer, and this page says only when the device manager calls them and what it does with the result.

| Method | Ordinal | Called | Result |
|---|---|---|---|
| `Start(device, resources, bus, manager)` | 1 | On each start of the driver, with no time limit | An error declines the device. A closed channel counts as an end. |
| `Stop()` | 2 | On a removal, an eject, a take-over and the shutdown | The reply or the limit of time ends the wait, and the driver is killed in any case. |
| `ResetChild(device)` | 3 | On the parent's driver, before a restart of a child, and for `RequestReset` | `NOT_SUPPORTED` is accepted at a restart. Any other error fails the child. |
| `ConnectChild(device, bus, dma)` | 4 | On the parent's driver, before the start of a child and when a kept child is added again | An error fails the start, or the reconnection. |
| `Reconnect(bus)` | 5 | On a child's driver that the parent's restarted driver added again | An error kills the child's driver. |
| `PrepareShutdown(power_off, firmware_memory)` | 6 | On the driver of the ACPI device, at shutdown, with a limit of 60 s | The result is logged, and the shutdown goes on. |

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The channel closes | The driver ends or drops its end | The services it published are unregistered, and its supervisor continues. | As [Supervising drivers](supervision.md#restarts) says. |
| A request outlives its driver | The driver ended while `RemoveDevice`, `PublishService` or `RequestReset` waited | The task finishes and its reply is dropped. A publication registers its instances and unregisters them at once, because the driver ended. | None. |
| A publication fails midway | The registrar refuses the service ID's instance, or the provider cannot be duplicated | The count, service ID and device name stay used, so the next publication of that class gets later ones. | None. |
| The driver asks for more than it may | A resource it has no right to, or a class it may not publish | An error, and nothing changes. | Fix the manifest. |

## Security considerations

- A driver can add devices only below its own device, remove only its own children, and ask `ResetChild` only for itself. It cannot remove its own device or another driver's.
- A driver publishes service classes with a permission that its clients need, and an installed driver publishes `gpu` only. The device manager registers under its own identity, which holds `system.services.create`, so the registrar does not check the driver.
- The memory that a driver may request is limited as [What a driver may map](devices.md#what-a-driver-may-map) says. The ranges of `IOPORT`, `IRQ` and `MSI` that a driver asks for are decided by the kernel alone.
- A driver cannot give a device the property `boot_esp`, and every hardware ID that it gives has the form of one. Nothing else about a name, a hardware ID or a property is checked: a driver may give any name and any `platform:` or `display:` ID.
