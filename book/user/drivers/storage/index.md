---
title: Storage drivers
description: The AHCI, NVMe, virtio block and USB storage drivers publish disks, and the partition driver publishes their partitions, all serving the same Block protocol.
---

## Overview

Five drivers make storage. Four of them drive a controller and publish a disk device with the hardware ID `storage:disk` for each disk: the [AHCI driver](ahci/index.md) for SATA, the [NVMe driver](nvme/index.md), the [virtio block driver](virtioblk/index.md) and the [USB storage driver](usbstorage/index.md). The [partition driver](partition/index.md) binds to each of these disks and publishes the partitions of its table, with the type of the table and the file system that its first bytes show. The file system drivers bind to those partitions.

All of them serve `mikros.storage.Block` on the channel that `ConnectChild` gives, and a raw access service of the class `storage`, with the code on [Shared driver code](../shared.md), which describes the protocol.

## Model

| Driver | Binds to | Publishes |
|---|---|---|
| AHCI | A SATA host controller | `disk-<port>` |
| NVMe | An NVM Express controller | `disk-<nsid>` |
| Virtio block | A virtio-blk device | `disk-0` |
| USB storage | A mass storage interface | `disk-<lun>` |
| Partition | `storage:disk` | `part-<n>` |

A disk device's properties are `serial`, `removable` and, for AHCI (`sata-<port>`) and NVMe (`nvme-<nsid>`), `location`. A partition device's are `partition_guid`, `name`, `first_lba`, `last_lba` and `no_automount`.

## Invariants

- Every request to a disk is checked against the disk and the buffer by the shared code before the driver sees it.
- At most one writable raw connection to a disk is open at a time, and none while a bus connection holds the writable lock.
