// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

// pushAll appends the elements of items to a. Unlike a.push(...items), whose elements are the
// arguments of a call, it has no limit of size: a spread of about 125 000 elements overflows the
// call stack.
export function pushAll<T>(a: T[], items: readonly T[]): void {
    // items may be a itself: its length is read once
    const n = items.length
    for (let i = 0; i < n; i++) {
        a.push(items[i])
    }
}

// insertAll inserts the elements of items in a at index, in place, without the size limit of
// a.splice(index, 0, ...items).
export function insertAll<T>(a: T[], index: number, items: readonly T[]): void {
    const values = items === a ? a.slice() : items
    const n = values.length
    if (n == 0) return
    const size = a.length
    a.length = size + n
    for (let i = size - 1; i >= index; i--) {
        a[i + n] = a[i]
    }
    for (let i = 0; i < n; i++) {
        a[index + i] = values[i]
    }
}
