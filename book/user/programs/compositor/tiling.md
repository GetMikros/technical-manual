---
title: Tiling and snapping of windows
description: How the compositor arranges windows in groups of slots. Grids and slots, the solver that decides a snap, snapping by pointer and keys, maximizing, the picker, and the snap offer protocol.
---

## Overview

A window is free or it is in a slot of a tile group. A tile group is a set of up to four windows that share the usable area of the screen in a grid, with a gap between them. The compositor puts a window in a slot when the user drags it to an edge, presses a key, chooses an arrangement in the picker, or picks a window for an empty slot. One function, the solver, decides what such a request does: it takes the state of all groups and a request and returns a plan, or nothing, and the server then carries the plan out. This page describes the grids, the solver, the gestures and keys that make requests, the picker and the protocol of the snap offer. The moves and resizes that the gestures use are on [interaction](interaction.md), and the window protocol on [windows](windows.md). How a slot or the picker is drawn is not described.

## Model

### The usable area and the grid

The area for slots is the usable area of the output, which is the output less the exclusive panels and zones (see [windows](windows.md#the-usable-area)). A grid divides it into cells, with a gap of 6 pixels between slots and at the edge. A gap is not made where a dimension is 12 pixels or less. A line of a grid is kept as a fraction of the extent after the gaps.

| Kind | Cells | Bit of a cell |
|---|---|---|
| Maximized | One, 1 by 1 | Bit 0 |
| Quarters | Four, 2 by 2 | 2 × row + column: upper left 1, upper right 2, lower left 4, lower right 8 |
| Thirds | Three columns | The column: 1, 2 and 4 |

A slot is a set of cells, kept as a bit mask, in a group. Its shape is a quarter (one cell), a column, a row, a third or the whole. Of the quarters, the left half is the cells upper left and lower left, the right half is the cells on the right, the top is the two cells above, the bottom the two below.

### Groups and seats

A group has a number (from 1 up), a grid and its seats. A seat is a window and the cells it holds. A group ends when its last seat is left. A window is placed as one of three: free, away (maximized or fullscreen, with the frame to go back to) and tiled in a slot of a group, also with the frame to go back to. The frame to go back to is the first free frame that the window had; it is kept when the window is tiled, untiled and maximized. A window that appeared maximized has none until it is made free once.

A window has a minimum and a maximum size, from the client, where 0 means no limit. A frame in a slot is the slot's rectangle; where the slot is smaller than the minimum the window is made as large as its minimum, and where it is larger than a maximum that is not 0 the window is made as large as the maximum, with its corner kept in place, so a frame may reach out of the usable area.

### The request and the plan

A request, an intent, is one of: place a window in cells of a grid kind (with lines that are even or whose first line is at a fraction), maximize it, or swap it with another window. The solver gets the usable area, the groups with their seats and the stack, and answers with a plan or with nothing, in which case nothing changes. A plan has a class, the window, the seats of the group that result, where the group is (an existing group, a new grid, or an existing group made again with another grid), whether the window is maximized and how, and the windows that are evicted. The classes are keep, initial, expansion, contraction, relocation, exchange, transition and maximization.

## Behavior

### Snapping with the pointer

While a window is moved, the compositor looks at the pointer's place when the button is released. An edge zone is 8 pixels wide. The first quarter of an edge is where 4 times the position is below the edge's length, and the last where it is at least 3 times its length. In the zone of an edge, the first or last quarter of that edge gives the quarter at the corner on that side: upper left or upper right at the top, lower left or lower right at the bottom, upper left or lower left at the left, upper right or lower right at the right. The middle of the left edge gives the left half, of the right edge the right half, and of the top edge a maximization; the middle of the bottom edge gives nothing. On release the compositor takes the first of these that exists, and when its placement is refused it tries no other:

1. A slot of the picker under the pointer; a click on the panel with no slot under it gives nothing.
2. The snap target of the edge zone.
3. A swap target under the pointer.
4. Nothing: the window returns to its slot if it was not torn from it, and leaves its group if it was.

A window is torn when the pointer has moved 96 pixels or more in a straight line from where the move began: it takes the size of the frame to go back to, with the pointer at the same relative place.

### Snapping with the keys

The Super key with an arrow starts an operation on the focused window; holding two arrows together gives the corner quarter, for a window that holds no slot, and the release of the last arrow makes the request. Escape cancels it. For a window with no slot, the arrows ask for the top half, the bottom half, the left half and the right half. In a grid of thirds, up and down give nothing, and left and right move the window one column, and at the end of the row they go to the half. In a grid of quarters a half moves to the other half or to a quarter, a half at the outer edge goes on to thirds only when it is alone in its group, and otherwise nothing happens, and a quarter grows to a half or moves to the next quarter. A fullscreen window gives nothing. Super with F maximizes, or restores a maximized window; Super with R restores the window and leaves its slot; Super with M minimizes it, or, with nothing focused, restores the last one minimized. The keys of Super with Shift resize, and are on [interaction](interaction.md).

### Maximizing and restoring

`maximize` is refused, and nothing happens, when the window is fullscreen or already maximized, or when the whole usable area does not fit the window's size limits. Otherwise the window keeps its seat if it has one (the group is not changed) or is put alone in a new group of the kind Maximized. To unmaximize, a window in a slot gets the frame of its slot; a free window gets the frame to go back to, and when it has none, it is asked for its own size by a probe and, with no answer, gets two thirds of the usable area. A request to maximize that comes while the window is being moved or resized is kept, only the last one, and is applied at the end of the grab; it is dropped when the move ends in a slot or a swap, or began from a maximized window.

### The solver

For a request to place a window the solver goes by these steps.

1. If the window holds a seat in a group that is not maximized, it asks the group:
   - A window alone in its group may change the group's kind or lines: the group is made again with the new grid if the grid fits (class initial for the same kind, transition for another).
   - A window with mates in a group of another kind passes the request on to step 2.
   - The same cells are a keep.
   - Cells that other seats hold: if the shapes are equivalent and the windows do not overlap, the two exchange, each moved by the offset of the first cells, provided that every mate that touches the target lies inside it and that all the seats fit their limits. Otherwise the request passes on, or is refused if the exchange could not be made.
   - Free cells: the window moves into them if it fits. When it does not fit, a relocation (disjoint cells of the same shape) is refused and any other class passes on.
   - A class is an expansion if the new cells contain the old, a contraction if the old contain the new, a relocation if they are disjoint and have the same shape, and an initial one otherwise.
2. Otherwise the window is alone: it joins the topmost group that is not covered, if that group is of the same kind, has the cells it wants free and the window fits; or else it makes a new group with that grid, if the window fits. A group is covered when a window above it that is not the window and not minimized overlaps its bounds, or when one of its windows is minimized, maximized or fullscreen. The window's previous group is left.

The solver gives nothing, and nothing changes, when the window does not fit or the request is refused. A swap is not for a window onto itself, in a maximized group, or with any seat maximized. For a window in a group the swap is an exchange; a free window may swap only with a seat of the topmost group, and the other window is evicted to a free frame of its own size at the place of the first. A pick of a window for a slot of an offer places it when the cells are free and the window fits.

Grid lines are cut at whole pixels. The even columns are `floor(total / parts)` wide, and the last one takes what is left. A first line is kept at least 24 pixels from either end of the area. A line of a grid moves no nearer than 24 pixels to its neighbours.

### Groups

A window joins a group by the plan: it leaves its old group first, the group is made if it is new, its seat replaces its old seat in that group, and it is brought next to its group in the stack. A window leaves a group when the plan says it leaves, when it is torn, when it is closed, and when it is maximized as a window of its own. When a window closes, its seat is vacated and the rest of the group stays where it is; there is no splitting.

When the usable area changes, the maximized windows are fitted to the new area and the slots are laid out again. When a window's limits change, the new limit is stored and the window is fitted to its slot again, or, while it is minimized or moved, later. Minimizing a window of a group minimizes all of it; restoring brings it back refitted. Raising one raises the group.

Where two different windows meet on a line of the grid there is a handle, and joined handles of consecutive windows stretch together. A drag of a line moves it within 24 pixels of the lines before and after it, and then walks it back a pixel at a time until every seat is within its limits; a line moves only for windows that stay within their limits or get nearer to them. If no position fits it does not move.

### The picker

The picker is a panel of ten arrangements that appears over the top of the screen. It opens when a window is moved and the pointer is in the zone for maximizing, or when the pointer rests for 1 second on the maximize button of a window while nothing is moved. It stays while the window is moving and the pointer is at the top or over the panel, or, when opened from the button, while the pointer is over the button or the panel; otherwise it goes. The arrangements, which are listed only when at least one of their slots would be accepted by the solver, are:

- two columns, even; two rows;
- two columns, 70 and 30 percent, and 30 and 70 percent;
- a half and two quarters, in four positions;
- four quarters;
- three columns.

The slot under the pointer is marked. A click on a slot applies it and closes the picker; a click on the panel elsewhere is taken and does nothing; the release of a move over a slot applies it. The picker has no keyboard control. The panel is 8 pixels from the top, with padding of 8; its thumbnails are 64 by 40 pixels with 8 between them, and wrap when they would take more than 80 percent of the output.

### The snap offer

When a window has been placed and a slot is left empty, a part of the shell may offer the user a window for the slot. The protocol `mikros_snap_offer_v1` is offered to components with the role `snap-offer`, at version 1; the part also binds `wl_output`.

| Message | Direction | Arguments | Meaning |
|---|---|---|---|
| `begin` | Event | `serial`, `output` | An offer begins on the part's output |
| `slot` | Event | `serial`, `index`, `x`, `y`, `width`, `height` | An empty slot, one for each empty cell, in the order of the cells |
| `candidate` | Event | `serial`, `id`, `title`, `app_id` | A window that may be offered, in stack order; the title is cut to 256 bytes at a character boundary and the app ID is not |
| `fit` | Event | `serial`, `index`, `id` | A pair of slot and candidate that fits |
| `done` | Event | `serial` | The description is complete |
| `end` | Event | `serial` | The offer is over |
| `pick` | Request | `serial`, `index`, `id` | Place the candidate in the slot |
| `dismiss` | Request | `serial` | End the offer |
| `destroy` | Request | | Remove the object, with no event |

An offer is made only after a request to place a window that is not a maximization and whose class is neither keep nor exchange, so not after a swap, an exchange or a maximization; the offer before ends first. A maximized group has no empty slots, and no empty cell means no offer. The candidates are all the other windows that are not minimized, in stack order; a pair is listed in `fit` when the window fits the slot's rectangle. At most one offer is open. A `pick` is applied only when the offer is open, the serial and the client match, and the pair is listed; the window is then placed in the slot if it is not minimized and a plan exists, and the offer ends, also when nothing was placed. A pick with another serial, an unlisted pair or an index out of range changes nothing and gives no error. A request that cannot be decoded is `INVALID_METHOD`, with the name of the decoding error as the text.

The offer ends with `end` when a pick or dismiss matches, when another offer begins, when Escape is pressed, when a surface that is not the part's is pressed, when the keyboard goes to another window, when the output goes, and when the group or a candidate changes, is closed or is minimized.

## Invariants

- The solver keeps the seats of a group from holding the same cell twice, and a group to at most four seats.
- A request that the solver refuses or does not answer changes no window.
- A window is in at most one group.
- A group with no seat does not exist.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A snap does nothing | The window's minimum or maximum size does not fit the slot, or the request is refused | Nothing changes | Another slot, or a window with room |
| A maximize does nothing | The window is fullscreen or maximized, or its minimum size is too large | Nothing changes | None |
| A handle does not move | No position keeps every seat within its limits | The line stays | None |
| An offer pick does nothing | The serial is old, or the pair is not listed | No change and no error | The client waits for the next offer |
| A slot frame is out of the area | A window's minimum is larger than its slot | The frame reaches out of the usable area | None |

## Security considerations

Placing windows is the compositor's own act on requests from the user's input. A client cannot place a window in a slot: its request to maximize is checked like the key's, and the snap offer is a protocol for components only.
